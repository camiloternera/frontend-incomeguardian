import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucidePlus, LucideTrash2 } from '@lucide/angular';
import { Observable, finalize, forkJoin } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { ThemeService } from '@core/theme/theme.service';
import { dayPattern, shortDayPattern } from '@shared/dates/date-patterns';
import { moneyDigits } from '@shared/money/money-format';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { MoneyPipe } from '@shared/money/money.pipe';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import { InfoTooltipComponent } from '@shared/ui/info-tooltip/info-tooltip.component';
import { GetAccountUseCase } from '../../../application/account-use-cases';
import {
  AddCardRateUseCase,
  DeleteCardRateUseCase,
  DeletePreexistingDebtUseCase,
  GetCardFinancingUseCase,
  GetCardRatesUseCase,
  SetCardDefaultMethodUseCase,
} from '../../../application/card-financing-use-cases';
import { Account, isCreditCard } from '../../../domain/account';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import {
  AMORTIZATION_METHODS,
  AmortizationMethod,
  CardFinancing,
  CardRatesHistory,
  FinancedPurchase,
  isPreexistingDebt,
  isValidAnnualRate,
  needsBankSchedule,
  todayInColombia,
} from '../../../domain/card-financing';
import { PreexistingDebtFormComponent } from '../../components/preexisting-debt-form/preexisting-debt-form.component';
import { PrepaymentFlowComponent } from '../../components/prepayment-flow/prepayment-flow.component';
import { ScheduleHistoryComponent } from '../../components/schedule-history/schedule-history.component';

type PageStatus = 'loading' | 'ready' | 'error' | 'notFound';

/** Panel abierto sobre la página: registrar una deuda existente o abonar a una compra. */
type Panel = { kind: 'debt' } | { kind: 'prepay'; purchase: FinancedPurchase } | null;

/** Acción en curso o con error: una tasa, el método o una deuda. */
type ActionKey = string;

/**
 * Financiación de una tarjeta (fase 07): tasas de referencia, método de amortización predeterminado, totales,
 * conciliación del saldo inicial y compras financiadas con sus abonos. Una tasa desconocida nunca se muestra
 * como 0 %: la proyección se marca como incompleta.
 */
@Component({
  selector: 'app-card-financing-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    MoneyPipe,
    DatePipe,
    DecimalPipe,
    MoneyInputDirective,
    DatePickerComponent,
    InfoTooltipComponent,
    LucidePlus,
    LucideTrash2,
    PreexistingDebtFormComponent,
    PrepaymentFlowComponent,
    ScheduleHistoryComponent,
  ],
  templateUrl: './card-financing-page.component.html',
  host: { class: 'block' },
})
export class CardFinancingPageComponent {
  private readonly getAccount = inject(GetAccountUseCase);
  private readonly getFinancing = inject(GetCardFinancingUseCase);
  private readonly getRates = inject(GetCardRatesUseCase);
  private readonly addRate = inject(AddCardRateUseCase);
  private readonly deleteRate = inject(DeleteCardRateUseCase);
  private readonly setMethod = inject(SetCardDefaultMethodUseCase);
  private readonly deleteDebt = inject(DeletePreexistingDebtUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly formBuilder = inject(NonNullableFormBuilder);

  protected readonly theme = inject(ThemeService).theme;
  protected readonly locale = inject(LanguageService).language;
  protected readonly shortDay = computed(() => shortDayPattern(this.locale()));
  protected readonly day = computed(() => dayPattern(this.locale()));
  protected readonly moneyDigits = moneyDigits;
  protected readonly methods = AMORTIZATION_METHODS;
  protected readonly isPreexistingDebt = isPreexistingDebt;
  protected readonly needsBankSchedule = needsBankSchedule;
  protected readonly today = todayInColombia();

  protected readonly status = signal<PageStatus>('loading');
  protected readonly loadError = signal('');
  protected readonly account = signal<Account | null>(null);
  protected readonly financing = signal<CardFinancing | null>(null);
  protected readonly rates = signal<CardRatesHistory | null>(null);
  protected readonly panel = signal<Panel>(null);
  /** Compra con el historial de abonos abierto. */
  protected readonly historyOpen = signal<number | null>(null);
  /** Deuda preexistente cuya eliminación se pide confirmar. */
  protected readonly confirmingDelete = signal<number | null>(null);
  protected readonly busy = signal<ActionKey | null>(null);
  protected readonly actionError = signal<{ key: ActionKey; message: string } | null>(null);
  /** Aviso tras guardar algo, para lectores de pantalla. */
  protected readonly notice = signal('');

  protected readonly rateForm = this.formBuilder.group({
    annualRate: [''],
    effectiveFrom: [todayInColombia()],
    effectiveTo: [''],
  });
  protected readonly rateSubmitted = signal(false);
  protected readonly showRateForm = signal(false);

  private accountId: number | null = null;
  private requestVersion = 0;

  /** Error local del formulario de tasa; el del backend llega en `actionError`. */
  protected rateFormError(): string | null {
    if (!this.rateSubmitted()) {
      return null;
    }

    const value = this.rateForm.getRawValue();
    const rate = value.annualRate.trim() ? Number(value.annualRate) : null;

    if (!isValidAnnualRate(rate)) {
      return 'accounts.financing.errors.rate';
    }
    if (!value.effectiveFrom) {
      return 'accounts.financing.rates.errors.from';
    }
    if (value.effectiveTo && value.effectiveTo < value.effectiveFrom) {
      return 'accounts.financing.rates.errors.range';
    }

    return null;
  }

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        const id = Number(params.get('id'));

        if (!Number.isInteger(id)) {
          this.requestVersion++;
          this.status.set('notFound');
          return;
        }

        this.accountId = id;
        this.load();
      });
  }

  protected load(): void {
    const id = this.accountId;

    if (id === null) {
      return;
    }

    const requestVersion = ++this.requestVersion;
    this.status.set('loading');
    this.loadError.set('');
    this.getAccount.execute(id).subscribe({
      next: (account) => {
        if (requestVersion !== this.requestVersion || id !== this.accountId) {
          return;
        }

        if (!isCreditCard(account)) {
          this.status.set('notFound');
          return;
        }

        this.account.set(account);
        this.refresh();
      },
      error: (error: unknown) => {
        if (requestVersion === this.requestVersion && id === this.accountId) {
          this.fail(error);
        }
      },
    });
  }

  /** Vuelve a leer la financiación y las tasas (tras guardar algo). */
  private refresh(): void {
    const id = this.accountId;

    if (id === null) {
      return;
    }

    const requestVersion = ++this.requestVersion;
    forkJoin({ financing: this.getFinancing.execute(id), rates: this.getRates.execute(id) }).subscribe({
      next: ({ financing, rates }) => {
        if (requestVersion !== this.requestVersion || id !== this.accountId) {
          return;
        }

        this.financing.set(financing);
        this.rates.set(rates);
        this.status.set('ready');
      },
      error: (error: unknown) => {
        if (requestVersion === this.requestVersion && id === this.accountId) {
          this.fail(error);
        }
      },
    });
  }

  protected errorFor(key: ActionKey): string | null {
    const error = this.actionError();

    return error?.key === key ? error.message : null;
  }

  protected openRateForm(): void {
    this.showRateForm.set(true);
    this.rateSubmitted.set(false);
    this.actionError.set(null);
    this.notice.set('');
    this.rateForm.reset({ annualRate: '', effectiveFrom: todayInColombia(), effectiveTo: '' });
    setTimeout(() => document.getElementById('rate-annual')?.focus());
  }

  protected closeRateForm(): void {
    this.showRateForm.set(false);
    this.actionError.set(null);
  }

  protected submitRate(): void {
    this.rateSubmitted.set(true);

    if (this.rateFormError() || this.busy()) {
      return;
    }

    const value = this.rateForm.getRawValue();
    this.run(
      'rate-add',
      this.addRate.execute(this.accountId!, {
        annualRate: Number(value.annualRate),
        effectiveFrom: value.effectiveFrom,
        effectiveTo: value.effectiveTo || null,
      }),
      () => {
        this.showRateForm.set(false);
        this.announce('accounts.financing.rates.added');
      },
    );
  }

  protected removeRate(rateId: number): void {
    this.run(`rate-${rateId}`, this.deleteRate.execute(this.accountId!, rateId), () => this.announce('accounts.financing.rates.deleted'));
  }

  protected changeMethod(method: AmortizationMethod): void {
    if (method === this.financing()?.defaultAmortizationMethod) {
      return;
    }

    this.run('method', this.setMethod.execute(this.accountId!, method), () => this.announce('accounts.financing.method.saved'));
  }

  protected openDebtForm(): void {
    this.notice.set('');
    this.panel.set({ kind: 'debt' });
  }

  protected openPrepayment(purchase: FinancedPurchase): void {
    this.notice.set('');
    this.panel.set({ kind: 'prepay', purchase });
  }

  protected closePanel(): void {
    this.panel.set(null);
  }

  /** Tras guardar la deuda o aplicar un abono, se cierra el panel y se recalcula la financiación. */
  protected panelDone(noticeKey: string): void {
    this.panel.set(null);
    this.historyOpen.set(null);
    this.announce(noticeKey);
    this.refresh();
  }

  protected toggleHistory(purchase: FinancedPurchase): void {
    this.historyOpen.update((open) => (open === purchase.transactionId ? null : purchase.transactionId));
  }

  protected askDelete(purchase: FinancedPurchase): void {
    this.actionError.set(null);
    this.confirmingDelete.set(purchase.transactionId);
  }

  protected cancelDelete(): void {
    this.confirmingDelete.set(null);
  }

  protected removeDebt(purchase: FinancedPurchase): void {
    this.run(`debt-${purchase.transactionId}`, this.deleteDebt.execute(this.accountId!, purchase.transactionId), () => {
      this.confirmingDelete.set(null);
      this.announce('accounts.financing.debt.deleted');
    });
  }

  /** Nombre visible de una compra. */
  protected purchaseName(purchase: FinancedPurchase): string {
    return purchase.description || this.transloco.translate('accounts.financing.noDescription');
  }

  /** Ejecuta una acción; si sale bien recarga la financiación, si falla deja el error junto a su control. */
  private run(key: ActionKey, request: Observable<unknown>, done: () => void): void {
    if (this.busy() !== null) {
      return;
    }

    this.busy.set(key);
    this.actionError.set(null);
    // El anuncio del éxito anterior no debe quedar en la región viva junto a un error de esta acción.
    this.notice.set('');
    request.pipe(finalize(() => this.busy.set(null))).subscribe({
      next: () => {
        done();
        this.refresh();
      },
      error: (error: unknown) =>
        this.actionError.set({
          key,
          message: error instanceof AccountError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY),
        }),
    });
  }

  private announce(key: string): void {
    this.notice.set(this.transloco.translate(key));
  }

  private fail(error: unknown): void {
    if (
      error instanceof AccountError &&
      (error.code === AccountErrorCode.NotFound || error.code === AccountErrorCode.NotCreditCard)
    ) {
      this.status.set('notFound');
      return;
    }

    this.loadError.set(error instanceof AccountError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY));
    this.status.set('error');
  }
}
