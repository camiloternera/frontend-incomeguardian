import { formatDate } from '@angular/common';
import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { EMPTY, catchError, finalize, map, of, switchMap } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { newIdempotencyKey } from '@core/http/idempotency-key';
import { LanguageService } from '@core/i18n/language.service';
import { dayPattern } from '@shared/dates/date-patterns';
import { formatMoney, moneyDigits } from '@shared/money/money-format';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { MoneyPipe } from '@shared/money/money.pipe';
import { SelectComponent, SelectOption } from '@shared/ui/select/select.component';
import { GetCardStatementUseCase, ListAccountsUseCase } from '../../../application/account-use-cases';
import { ApplyPrepaymentUseCase, PreviewPrepaymentUseCase } from '../../../application/card-financing-use-cases';
import { isCreditCard } from '../../../domain/account';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import {
  FinancedPurchase,
  PREPAYMENT_STRATEGIES,
  PrepaymentDraft,
  PrepaymentKind,
  PrepaymentResult,
  PrepaymentStrategy,
  parseWholeNumber,
} from '../../../domain/card-financing';
import { StatementPayment } from '../../../domain/card-statement';
import { FinancingScheduleComponent } from '../financing-schedule/financing-schedule.component';

/** De dónde sale el abono: un pago ya registrado a la tarjeta o una cuenta desde la que se crea. */
type SourceKind = 'payment' | 'account';

/** Paso del flujo: escribir, revisar la simulación o confirmar que se aplica. */
type Step = 'edit' | 'review' | 'confirm';

/**
 * Abono extraordinario a una compra financiada: abono a capital (con la condición del banco) o pago anticipado de
 * las próximas cuotas. Sale de un pago a la tarjeta ya registrado o de una cuenta en la moneda de la tarjeta.
 * Primero se simula y se compara antes/después; solo se aplica tras la confirmación explícita.
 */
@Component({
  selector: 'app-prepayment-flow',
  imports: [ReactiveFormsModule, TranslocoDirective, MoneyInputDirective, MoneyPipe, SelectComponent, FinancingScheduleComponent],
  templateUrl: './prepayment-flow.component.html',
  host: { class: 'block' },
})
export class PrepaymentFlowComponent implements OnInit {
  private readonly previewPrepayment = inject(PreviewPrepaymentUseCase);
  private readonly applyPrepayment = inject(ApplyPrepaymentUseCase);
  private readonly getStatement = inject(GetCardStatementUseCase);
  private readonly listAccounts = inject(ListAccountsUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly formBuilder = inject(NonNullableFormBuilder);

  readonly accountId = input.required<number>();
  readonly currency = input.required<string>();
  readonly purchase = input.required<FinancedPurchase>();

  readonly applied = output<PrepaymentResult>();
  readonly cancelled = output<void>();

  protected readonly locale = inject(LanguageService).language;
  protected readonly moneyDigits = moneyDigits;
  protected readonly strategies = PREPAYMENT_STRATEGIES;

  protected readonly form = this.formBuilder.group({
    kind: this.formBuilder.control<PrepaymentKind>('principal'),
    amount: [''],
    strategy: this.formBuilder.control<PrepaymentStrategy>('reduceTerm'),
    installments: [''],
    source: this.formBuilder.control<SourceKind>('account'),
    paymentTransactionId: this.formBuilder.control<number | null>(null),
    fromAccountId: this.formBuilder.control<number | null>(null),
  });

  protected readonly value = toSignal(this.form.valueChanges.pipe(map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  /** Pagos a la tarjeta de los últimos extractos, sin repetir. */
  protected readonly payments = signal<StatementPayment[]>([]);
  protected readonly paymentOptions = computed<SelectOption<number | null>[]>(() => {
    const locale = this.locale();

    return this.payments().map((payment) => ({
      value: payment.transactionId,
      label: this.transloco.translate('accounts.financing.prepay.paymentOption', {
        date: formatDate(payment.date, dayPattern(locale), locale),
        account: payment.fromAccountName,
        amount: formatMoney(payment.paymentAmount, this.currency(), locale),
      }),
    }));
  });
  protected readonly accountOptions = signal<SelectOption<number | null>[]>([]);

  protected readonly submitted = signal(false);
  /** Se repite en los reintentos de este abono; cambia si la clave ya registró otra cosa. */
  private idempotencyKey = newIdempotencyKey();
  protected readonly step = signal<Step>('edit');
  protected readonly busy = signal<'preview' | 'apply' | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<PrepaymentResult | null>(null);

  protected readonly fieldErrors = computed(() => {
    const value = this.value();
    const errors: { amount?: string; installments?: string; source?: string } = {};
    const remaining = this.purchase().remainingInstallments;

    if (value.kind === 'principal') {
      const amount = Number(value.amount);

      if (!value.amount.trim() || !Number.isFinite(amount) || amount <= 0) {
        errors.amount = 'accounts.financing.prepay.errors.amount';
      } else if (amount > this.purchase().pendingPrincipal) {
        errors.amount = 'accounts.financing.prepay.errors.amountTooHigh';
      }
    } else if (parseWholeNumber(value.installments, 1, Math.max(1, remaining)) === null) {
      errors.installments = 'accounts.financing.prepay.errors.installments';
    }

    if ((value.source === 'payment' && value.paymentTransactionId === null) || (value.source === 'account' && value.fromAccountId === null)) {
      errors.source = 'accounts.financing.prepay.errors.source';
    }

    return errors;
  });

  constructor() {
    // Un cambio en los datos descarta la simulación: se vuelve a simular antes de aplicar.
    this.form.valueChanges.subscribe(() => {
      if (this.step() !== 'edit') {
        this.step.set('edit');
      }
      this.result.set(null);
      this.error.set(null);
    });
  }

  ngOnInit(): void {
    this.loadPayments();
    this.listAccounts.execute().subscribe({
      next: (accounts) =>
        this.accountOptions.set(
          accounts
            .filter((account) => account.isActive && !isCreditCard(account) && account.currency === this.currency())
            .map((account) => ({ value: account.id as number | null, label: account.name })),
        ),
      error: () => this.accountOptions.set([]),
    });
  }

  protected errorFor(field: 'amount' | 'installments' | 'source'): string | null {
    return this.submitted() ? (this.fieldErrors()[field] ?? null) : null;
  }

  protected setKind(kind: PrepaymentKind): void {
    this.form.controls.kind.setValue(kind);
  }

  protected setStrategy(strategy: PrepaymentStrategy): void {
    this.form.controls.strategy.setValue(strategy);
  }

  protected setSource(source: SourceKind): void {
    this.form.controls.source.setValue(source);
  }

  protected simulate(): void {
    this.submitted.set(true);
    const draft = this.draft();

    if (!draft || this.busy()) {
      return;
    }

    this.busy.set('preview');
    this.error.set(null);
    this.previewPrepayment
      .execute(this.accountId(), this.purchase().transactionId, draft)
      .pipe(finalize(() => this.busy.set(null)))
      .subscribe({
        next: (result) => {
          this.result.set(result);
          this.step.set('review');
        },
        error: (error: unknown) => this.error.set(this.messageOf(error)),
      });
  }

  /** Pide la confirmación explícita antes de aplicar. */
  protected askConfirmation(): void {
    this.step.set('confirm');
  }

  protected backToReview(): void {
    this.step.set('review');
  }

  /** Aplica el abono simulado; solo se llega aquí desde la confirmación. */
  protected apply(): void {
    const draft = this.draft();

    if (!draft || this.step() !== 'confirm' || this.busy()) {
      return;
    }

    this.busy.set('apply');
    this.error.set(null);
    this.applyPrepayment
      .execute(this.accountId(), this.purchase().transactionId, draft, this.idempotencyKey)
      .pipe(finalize(() => this.busy.set(null)))
      .subscribe({
        next: (result) => this.applied.emit(result),
        error: (error: unknown) => {
          const code = error instanceof AccountError ? error.code : null;
          const simulated = this.result();

          // El primer envío sí quedó aplicado aunque su respuesta se perdió: se cierra y la página recarga.
          if (code === AccountErrorCode.OperationAlreadyRecorded && simulated) {
            this.applied.emit(simulated);
            return;
          }

          if (code === AccountErrorCode.IdempotencyConflict) {
            this.idempotencyKey = newIdempotencyKey();
          }

          this.step.set('review');
          this.error.set(this.messageOf(error));
        },
      });
  }

  private draft(): PrepaymentDraft | null {
    if (Object.keys(this.fieldErrors()).length) {
      return null;
    }

    const value = this.form.getRawValue();
    const source =
      value.source === 'payment'
        ? { kind: 'payment' as const, paymentTransactionId: value.paymentTransactionId! }
        : { kind: 'account' as const, fromAccountId: value.fromAccountId! };

    return value.kind === 'principal'
      ? { kind: 'principal', amount: Number(value.amount), strategy: value.strategy, source }
      : { kind: 'installments', installments: Number(value.installments.trim()), source };
  }

  /** Lee los pagos del extracto en curso y del anterior; si falla, se ofrece pagar desde una cuenta. */
  private loadPayments(): void {
    const id = this.accountId();

    this.getStatement
      .execute(id)
      .pipe(
        switchMap((current) =>
          current.previous
            ? this.getStatement.execute(id, current.previous).pipe(
                map((previous) => [...current.payments, ...previous.payments]),
                catchError(() => of(current.payments)),
              )
            : of(current.payments),
        ),
        catchError(() => EMPTY),
      )
      .subscribe((payments) => {
        const unique = [...new Map(payments.map((payment) => [payment.transactionId, payment])).values()];
        unique.sort((a, b) => b.date.localeCompare(a.date));
        this.payments.set(unique);

        if (unique.length && this.form.controls.fromAccountId.value === null) {
          this.form.controls.source.setValue('payment');
        }
      });
  }

  private messageOf(error: unknown): string {
    return error instanceof AccountError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}
