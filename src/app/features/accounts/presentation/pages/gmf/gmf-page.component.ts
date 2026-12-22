import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucideChevronLeft, LucideChevronRight, LucideTriangleAlert } from '@lucide/angular';
import { Observable, finalize, forkJoin } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { ThemeService } from '@core/theme/theme.service';
import { parseAmount } from '@shared/money/amount-input';
import { moneyDigits } from '@shared/money/money-format';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { MoneyPipe } from '@shared/money/money.pipe';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import { InfoTooltipComponent } from '@shared/ui/info-tooltip/info-tooltip.component';
import { ListAccountsUseCase } from '../../../application/account-use-cases';
import {
  ConfirmGmfUseCase,
  CreateGmfStandaloneChargeUseCase,
  DeleteGmfBaselineUseCase,
  DeleteGmfRefundUseCase,
  DeleteGmfStandaloneChargeUseCase,
  DeleteTaxHolderUseCase,
  GetGmfMonthUseCase,
  GetGmfPendingUseCase,
  SaveGmfRefundUseCase,
  SaveTaxHolderUseCase,
  SetGmfBaselineUseCase,
  SetGmfOperationExemptionUseCase,
} from '../../../application/gmf-use-cases';
import { Account, isCreditCard } from '../../../domain/account';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import { todayInColombia } from '../../../domain/card-financing';
import { CalendarMonth, compareMonths, formatMonth, parseMonth, shiftMonth } from '../../../domain/financial-product';
import {
  GMF_ALERT_CODES,
  GMF_CURRENCY,
  GMF_LEGAL_REFERENCE_MAX_LENGTH,
  GMF_NOTE_MAX_LENGTH,
  GMF_OPERATION_EXEMPTIONS,
  GmfAlert,
  GmfBucket,
  GmfMonth,
  GmfMovement,
  GmfOperationExemption,
  GmfPending,
  GmfRefund,
  GmfRefundStatus,
  TAX_HOLDER_NAME_MAX_LENGTH,
  TaxHolder,
  awaitsConfirmation,
} from '../../../domain/gmf';

type PageStatus = 'loading' | 'ready' | 'error';

/** Un día `YYYY-MM-DD` como instante UTC al mediodía de Colombia (UTC−5), para el backend. */
export function colombiaNoonUtc(day: string): string {
  return new Date(`${day}T12:00:00-05:00`).toISOString();
}

/** Nueva clave de idempotencia para un cobro independiente. */
function newKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `gmf-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const KNOWN_ALERTS: readonly string[] = GMF_ALERT_CODES;

/**
 * GMF (4×1000) de un mes (fase 09): totales estimado y confirmado, bolsas de exención (350 UVT por titular, 65 UVT por
 * titular y entidad) con su acumulado previo, parámetros con su fuente, movimientos con su estimación y su conciliación
 * con el banco, exenciones por operación, cobros sin movimiento, reintegros, titulares y pendientes. Todo lo calcula el
 * backend; esta vista solo lo muestra y nunca da consejo tributario. Un valor desconocido se muestra como tal, no como cero.
 */
@Component({
  selector: 'app-gmf-page',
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
    LucideChevronLeft,
    LucideChevronRight,
    LucideTriangleAlert,
  ],
  templateUrl: './gmf-page.component.html',
  host: { class: 'block' },
})
export class GmfPageComponent {
  private readonly getMonth = inject(GetGmfMonthUseCase);
  private readonly getPending = inject(GetGmfPendingUseCase);
  private readonly listAccounts = inject(ListAccountsUseCase);
  private readonly confirmGmf = inject(ConfirmGmfUseCase);
  private readonly setExemption = inject(SetGmfOperationExemptionUseCase);
  private readonly setBaseline = inject(SetGmfBaselineUseCase);
  private readonly deleteBaseline = inject(DeleteGmfBaselineUseCase);
  private readonly createCharge = inject(CreateGmfStandaloneChargeUseCase);
  private readonly deleteCharge = inject(DeleteGmfStandaloneChargeUseCase);
  private readonly saveRefund = inject(SaveGmfRefundUseCase);
  private readonly deleteRefund = inject(DeleteGmfRefundUseCase);
  private readonly saveHolder = inject(SaveTaxHolderUseCase);
  private readonly deleteHolder = inject(DeleteTaxHolderUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly theme = inject(ThemeService).theme;
  protected readonly locale = inject(LanguageService).language;
  protected readonly currency = GMF_CURRENCY;
  protected readonly moneyDigits = moneyDigits;
  protected readonly exemptionKinds = GMF_OPERATION_EXEMPTIONS;
  protected readonly noteMax = GMF_NOTE_MAX_LENGTH;
  protected readonly referenceMax = GMF_LEGAL_REFERENCE_MAX_LENGTH;
  protected readonly holderNameMax = TAX_HOLDER_NAME_MAX_LENGTH;
  protected readonly today = todayInColombia();
  private readonly currentMonth: CalendarMonth = parseMonth(this.today.slice(0, 7))!;

  protected readonly status = signal<PageStatus>('loading');
  protected readonly loadError = signal('');
  protected readonly data = signal<GmfMonth | null>(null);
  protected readonly pending = signal<GmfPending | null>(null);
  protected readonly accounts = signal<Account[]>([]);
  protected readonly isChangingMonth = signal(false);
  /** Acción en curso (clave), para deshabilitar su botón. */
  protected readonly busy = signal<string | null>(null);
  protected readonly actionError = signal<{ key: string; message: string } | null>(null);
  protected readonly notice = signal('');

  /** Movimiento cuya confirmación o exención se está editando. */
  protected readonly confirming = signal<number | null>(null);
  protected readonly exempting = signal<number | null>(null);
  protected readonly confirmForm = this.fb.group({ amount: [''], note: [''] });
  protected readonly exemptionForm = this.fb.group({
    kind: this.fb.control<GmfOperationExemption>('managerCheck'),
    legalReference: [''],
  });

  /** Bolsa cuyo acumulado previo se está editando (`kind-holder-institución`). */
  protected readonly editingBaseline = signal<string | null>(null);
  protected readonly baselineForm = this.fb.group({ amount: [''], referenceDate: [''], note: [''] });

  protected readonly showChargeForm = signal(false);
  protected readonly chargeForm = this.fb.group({
    accountId: this.fb.control<number | null>(null),
    amount: [''],
    date: [this.today],
    note: [''],
  });
  private chargeKey = newKey();

  protected readonly refundEditing = signal<number | 'new' | null>(null);
  protected readonly refundForm = this.fb.group({
    gmfChargeId: this.fb.control<number | null>(null),
    accountId: this.fb.control<number | null>(null),
    amount: [''],
    date: [this.today],
    status: this.fb.control<GmfRefundStatus>('received'),
    note: [''],
  });

  protected readonly holderEditing = signal<number | 'new' | null>(null);
  protected readonly holderForm = this.fb.group({
    name: [''],
    isSelf: [false],
    registered: this.fb.control<'yes' | 'no' | 'unknown'>('unknown'),
  });

  protected readonly month = computed<CalendarMonth | null>(() => {
    const data = this.data();

    return data ? { year: data.year, month: data.month } : null;
  });
  protected readonly canGoNext = computed(() => {
    const month = this.month();

    return month !== null && compareMonths(month, this.currentMonth) < 0;
  });
  /** Cuentas que pueden recibir o pagar un GMF: activas y no tarjetas. */
  protected readonly depositAccounts = computed(() => this.accounts().filter((account) => !isCreditCard(account)));
  /** Cobros confirmados, para asociar un reintegro. */
  protected readonly confirmedCharges = computed(() => (this.data()?.charges ?? []).filter((charge) => charge.status === 'confirmed'));
  protected readonly baselineRange = computed(() => {
    const month = this.month();

    if (!month) {
      return null;
    }

    const key = formatMonth(month);
    const lastDay = new Date(Date.UTC(month.year, month.month, 0)).getUTCDate();
    const last = `${key}-${String(lastDay).padStart(2, '0')}`;

    return { min: `${key}-01`, max: last < this.today ? last : this.today };
  });

  private requestedMonth: CalendarMonth = this.currentMonth;

  constructor() {
    // Un reintegro entra a la cuenta del cobro que reintegra: al elegir el cobro, la cuenta lo sigue.
    this.refundForm.controls.gmfChargeId.valueChanges.pipe(takeUntilDestroyed()).subscribe((chargeId) => {
      const charge = this.confirmedCharges().find((item) => item.id === chargeId);

      if (charge) {
        this.refundForm.controls.accountId.setValue(charge.accountId);
      }
    });

    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((query) => {
        const requested = parseMonth(query.get('month'));
        this.requestedMonth = requested && compareMonths(requested, this.currentMonth) <= 0 ? requested : this.currentMonth;
        this.closeForms();

        if (this.data()) {
          this.loadMonth();
        } else {
          this.load();
        }
      });
  }

  protected load(): void {
    this.status.set('loading');
    this.loadError.set('');
    forkJoin({
      month: this.getMonth.execute(this.requestedMonth),
      pending: this.getPending.execute(),
      accounts: this.listAccounts.execute(),
    }).subscribe({
      next: ({ month, pending, accounts }) => {
        this.data.set(month);
        this.pending.set(pending);
        this.accounts.set(accounts.filter((account) => account.isActive));
        this.status.set('ready');
      },
      error: (error: unknown) => {
        this.loadError.set(this.messageOf(error));
        this.status.set('error');
      },
    });
  }

  private loadMonth(): void {
    this.isChangingMonth.set(true);
    this.getMonth
      .execute(this.requestedMonth)
      .pipe(finalize(() => this.isChangingMonth.set(false)))
      .subscribe({
        next: (month) => this.data.set(month),
        error: (error: unknown) => this.actionError.set({ key: 'month', message: this.messageOf(error) }),
      });
  }

  /** Recarga el mes y los pendientes tras un cambio. */
  private refresh(notice: string): void {
    this.notice.set(this.transloco.translate(notice));
    forkJoin({ month: this.getMonth.execute(this.requestedMonth), pending: this.getPending.execute() }).subscribe({
      next: ({ month, pending }) => {
        this.data.set(month);
        this.pending.set(pending);
      },
      error: (error: unknown) => this.actionError.set({ key: 'month', message: this.messageOf(error) }),
    });
  }

  protected goTo(delta: number): void {
    const month = this.month();

    if (!month || this.isChangingMonth()) {
      return;
    }

    const target = shiftMonth(month, delta);

    if (compareMonths(target, this.currentMonth) > 0) {
      return;
    }

    void this.router.navigate([], { queryParams: { month: formatMonth(target) }, replaceUrl: true });
  }

  protected monthDate(month: CalendarMonth): string {
    return `${formatMonth(month)}-01`;
  }

  protected alertText(alert: GmfAlert): string {
    return KNOWN_ALERTS.includes(alert.code) || !alert.message ? this.transloco.translate(`accounts.gmf.alerts.${alert.code}`) : alert.message;
  }

  protected reasonText(reason: string): string {
    const key = `accounts.gmf.reasons.${reason}`;
    const text = this.transloco.translate(key);

    return text === key ? reason : text;
  }

  protected errorFor(key: string): string | null {
    const error = this.actionError();

    return error?.key === key ? error.message : null;
  }

  protected bucketKey(bucket: GmfBucket): string {
    return `${bucket.kind}-${bucket.holderId}-${bucket.institutionId ?? 0}`;
  }

  protected awaits(movement: GmfMovement): boolean {
    return awaitsConfirmation(movement);
  }

  protected movementName(movement: GmfMovement): string {
    return movement.description || this.transloco.translate('accounts.gmf.movements.noDescription');
  }

  protected holderLabel(holder: TaxHolder): string {
    return holder.isSelf ? this.transloco.translate('accounts.gmf.holders.self', { name: holder.name }) : holder.name;
  }

  // --- Confirmación del cobro ---

  protected openConfirm(movement: GmfMovement): void {
    this.closeForms();
    const amount = movement.confirmation.amount ?? movement.estimatedGmf;
    this.confirmForm.reset({ amount: amount === null ? '' : String(amount), note: '' });
    this.confirming.set(movement.transactionId);
    setTimeout(() => document.getElementById(`gmf-confirm-amount-${movement.transactionId}`)?.focus());
  }

  protected submitConfirm(movement: GmfMovement): void {
    const amount = parseAmount(this.confirmForm.controls.amount.value);

    if (!(Number.isFinite(amount) && amount > 0)) {
      this.actionError.set({ key: `confirm-${movement.transactionId}`, message: this.transloco.translate('accounts.gmf.confirm.amountInvalid') });
      return;
    }

    this.run(
      `confirm-${movement.transactionId}`,
      this.confirmGmf.execute(movement.transactionId, { status: 'confirmed', amount, note: this.confirmForm.controls.note.value }),
      'accounts.gmf.notices.confirmed',
    );
  }

  protected markNotCharged(movement: GmfMovement): void {
    this.run(
      `confirm-${movement.transactionId}`,
      this.confirmGmf.execute(movement.transactionId, { status: 'notCharged', amount: null, note: null }),
      'accounts.gmf.notices.notCharged',
    );
  }

  protected markPending(movement: GmfMovement): void {
    this.run(
      `confirm-${movement.transactionId}`,
      this.confirmGmf.execute(movement.transactionId, { status: 'pending', amount: null, note: null }),
      'accounts.gmf.notices.pending',
    );
  }

  // --- Exención por operación ---

  protected openExemption(movement: GmfMovement): void {
    this.closeForms();
    this.exemptionForm.reset({ kind: movement.declaredExemption ?? 'managerCheck', legalReference: '' });
    this.exempting.set(movement.transactionId);
  }

  protected submitExemption(movement: GmfMovement): void {
    const value = this.exemptionForm.getRawValue();

    if (!value.legalReference.trim()) {
      this.actionError.set({
        key: `exemption-${movement.transactionId}`,
        message: this.transloco.translate('accounts.gmf.exemption.referenceRequired'),
      });
      return;
    }

    this.run(
      `exemption-${movement.transactionId}`,
      this.setExemption.execute(movement.transactionId, { kind: value.kind, legalReference: value.legalReference }),
      'accounts.gmf.notices.exemptionSaved',
    );
  }

  protected removeExemption(movement: GmfMovement): void {
    this.run(
      `exemption-${movement.transactionId}`,
      this.setExemption.execute(movement.transactionId, { kind: null, legalReference: null }),
      'accounts.gmf.notices.exemptionRemoved',
    );
  }

  // --- Acumulado previo ---

  protected openBaseline(bucket: GmfBucket): void {
    this.closeForms();
    const range = this.baselineRange();
    this.baselineForm.reset({
      amount: bucket.baselineAmount > 0 ? String(bucket.baselineAmount) : '',
      referenceDate: bucket.baselineReferenceDate ?? range?.max ?? '',
      note: '',
    });
    this.editingBaseline.set(this.bucketKey(bucket));
    setTimeout(() => document.getElementById('gmf-baseline-amount')?.focus());
  }

  protected submitBaseline(bucket: GmfBucket): void {
    const value = this.baselineForm.getRawValue();
    const amount = parseAmount(value.amount);
    const key = `baseline-${this.bucketKey(bucket)}`;

    if (!(Number.isFinite(amount) && amount >= 0) || !value.referenceDate) {
      this.actionError.set({ key, message: this.transloco.translate('accounts.gmf.baseline.invalid') });
      return;
    }

    this.run(
      key,
      this.setBaseline.execute({
        holderId: bucket.holderId,
        kind: bucket.kind,
        institutionId: bucket.kind === 'lowAmountSpecial' ? bucket.institutionId : null,
        amount,
        referenceDate: value.referenceDate,
        note: value.note,
      }),
      'accounts.gmf.notices.baselineSaved',
    );
  }

  protected removeBaseline(bucket: GmfBucket): void {
    const month = this.month()!;

    this.run(
      `baseline-${this.bucketKey(bucket)}`,
      this.deleteBaseline.execute({
        holderId: bucket.holderId,
        kind: bucket.kind,
        institutionId: bucket.kind === 'lowAmountSpecial' ? bucket.institutionId : null,
        year: month.year,
        month: month.month,
      }),
      'accounts.gmf.notices.baselineRemoved',
    );
  }

  // --- Cobro sin movimiento ---

  protected openChargeForm(): void {
    this.closeForms();
    this.chargeForm.reset({ accountId: this.depositAccounts()[0]?.id ?? null, amount: '', date: this.today, note: '' });
    this.chargeKey = newKey();
    this.showChargeForm.set(true);
  }

  protected submitCharge(): void {
    const value = this.chargeForm.getRawValue();
    const amount = parseAmount(value.amount);

    if (value.accountId === null || !(Number.isFinite(amount) && amount > 0) || !value.date) {
      this.actionError.set({ key: 'charge', message: this.transloco.translate('accounts.gmf.charges.invalid') });
      return;
    }

    // La misma clave se reutiliza si se reintenta: el backend no lo duplica.
    this.run(
      'charge',
      this.createCharge.execute({ accountId: value.accountId, amount, date: colombiaNoonUtc(value.date), note: value.note }, this.chargeKey),
      'accounts.gmf.notices.chargeCreated',
    );
  }

  protected removeCharge(id: number): void {
    this.run(`charge-${id}`, this.deleteCharge.execute(id), 'accounts.gmf.notices.chargeRemoved');
  }

  // --- Reintegros ---

  protected openRefund(refund: GmfRefund | null): void {
    this.closeForms();
    this.refundForm.reset({
      gmfChargeId: refund?.gmfChargeId ?? this.confirmedCharges()[0]?.id ?? null,
      accountId: refund?.accountId ?? this.confirmedCharges()[0]?.accountId ?? this.depositAccounts()[0]?.id ?? null,
      amount: refund ? String(refund.amount) : '',
      date: refund?.date ?? this.today,
      status: refund?.status ?? 'received',
      note: refund?.note ?? '',
    });
    this.refundEditing.set(refund?.id ?? 'new');
  }

  protected submitRefund(): void {
    const value = this.refundForm.getRawValue();
    const amount = parseAmount(value.amount);
    const editing = this.refundEditing();

    if (value.accountId === null || !(Number.isFinite(amount) && amount > 0) || !value.date) {
      this.actionError.set({ key: 'refund', message: this.transloco.translate('accounts.gmf.refunds.invalid') });
      return;
    }

    this.run(
      'refund',
      this.saveRefund.execute(editing === 'new' || editing === null ? null : editing, {
        gmfChargeId: value.gmfChargeId,
        accountId: value.accountId,
        amount,
        date: colombiaNoonUtc(value.date),
        status: value.status,
        note: value.note,
      }),
      'accounts.gmf.notices.refundSaved',
    );
  }

  protected removeRefund(id: number): void {
    this.run(`refund-${id}`, this.deleteRefund.execute(id), 'accounts.gmf.notices.refundRemoved');
  }

  // --- Titulares ---

  protected openHolder(holder: TaxHolder | null): void {
    this.closeForms();
    this.holderForm.reset({
      name: holder?.name ?? '',
      isSelf: holder?.isSelf ?? false,
      registered: holder?.allExemptAccountsRegistered === true ? 'yes' : holder?.allExemptAccountsRegistered === false ? 'no' : 'unknown',
    });
    this.holderEditing.set(holder?.id ?? 'new');
  }

  protected submitHolder(): void {
    const value = this.holderForm.getRawValue();
    const editing = this.holderEditing();

    if (!value.name.trim()) {
      this.actionError.set({ key: 'holder', message: this.transloco.translate('accounts.gmf.holders.nameRequired') });
      return;
    }

    this.run(
      'holder',
      this.saveHolder.execute(editing === 'new' || editing === null ? null : editing, {
        name: value.name,
        kind: 'naturalPerson',
        isSelf: value.isSelf,
        allExemptAccountsRegistered: value.registered === 'yes' ? true : value.registered === 'no' ? false : null,
      }),
      'accounts.gmf.notices.holderSaved',
    );
  }

  protected removeHolder(id: number): void {
    this.run(`holder-${id}`, this.deleteHolder.execute(id), 'accounts.gmf.notices.holderRemoved');
  }

  protected closeForms(): void {
    this.confirming.set(null);
    this.exempting.set(null);
    this.editingBaseline.set(null);
    this.showChargeForm.set(false);
    this.refundEditing.set(null);
    this.holderEditing.set(null);
    this.actionError.set(null);
  }

  /** Ejecuta una acción, muestra su error junto a ella o, si sale bien, cierra el formulario y recarga. */
  private run(key: string, action: Observable<unknown>, notice: string): void {
    if (this.busy()) {
      return;
    }

    this.busy.set(key);
    this.actionError.set(null);
    action.pipe(finalize(() => this.busy.set(null))).subscribe({
      next: () => {
        this.closeForms();
        this.chargeKey = newKey();
        this.refresh(notice);
      },
      error: (error: unknown) => {
        // La clave ya registró otro cobro con otros datos: el próximo envío cuenta como uno nuevo.
        if (error instanceof AccountError && error.code === AccountErrorCode.IdempotencyConflict) {
          this.chargeKey = newKey();
        }

        this.actionError.set({ key, message: this.messageOf(error) });
      },
    });
  }

  private messageOf(error: unknown): string {
    return error instanceof AccountError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}
