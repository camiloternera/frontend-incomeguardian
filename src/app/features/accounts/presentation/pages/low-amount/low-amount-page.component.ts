import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucideChevronLeft, LucideChevronRight, LucideTriangleAlert } from '@lucide/angular';
import { Observable, combineLatest, finalize, forkJoin } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { ThemeService } from '@core/theme/theme.service';
import { dayPattern } from '@shared/dates/date-patterns';
import { isExactAmount } from '@shared/money/amount-input';
import { moneyDigits } from '@shared/money/money-format';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { MoneyPipe } from '@shared/money/money.pipe';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import { InfoTooltipComponent } from '@shared/ui/info-tooltip/info-tooltip.component';
import { GetAccountUseCase } from '../../../application/account-use-cases';
import {
  ChangeAccountProductUseCase,
  DeleteDebitBaselineUseCase,
  GetAccountProductsUseCase,
  GetLowAmountStatusUseCase,
  SetDebitBaselineUseCase,
  SetMovementExemptionUseCase,
} from '../../../application/financial-product-use-cases';
import { Account, isCreditCard } from '../../../domain/account';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import { todayInColombia } from '../../../domain/card-financing';
import { GMF_TREATMENTS } from '../../../domain/gmf';
import {
  AccountProducts,
  CREDIT_CARD_PRODUCT,
  CalendarMonth,
  EXEMPTION_KINDS,
  ExemptionKind,
  FINANCIAL_PRODUCTS,
  FinancialProduct,
  LimitLevel,
  LowAmountAlert,
  LowAmountMovement,
  LowAmountStatus,
  compareMonths,
  formatMonth,
  isKnownAlertCode,
  knownCode,
  parseMonth,
  shiftMonth,
} from '../../../domain/financial-product';
import { levelBarClass, levelBorderClass, levelTextClass } from '../../low-amount-tone';

type PageStatus = 'loading' | 'ready' | 'error' | 'notFound';

/** Nota máxima del acumulado previo, la misma que valida el backend. */
export const BASELINE_NOTE_MAX_LENGTH = 200;
/** El acumulado previo admite hasta 2 decimales. */
export const BASELINE_MAX_DECIMALS = 2;

/** Productos de una cuenta normal, para el cambio de producto. */
const STANDARD_PRODUCTS = FINANCIAL_PRODUCTS.filter((product) => product !== CREDIT_CARD_PRODUCT);

/**
 * Límites de un depósito de bajo monto en un mes (fase 08): saldo máximo, débitos mensuales, parámetros aplicados con
 * su fuente, completitud de la información, acumulado previo, movimientos con su tratamiento y excepciones, e
 * historial de producto. Todo lo calcula el backend: esta vista solo lo muestra. Las alertas son informativas y la app
 * nunca bloquea un movimiento.
 */
@Component({
  selector: 'app-low-amount-page',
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
  templateUrl: './low-amount-page.component.html',
  host: { class: 'block' },
})
export class LowAmountPageComponent {
  private readonly getAccount = inject(GetAccountUseCase);
  private readonly getStatus = inject(GetLowAmountStatusUseCase);
  private readonly getProducts = inject(GetAccountProductsUseCase);
  private readonly changeProduct = inject(ChangeAccountProductUseCase);
  private readonly setBaseline = inject(SetDebitBaselineUseCase);
  private readonly deleteBaseline = inject(DeleteDebitBaselineUseCase);
  private readonly setExemption = inject(SetMovementExemptionUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(NonNullableFormBuilder);

  protected readonly theme = inject(ThemeService).theme;
  protected readonly locale = inject(LanguageService).language;
  protected readonly day = computed(() => dayPattern(this.locale()));
  protected readonly moneyDigits = moneyDigits;
  protected readonly exemptionKinds = EXEMPTION_KINDS;
  protected readonly standardProducts = STANDARD_PRODUCTS;
  protected readonly breakdownParts = ['expenses', 'transfers', 'cardPayments', 'charges', 'taxes'] as const;

  /** Tratamiento del GMF con traducción propia; un código desconocido se muestra como desconocido. */
  protected gmfTreatment(code: string): string {
    return (GMF_TREATMENTS as readonly string[]).includes(code) ? code : 'unknown';
  }
  protected readonly noteMax = BASELINE_NOTE_MAX_LENGTH;
  protected readonly baselineDecimals = BASELINE_MAX_DECIMALS;
  protected readonly levelText = levelTextClass;
  protected readonly levelBorder = levelBorderClass;
  protected readonly levelBar = levelBarClass;
  protected readonly today = todayInColombia();
  /** El mes en curso en Colombia: no se navega más allá. */
  private readonly currentMonth: CalendarMonth = parseMonth(this.today.slice(0, 7))!;

  protected readonly status = signal<PageStatus>('loading');
  protected readonly loadError = signal('');
  protected readonly account = signal<Account | null>(null);
  protected readonly lowAmount = signal<LowAmountStatus | null>(null);
  protected readonly products = signal<AccountProducts | null>(null);
  protected readonly isChangingMonth = signal(false);
  protected readonly busy = signal<string | null>(null);
  protected readonly actionError = signal<{ key: string; message: string } | null>(null);
  /** Aviso tras guardar algo, para lectores de pantalla. */
  protected readonly notice = signal('');

  protected readonly showBaselineForm = signal(false);
  protected readonly baselineSubmitted = signal(false);
  protected readonly baselineForm = this.formBuilder.group({
    amount: [''],
    referenceDate: [''],
    note: [''],
  });

  protected readonly showProductForm = signal(false);
  protected readonly productSubmitted = signal(false);
  protected readonly productForm = this.formBuilder.group({
    product: this.formBuilder.control<FinancialProduct | null>(null),
    effectiveFrom: [this.today],
  });

  /** Mes mostrado: el que pidió la URL o el que respondió el backend (el mes en curso). */
  protected readonly month = computed<CalendarMonth | null>(() => {
    const status = this.lowAmount();

    return status ? { year: status.year, month: status.month } : null;
  });
  protected readonly canGoNext = computed(() => {
    const month = this.month();

    return month !== null && compareMonths(month, this.currentMonth) < 0;
  });

  /** Primer y último día elegibles para la fecha de referencia del acumulado: dentro del mes y no futura. */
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

  private accountId: number | null = null;
  private requestedMonth: CalendarMonth | undefined;

  constructor() {
    const route = inject(ActivatedRoute);

    combineLatest([route.paramMap, route.queryParamMap])
      .pipe(takeUntilDestroyed())
      .subscribe(([params, query]) => {
        const id = Number(params.get('id'));

        if (!Number.isInteger(id)) {
          this.status.set('notFound');
          return;
        }

        const sameAccount = id === this.accountId;
        this.accountId = id;
        this.requestedMonth = parseMonth(query.get('month')) ?? undefined;
        this.actionError.set(null);
        this.showBaselineForm.set(false);

        if (sameAccount && this.account()) {
          this.loadMonth();
        } else {
          this.load();
        }
      });
  }

  /** Carga la cuenta, su estado del mes y su historial de producto. Una tarjeta no tiene límites de bajo monto. */
  protected load(): void {
    const id = this.accountId;

    if (id === null) {
      return;
    }

    this.status.set('loading');
    this.loadError.set('');
    forkJoin({
      account: this.getAccount.execute(id),
      status: this.getStatus.execute(id, this.requestedMonth),
      products: this.getProducts.execute(id),
    }).subscribe({
      next: ({ account, status, products }) => {
        if (isCreditCard(account)) {
          this.status.set('notFound');
          return;
        }

        this.account.set(account);
        this.lowAmount.set(status);
        this.products.set(products);
        this.status.set('ready');
      },
      error: (error: unknown) => this.fail(error),
    });
  }

  /** Cambia de mes sin recargar la cuenta. */
  private loadMonth(): void {
    this.isChangingMonth.set(true);
    this.getStatus
      .execute(this.accountId!, this.requestedMonth)
      .pipe(finalize(() => this.isChangingMonth.set(false)))
      .subscribe({ next: (status) => this.lowAmount.set(status), error: (error: unknown) => this.fail(error) });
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

  /** Fecha del primer día del mes, para formatear su nombre. */
  protected monthDate(month: CalendarMonth): string {
    return `${formatMonth(month)}-01`;
  }

  /** Ancho de la barra de uso (0-100); el porcentaje escrito es el del backend, sin recortar. */
  protected barWidth(percent: number): number {
    return Math.max(0, Math.min(100, percent));
  }

  /** Texto de una alerta: el de la app para un código conocido, o el que envió el backend. */
  protected alertText(alert: LowAmountAlert): string {
    return isKnownAlertCode(alert.code) || !alert.message
      ? this.transloco.translate(`accounts.errors.${alert.code}`)
      : alert.message;
  }

  protected levelKey(level: LimitLevel): string {
    return `accounts.lowAmount.level.${level}`;
  }

  protected errorFor(key: string): string | null {
    const error = this.actionError();

    return error?.key === key ? error.message : null;
  }

  protected movementName(movement: LowAmountMovement): string {
    return movement.description || this.transloco.translate('accounts.lowAmount.movements.noDescription');
  }

  // --- Acumulado previo ---

  protected openBaselineForm(): void {
    const status = this.lowAmount();
    const range = this.baselineRange();

    this.baselineSubmitted.set(false);
    this.actionError.set(null);
    this.notice.set('');
    this.baselineForm.reset({
      amount: status?.baseline ? String(status.baseline.amount) : '',
      referenceDate: status?.baseline?.referenceDate ?? range?.max ?? '',
      note: status?.baseline?.note ?? '',
    });
    this.showBaselineForm.set(true);
    setTimeout(() => document.getElementById('baseline-amount')?.focus());
  }

  protected closeBaselineForm(): void {
    this.showBaselineForm.set(false);
    this.actionError.set(null);
  }

  /** Error local del acumulado previo; el del backend llega en `actionError`. */
  protected baselineFormError(): string | null {
    if (!this.baselineSubmitted()) {
      return null;
    }

    const value = this.baselineForm.getRawValue();
    const range = this.baselineRange();

    if (this.baselineAmount(value.amount) === null) {
      return 'accounts.lowAmount.baseline.errors.amount';
    }
    if (!value.referenceDate || (range && (value.referenceDate < range.min || value.referenceDate > range.max))) {
      return 'accounts.lowAmount.baseline.errors.date';
    }
    if (value.note.length > BASELINE_NOTE_MAX_LENGTH) {
      return 'accounts.lowAmount.baseline.errors.note';
    }

    return null;
  }

  protected submitBaseline(): void {
    this.baselineSubmitted.set(true);

    if (this.baselineFormError() || this.busy()) {
      return;
    }

    const value = this.baselineForm.getRawValue();
    this.run(
      'baseline',
      this.setBaseline.execute(this.accountId!, {
        amount: this.baselineAmount(value.amount)!,
        referenceDate: value.referenceDate,
        note: value.note,
      }),
      () => {
        this.showBaselineForm.set(false);
        this.announce('accounts.lowAmount.baseline.saved');
      },
    );
  }

  protected removeBaseline(): void {
    const month = this.month();

    if (month) {
      this.run('baseline-delete', this.deleteBaseline.execute(this.accountId!, month), () =>
        this.announce('accounts.lowAmount.baseline.deleted'),
      );
    }
  }

  /** Monto ≥ 0 con hasta 2 decimales (el campo entrega el número en texto canónico); null si no es válido. */
  private baselineAmount(text: string): number | null {
    const value = text.trim();

    if (!/^\d+(\.\d{1,2})?$/.test(value) || !isExactAmount(value)) {
      return null;
    }

    return Number(value);
  }

  // --- Excepciones ---

  protected changeExemption(movement: LowAmountMovement, raw: string): void {
    const kind: ExemptionKind | null = knownCode(EXEMPTION_KINDS, raw);

    if (kind === movement.exemption) {
      return;
    }

    this.run(`exemption-${movement.transactionId}`, this.setExemption.execute(this.accountId!, movement.transactionId, kind), () =>
      this.announce('accounts.lowAmount.movements.exemptionSaved'),
    );
  }

  // --- Producto ---

  protected openProductForm(): void {
    this.productSubmitted.set(false);
    this.actionError.set(null);
    this.notice.set('');
    this.productForm.reset({ product: null, effectiveFrom: this.today });
    this.showProductForm.set(true);
    setTimeout(() => document.getElementById('product-change-product')?.focus());
  }

  protected closeProductForm(): void {
    this.showProductForm.set(false);
    this.actionError.set(null);
  }

  protected productFormError(): string | null {
    if (!this.productSubmitted()) {
      return null;
    }

    const value = this.productForm.getRawValue();

    if (!value.product) {
      return 'accounts.lowAmount.products.errors.product';
    }
    if (!value.effectiveFrom) {
      return 'accounts.lowAmount.products.errors.date';
    }

    return null;
  }

  protected submitProduct(): void {
    this.productSubmitted.set(true);

    if (this.productFormError() || this.busy()) {
      return;
    }

    const value = this.productForm.getRawValue();
    this.busy.set('product');
    this.actionError.set(null);
    this.notice.set('');
    this.changeProduct
      .execute(this.accountId!, { product: value.product!, effectiveFrom: value.effectiveFrom })
      .pipe(finalize(() => this.busy.set(null)))
      .subscribe({
        next: (products) => {
          this.products.set(products);
          this.showProductForm.set(false);
          this.announce('accounts.lowAmount.products.changed');
          // El cambio puede hacer que el mes deje de ser (o pase a ser) de bajo monto.
          this.loadMonth();
        },
        error: (error: unknown) => this.actionError.set({ key: 'product', message: this.messageOf(error) }),
      });
  }

  /** Ejecuta una acción que devuelve el estado del mes ya recalculado por el backend. */
  private run(key: string, request: Observable<LowAmountStatus>, done: () => void): void {
    if (this.busy() !== null) {
      return;
    }

    this.busy.set(key);
    this.actionError.set(null);
    this.notice.set('');
    request.pipe(finalize(() => this.busy.set(null))).subscribe({
      next: (status) => {
        this.lowAmount.set(status);
        done();
      },
      error: (error: unknown) => this.actionError.set({ key, message: this.messageOf(error) }),
    });
  }

  private announce(key: string): void {
    this.notice.set(this.transloco.translate(key));
  }

  private messageOf(error: unknown): string {
    return error instanceof AccountError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY);
  }

  private fail(error: unknown): void {
    if (error instanceof AccountError && error.code === AccountErrorCode.NotFound) {
      this.status.set('notFound');
      return;
    }

    this.loadError.set(this.messageOf(error));
    this.status.set('error');
  }
}
