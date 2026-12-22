import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { finalize, map } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { newIdempotencyKey } from '@core/http/idempotency-key';
import { LanguageService } from '@core/i18n/language.service';
import { moneyDigits } from '@shared/money/money-format';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { MoneyPipe } from '@shared/money/money.pipe';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import { SelectComponent, SelectOption } from '@shared/ui/select/select.component';
import {
  CreatePreexistingDebtUseCase,
  ListFinancingCategoriesUseCase,
  PreviewPreexistingDebtUseCase,
} from '../../../application/card-financing-use-cases';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import {
  AMORTIZATION_METHODS,
  AmortizationMethod,
  CONFIRMED_INSTALLMENTS_MAX,
  PENDING_INSTALLMENTS_MAX,
  PENDING_INSTALLMENTS_MIN,
  PreexistingDebtDraft,
  PreexistingDebtResult,
  isValidAnnualRate,
  parseWholeNumber,
  todayInColombia,
} from '../../../domain/card-financing';
import { FinancingScheduleComponent } from '../financing-schedule/financing-schedule.component';

/** Máximo de la descripción, el mismo de un movimiento. */
const DESCRIPTION_MAX = 500;

/** Campo con un error local que se muestra junto a él. */
type DebtField = 'pendingPrincipal' | 'pendingInstallments' | 'nextDueDate' | 'annualRate' | 'originalAmount'
  | 'originalInstallments' | 'paidInstallments' | 'pendingBilledInterest';

/** Monto positivo escrito; null si está vacío. `NaN` si no es válido. */
function amountOf(text: string): number | null {
  const value = text.trim();

  if (!value) {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) && number > 0 ? number : NaN;
}

/**
 * «Registrar deuda existente»: una compra a cuotas que la tarjeta ya tenía antes de empezar en IncomeGuardian.
 * Lo obligatorio es el capital pendiente real, las cuotas pendientes y el próximo vencimiento. Primero se
 * simula (cronograma y conciliación con el saldo inicial) y solo después se guarda.
 */
@Component({
  selector: 'app-preexisting-debt-form',
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    MoneyInputDirective,
    MoneyPipe,
    DatePickerComponent,
    SelectComponent,
    FinancingScheduleComponent,
  ],
  templateUrl: './preexisting-debt-form.component.html',
  host: { class: 'block' },
})
export class PreexistingDebtFormComponent implements OnInit {
  private readonly preview = inject(PreviewPreexistingDebtUseCase);
  private readonly create = inject(CreatePreexistingDebtUseCase);
  private readonly listCategories = inject(ListFinancingCategoriesUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly formBuilder = inject(NonNullableFormBuilder);

  readonly accountId = input.required<number>();
  readonly currency = input.required<string>();
  readonly defaultMethod = input<AmortizationMethod>('fixedPayment');
  /** Próximo vencimiento sugerido (`YYYY-MM-DD`), por ejemplo el de la tarjeta. */
  readonly suggestedDueDate = input<string | null>(null);

  readonly saved = output<PreexistingDebtResult>();
  readonly cancelled = output<void>();

  protected readonly locale = inject(LanguageService).language;
  protected readonly moneyDigits = moneyDigits;
  protected readonly methods = AMORTIZATION_METHODS;
  protected readonly descriptionMax = DESCRIPTION_MAX;
  protected readonly installmentLimits = { min: PENDING_INSTALLMENTS_MIN, max: PENDING_INSTALLMENTS_MAX };
  protected readonly today = todayInColombia();

  protected readonly form = this.formBuilder.group({
    description: [''],
    categoryId: this.formBuilder.control<number | null>(null),
    originalPurchaseDate: [''],
    originalAmount: [''],
    pendingPrincipal: [''],
    originalInstallments: [''],
    paidInstallments: [''],
    pendingInstallments: [''],
    nextDueDate: [''],
    rateKnown: this.formBuilder.control(true),
    annualRate: [''],
    /** null: el método predeterminado de la tarjeta. */
    amortizationMethod: this.formBuilder.control<AmortizationMethod | null>(null),
    includedInOpeningBalance: this.formBuilder.control(true),
    pendingBilledInterest: [''],
  });

  protected readonly value = toSignal(this.form.valueChanges.pipe(map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  protected readonly categoryOptions = signal<SelectOption<number | null>[]>([]);
  protected readonly submitted = signal(false);
  /** Se repite en los reintentos de esta deuda; cambia si la clave ya registró otra cosa. */
  private idempotencyKey = newIdempotencyKey();
  protected readonly busy = signal<'preview' | 'save' | null>(null);
  protected readonly error = signal<string | null>(null);
  /** Simulación de los datos actuales; cualquier cambio la descarta. */
  protected readonly result = signal<PreexistingDebtResult | null>(null);

  /** Método elegido o, sin elegir, el de la tarjeta. */
  protected readonly method = computed(() => this.value().amortizationMethod ?? this.defaultMethod());

  /** Errores locales de cada campo; solo se muestran después de intentar simular. */
  protected readonly fieldErrors = computed(() => {
    const value = this.value();
    const errors: Partial<Record<DebtField, string>> = {};
    const principal = amountOf(value.pendingPrincipal);

    if (principal === null || Number.isNaN(principal)) {
      errors.pendingPrincipal = 'accounts.financing.debt.errors.principal';
    }
    if (parseWholeNumber(value.pendingInstallments, PENDING_INSTALLMENTS_MIN, PENDING_INSTALLMENTS_MAX) === null) {
      errors.pendingInstallments = 'accounts.financing.debt.errors.pendingInstallments';
    }
    if (!value.nextDueDate || value.nextDueDate < this.today) {
      errors.nextDueDate = 'accounts.financing.debt.errors.nextDueDate';
    }
    if (value.rateKnown && !isValidAnnualRate(value.annualRate.trim() ? Number(value.annualRate) : null)) {
      errors.annualRate = 'accounts.financing.errors.rate';
    }
    if (Number.isNaN(amountOf(value.originalAmount))) {
      errors.originalAmount = 'accounts.financing.debt.errors.amount';
    }
    if (value.includedInOpeningBalance && value.pendingBilledInterest.trim() && !(Number(value.pendingBilledInterest) >= 0)) {
      errors.pendingBilledInterest = 'accounts.financing.debt.errors.amount';
    }

    const original = value.originalInstallments.trim();
    const paid = value.paidInstallments.trim();

    if (original && parseWholeNumber(original, 1, CONFIRMED_INSTALLMENTS_MAX) === null) {
      errors.originalInstallments = 'accounts.financing.debt.errors.installments';
    }
    if (paid && parseWholeNumber(paid, 0, CONFIRMED_INSTALLMENTS_MAX) === null) {
      errors.paidInstallments = 'accounts.financing.debt.errors.installments';
    }

    return errors;
  });

  constructor() {
    // Cualquier cambio vuelve a pedir la simulación antes de guardar.
    this.form.valueChanges.subscribe(() => {
      this.result.set(null);
      this.error.set(null);
    });

    this.listCategories.execute().subscribe({
      next: (categories) =>
        this.categoryOptions.set([
          { value: null, label: this.transloco.translate('accounts.financing.debt.noCategory') },
          ...categories.map((category) => ({ value: category.id as number | null, label: category.name })),
        ]),
      // Sin categorías la deuda se registra igual: la categoría es opcional.
      error: () => this.categoryOptions.set([]),
    });
  }

  ngOnInit(): void {
    const suggested = this.suggestedDueDate();
    this.form.controls.nextDueDate.setValue(suggested && suggested >= this.today ? suggested : this.today);
  }

  protected errorFor(field: DebtField): string | null {
    return this.submitted() ? (this.fieldErrors()[field] ?? null) : null;
  }

  protected setRateKnown(known: boolean): void {
    this.form.controls.rateKnown.setValue(known);
  }

  protected setMethod(method: AmortizationMethod): void {
    this.form.controls.amortizationMethod.setValue(method);
  }

  protected toggleIncluded(): void {
    this.form.controls.includedInOpeningBalance.setValue(!this.form.controls.includedInOpeningBalance.value);
  }

  /** Simula la deuda con el backend: cronograma, interés proyectado y conciliación. */
  protected simulate(): void {
    this.submitted.set(true);
    const draft = this.draft();

    if (!draft || this.busy()) {
      return;
    }

    this.busy.set('preview');
    this.error.set(null);
    this.preview
      .execute(this.accountId(), draft)
      .pipe(finalize(() => this.busy.set(null)))
      .subscribe({
        next: (result) => this.result.set(result),
        error: (error: unknown) => this.error.set(this.messageOf(error)),
      });
  }

  /** Guarda la deuda ya simulada. */
  protected save(): void {
    const draft = this.draft();
    const preview = this.result();

    if (!draft || !preview || this.busy()) {
      return;
    }

    this.busy.set('save');
    this.error.set(null);
    this.create
      .execute(this.accountId(), draft, this.idempotencyKey)
      .pipe(finalize(() => this.busy.set(null)))
      .subscribe({
        next: (result) => this.saved.emit(result),
        error: (error: unknown) => {
          const code = error instanceof AccountError ? error.code : null;

          // El primer envío sí quedó guardado aunque su respuesta se perdió: se cierra y la página recarga.
          if (code === AccountErrorCode.OperationAlreadyRecorded) {
            this.saved.emit(preview);
            return;
          }

          if (code === AccountErrorCode.IdempotencyConflict) {
            this.idempotencyKey = newIdempotencyKey();
          }

          this.error.set(this.messageOf(error));
        },
      });
  }

  /** La deuda con lo escrito; null si algún campo no es válido. */
  private draft(): PreexistingDebtDraft | null {
    if (Object.keys(this.fieldErrors()).length) {
      return null;
    }

    const value = this.form.getRawValue();
    const optionalWhole = (text: string, min: number) => (text.trim() ? parseWholeNumber(text, min, CONFIRMED_INSTALLMENTS_MAX) : null);

    return {
      description: value.description.trim().slice(0, DESCRIPTION_MAX) || null,
      categoryId: value.categoryId,
      originalPurchaseDate: value.originalPurchaseDate || null,
      originalAmount: amountOf(value.originalAmount),
      pendingPrincipal: Number(value.pendingPrincipal),
      originalInstallments: optionalWhole(value.originalInstallments, 1),
      paidInstallments: optionalWhole(value.paidInstallments, 0),
      pendingInstallments: Number(value.pendingInstallments.trim()),
      nextDueDate: value.nextDueDate,
      rateKind: value.rateKnown ? 'known' : 'unknown',
      annualInterestRate: value.rateKnown ? Number(value.annualRate) : null,
      amortizationMethod: value.amortizationMethod,
      pendingBilledInterest:
        value.includedInOpeningBalance && value.pendingBilledInterest.trim() ? Number(value.pendingBilledInterest) : null,
      includedInOpeningBalance: value.includedInOpeningBalance,
    };
  }

  private messageOf(error: unknown): string {
    return error instanceof AccountError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}
