import { DatePipe, DecimalPipe, formatDate, formatNumber } from '@angular/common';
import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucideCircleAlert, LucideLock, LucidePlus, LucideTrash2, LucideX } from '@lucide/angular';
import {
  Observable,
  Subject,
  Subscription,
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  finalize,
  map,
  merge,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { dayPattern, shortDayPattern } from '@shared/dates/date-patterns';
import { EarlyDateNoteComponent, LockedDateNoteComponent, ReopenPeriodButtonComponent } from '@features/periods';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import { SelectComponent, SelectOption } from '@shared/ui/select/select.component';
import {
  ConfirmStoredDraftUseCase,
  CreateTransactionCategoryUseCase,
  CreateTransactionUseCase,
  GetExchangeRateUseCase,
  GetTransactionUseCase,
  ListTransactionAccountOptionsUseCase,
  ListTransactionCategoryOptionsUseCase,
  GetCardReferenceRateUseCase,
  PreviewInstallmentsUseCase,
  SaveStoredDraftUseCase,
  UpdateTransactionUseCase,
} from '../../../application/transaction-use-cases';
import {
  AMORTIZATION_METHODS,
  AmortizationMethod,
  CardReferenceRate,
  FinancingPromotion,
  FinancingTermsInput,
  PROMOTION_KINDS,
  PromotionKind,
  TransactionFinancing,
} from '../../../domain/financing-terms';
import {
  ExchangeRate,
  INSTALLMENTS_MAX,
  INSTALLMENTS_MIN,
  INSTALLMENT_CHOICES,
  INTEREST_RATE_MAX,
  INTEREST_RATE_MIN,
  InstallmentPreview,
  InstallmentPreviewRequest,
  Transaction,
  TransactionMonth,
  TransactionPrefill,
  StoredDraftInput,
  TRANSACTION_AMOUNT_MAX_DECIMALS,
  TRANSACTION_AMOUNT_MAX_INTEGER_DIGITS,
  TRANSACTION_CATEGORY_NAME_MAX_LENGTH,
  TRANSACTION_DESCRIPTION_MAX_LENGTH,
  TRANSACTION_TIME_ZONE,
  TransactionAccountOption,
  TransactionCategoryOption,
  TransactionCurrency,
  TransactionDraft,
  TransactionType,
  categoryAppliesTo,
  dayOf,
  exceedsAvailable,
  isCardAdvanceRoute,
  requiredRouteCategoryCode,
  ROUTE_CATEGORY_CODES,
  isCrossCurrency,
  isTransactionCurrency,
  isTransactionType,
  isUsableAccount,
  parseMonth,
  previewDestinationAmount,
  roundAwayFromZero,
  financingCardId,
  GmfChargeAction,
  TransactionGmfChoice,
} from '../../../domain/transaction';
import {
  ACCOUNT_ERROR_CODES,
  ADVANCE_FEE_ERROR_CODES,
  AMOUNT_ERROR_CODES,
  CATEGORY_ERROR_CODES,
  DESCRIPTION_ERROR_CODES,
  INSTALLMENT_ERROR_CODES,
  NEW_CATEGORY_ERROR_CODES,
  RATE_ERROR_CODES,
  TransactionError,
  TransactionErrorCode,
} from '../../../domain/transaction-error';
import { currencySymbol, formatMoney } from '../../money-format';
import { TransactionWorkspace } from '../../transaction-workspace';
import { UnconfirmedSubmissions } from '../../unconfirmed-submissions';
import { injectTransactionsTranslations } from '../../transactions-translations';
import { TransactionDeleteConfirmationComponent } from '../delete-confirmation/delete-confirmation.component';
import { amountValidator, parseAmount } from '../../validators/amount.validator';
import { transactionName } from '../../transaction-name';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { PREFILL_STATE_KEY, newIdempotencyKey } from '../../idempotency-key';
import { BudgetPlanImpactRequest } from '../../../domain/budget-plan-impact';
import { BudgetPlanImpactComponent } from '../budget-plan-impact/budget-plan-impact.component';
import { LowAmountImpactRequest } from '../../../domain/low-amount-impact';
import { LowAmountImpactComponent } from '../low-amount-impact/low-amount-impact.component';
import { UnconfirmedSubmissionComponent } from '../unconfirmed-submission/unconfirmed-submission.component';
import { GmfPreviewComponent } from '../gmf-preview/gmf-preview.component';
import { GmfPreviewRequest } from '../../../domain/gmf-preview';

/** Estado de una lista de opciones que se carga aparte del formulario. */
type OptionsStatus = 'loading' | 'ready' | 'error';

/**
 * Estado de la TRM de una transferencia entre monedas. Cada estado recuerda la fecha que se
 * consultó, para no mostrar ni usar la TRM de otra fecha mientras llega la nueva.
 */
type RateState =
  | { status: 'idle' }
  | { status: 'loading'; date: string }
  | { status: 'ready'; date: string; rate: ExchangeRate }
  | { status: 'error'; date: string; message: string };

/** Estado del plan de cuotas que calcula el backend para la compra que se está escribiendo. */
type InstallmentPreviewState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; preview: InstallmentPreview }
  | { status: 'error'; message: string };

/**
 * Estado del movimiento que se edita: sin edición (registro nuevo), cargando, listo, bloqueado
 * por un mes cerrado o una cuenta de solo lectura, inexistente, o error al cargarlo.
 */
type EditStatus = 'none' | 'loading' | 'ready' | 'locked' | 'notFound' | 'error';

/**
 * Qué sabe la persona de la tasa de una compra a cuotas (fase 07): la de referencia de la tarjeta (editable), otra
 * tasa, sin interés (0 % confirmado) o desconocida. Nunca se asume 0 % sin que la persona lo diga.
 */
type RateOption = 'reference' | 'custom' | 'zero' | 'unknown';

/** Opciones de tasa en el orden en que se muestran. */
const RATE_OPTIONS: readonly RateOption[] = ['reference', 'custom', 'zero', 'unknown'];

/** Promoción elegida en el formulario; `none` sin promoción. */
type PromotionChoice = 'none' | PromotionKind;

/** Tasa de referencia de la tarjeta para el día de la compra; recuerda qué tarjeta y día se consultaron. */
type ReferenceState =
  | { status: 'idle' }
  | { status: 'loading'; cardId: number; day: string }
  | { status: 'ready'; cardId: number; day: string; rate: CardReferenceRate }
  | { status: 'error'; cardId: number; day: string };

/** La opción lleva una tasa escrita. */
function hasRate(option: RateOption): boolean {
  return option === 'reference' || option === 'custom';
}

/** Montos sugeridos al pagar una tarjeta: lo que falta del extracto o toda la deuda. */
type PayPreset = 'statement' | 'all';

/** Pago de tarjeta que se abrió desde un extracto (`?payCard=&statement=&due=`). */
interface CardPayment {
  cardId: number;
  /** Mes del extracto que se paga; null si no se indicó. */
  statement: TransactionMonth | null;
  /** Lo que falta por pagar del extracto, en la moneda de la tarjeta; null si no se indicó. */
  due: number | null;
}

/** Mensaje a mostrar bajo un campo: clave de traducción y sus parámetros. */
interface FieldMessage {
  key: string;
  params?: Record<string, unknown>;
}

/** Ruta del listado, a la que vuelve el panel al cerrarse. */
const LIST_URL = '/transactions';

/** Meses del impacto en el presupuesto que se muestran antes de «Ver todos». */
const BUDGET_IMPACT_PREVIEW_COUNT = 3;

/** Orden del selector de tipo: el gasto es el movimiento más frecuente. */
const TYPE_ORDER: readonly TransactionType[] = ['expense', 'income', 'transfer'];

/**
 * Panel para registrar un ingreso, un gasto o una transferencia junto a la lista (en mobile ocupa
 * la pantalla). Vive en la ruta hija `new/:type` y avisa al listado mediante `TransactionWorkspace`.
 */
@Component({
  selector: 'app-transaction-panel',
  imports: [
    MoneyInputDirective,
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    LucideCircleAlert,
    LucideLock,
    LucidePlus,
    LucideTrash2,
    LucideX,
    SelectComponent,
    DatePickerComponent,
    LockedDateNoteComponent,
    TransactionDeleteConfirmationComponent,
    EarlyDateNoteComponent,
    ReopenPeriodButtonComponent,
    BudgetPlanImpactComponent,
    LowAmountImpactComponent,
    UnconfirmedSubmissionComponent,
    GmfPreviewComponent,
  ],
  templateUrl: './transaction-panel.component.html',
})
export class TransactionPanelComponent {
  private readonly createTransaction = inject(CreateTransactionUseCase);
  private readonly confirmDraft = inject(ConfirmStoredDraftUseCase);
  private readonly saveStoredDraft = inject(SaveStoredDraftUseCase);
  private readonly updateTransaction = inject(UpdateTransactionUseCase);
  private readonly getTransaction = inject(GetTransactionUseCase);
  private readonly getExchangeRate = inject(GetExchangeRateUseCase);
  private readonly listAccounts = inject(ListTransactionAccountOptionsUseCase);
  private readonly listCategories = inject(ListTransactionCategoryOptionsUseCase);
  private readonly createCategory = inject(CreateTransactionCategoryUseCase);
  private readonly injector = inject(Injector);
  private readonly previewInstallments = inject(PreviewInstallmentsUseCase);
  private readonly getReferenceRate = inject(GetCardReferenceRateUseCase);
  private readonly route = inject(ActivatedRoute);
  private readonly workspace = inject(TransactionWorkspace);
  private readonly submissions = inject(UnconfirmedSubmissions);
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly translations = injectTransactionsTranslations();
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly lockedNote = viewChild(LockedDateNoteComponent);
  private readonly earlyNote = viewChild(EarlyDateNoteComponent);
  private readonly newCategoryInput = viewChild<ElementRef<HTMLInputElement>>('newCategoryInput');

  protected readonly listUrl = LIST_URL;
  protected readonly typeOrder = TYPE_ORDER;
  protected readonly locale = inject(LanguageService).language;
  /** Patrones de fecha del idioma activo, con el mes en letras. */
  protected readonly shortDay = computed(() => shortDayPattern(this.locale()));
  protected readonly day = computed(() => dayPattern(this.locale()));
  protected readonly descriptionMax = TRANSACTION_DESCRIPTION_MAX_LENGTH;
  protected readonly installmentChoices = INSTALLMENT_CHOICES;
  protected readonly installmentLimits = { min: INSTALLMENTS_MIN, max: INSTALLMENTS_MAX };
  protected readonly rateLimits = { min: INTEREST_RATE_MIN, max: INTEREST_RATE_MAX };
  protected readonly rateOptions = RATE_OPTIONS;
  protected readonly amortizationMethods = AMORTIZATION_METHODS;
  protected readonly promotionChoices: readonly PromotionChoice[] = ['none', ...PROMOTION_KINDS];
  protected readonly amountParams = {
    decimals: TRANSACTION_AMOUNT_MAX_DECIMALS,
    digits: TRANSACTION_AMOUNT_MAX_INTEGER_DIGITS,
  };

  /** Límite del selector de fecha: el backend no tiene TRM para fechas futuras. */
  protected readonly today = todayInputDate();

  /** Tipo de movimiento que se registra; lo dicta la ruta. */
  protected readonly type = signal<TransactionType>('expense');

  protected readonly isSubmitting = signal(false);
  protected readonly isSavingDraft = signal(false);
  /** Borrador que se está completando (abierto desde la lista de borradores o el registro rápido). */
  protected readonly draftId = signal<number | null>(null);
  /**
   * Clave de idempotencia del movimiento nuevo: la misma en sus reintentos (el backend devuelve el
   * original si el primero sí alcanzó a guardarse) y una nueva después de guardarlo.
   */
  protected readonly idempotencyKey = signal(newIdempotencyKey());

  /** Movimiento que se edita (ruta `:id/edit`); `null` al registrar uno nuevo. */
  protected readonly editing = signal<Transaction | null>(null);
  /** Fase 07: la tarjeta a cuya financiación lleva el movimiento en edición, si tiene abonos. */
  protected readonly editingFinancingCardId = computed(() => {
    const transaction = this.editing();
    return transaction ? financingCardId(transaction) : null;
  });
  protected readonly editStatus = signal<EditStatus>('none');
  protected readonly editError = signal('');
  /** Si se pidió eliminar el movimiento que se edita y se espera la confirmación. */
  protected readonly askingDelete = signal(false);
  private editId: number | null = null;
  /** El último prellenado aplicado, para no repetirlo en la misma navegación. */
  private appliedPrefill: TransactionPrefill | null = null;
  /** Carga en curso del movimiento a editar; se cancela al pasar a otro para que no pise al actual. */
  private editLoad: Subscription | null = null;
  /** Monto tal como se escribió al llenar el formulario; si no cambia, se envía el monto guardado. */
  private filledAmountText: string | null = null;
  protected readonly formError = signal('');

  protected readonly accountsStatus = signal<OptionsStatus>('loading');
  private readonly accounts = signal<TransactionAccountOption[]>([]);
  protected readonly categoriesStatus = signal<OptionsStatus>('loading');
  /** Categorías activas del tipo y, al editar, la original aunque ya esté desactivada. */
  protected readonly categories = signal<TransactionCategoryOption[]>([]);
  /** Último resultado de la consulta de la TRM; `rateState` lo cruza con la fecha vigente. */
  private readonly rateResult = signal<RateState>({ status: 'idle' });

  /** Errores que devolvió el backend para cada campo; se limpian al cambiar el campo. */
  protected readonly amountServerError = signal<TransactionErrorCode | null>(null);
  protected readonly accountServerError = signal<TransactionErrorCode | null>(null);
  protected readonly categoryServerError = signal<TransactionErrorCode | null>(null);
  protected readonly descriptionServerError = signal<TransactionErrorCode | null>(null);
  protected readonly installmentsServerError = signal<TransactionErrorCode | null>(null);
  protected readonly advanceFeeServerError = signal<TransactionErrorCode | null>(null);
  /** Mes cerrado de una cuota (distinto del de la fecha) que impidió guardar la compra. */
  protected readonly closedInstallmentMonth = signal<TransactionMonth | null>(null);

  /** Pago de tarjeta abierto desde un extracto; null en un movimiento normal. */
  protected readonly cardPayment = signal<CardPayment | null>(null);
  /** Monto sugerido elegido; se suelta en cuanto la persona escribe otro monto. */
  protected readonly payPreset = signal<PayPreset | null>(null);
  /** Texto que puso el monto sugerido, para saber si la persona lo cambió después. */
  private presetText: string | null = null;

  protected readonly form = this.formBuilder.group({
    amount: ['', amountValidator],
    description: ['', Validators.maxLength(TRANSACTION_DESCRIPTION_MAX_LENGTH)],
    /**
     * Categoría opcional de su mismo tipo (fase 03): `null` guarda el movimiento sin categoría. El
     * pago de tarjeta y el avance reciben su categoría de sistema aunque llegue vacía.
     */
    categoryId: this.formBuilder.control<number | null>(null),
    /** Cuenta de un ingreso (a la que entra) o de un gasto (de la que sale). */
    accountId: this.formBuilder.control<number | null>(null),
    fromAccountId: this.formBuilder.control<number | null>(null),
    toAccountId: this.formBuilder.control<number | null>(null),
    date: [todayInputDate(), [Validators.required, notInFuture]],
    /** Cuotas de un gasto con tarjeta; 1 en cualquier otro caso. */
    installments: this.formBuilder.control(1),
    /** «Otra»: número de cuotas escrito a mano. */
    customInstallments: ['', customInstallmentsValidator],
    /**
     * Qué se sabe de la tasa (fase 07). Por defecto «Sin interés» sin elegir: al guardar una compra a cuotas así
     * se pide confirmarlo, para no asumir 0 % en silencio.
     */
    rateOption: this.formBuilder.control<RateOption>('zero'),
    /** Método de amortización; null usa el predeterminado de la tarjeta. */
    amortizationMethod: this.formBuilder.control<AmortizationMethod | null>(null),
    /** Promoción de la compra (fase 07). */
    promotion: this.formBuilder.control<PromotionChoice>('none'),
    /** Primeras N cuotas cubiertas por la promoción. */
    promotionInstallments: [''],
    /** Tasa preferencial (% E.A.) de las primeras N cuotas. */
    promotionRate: ['', interestRateValidator],
    /** Tasa efectiva anual (%) cuando hay interés. */
    interestRate: ['', interestRateValidator],
    /** Comisión del banco por un avance; opcional. Deshabilitada (sin validar) fuera de un avance. */
    advanceFee: this.formBuilder.control({ value: '', disabled: true }, optionalAmountValidator),
  });

  protected readonly formValue = toSignal(this.form.valueChanges.pipe(map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  /** Solo se pueden elegir cuentas activas en una moneda soportada; las demás no se ofrecen. */
  private readonly usableAccounts = computed(() => this.accounts().filter(isUsableAccount));

  /**
   * Al editar, la cuenta original de cada rol. El backend deja conservarla aunque ya esté
   * desactivada, pero no elegir otra desactivada ni pasarla al otro rol de la transferencia.
   */
  private readonly originalAccounts = computed(() => {
    const item = this.editing();

    return {
      account: item?.type === 'income' ? item.toAccountId : item?.type === 'expense' ? item.fromAccountId : null,
      from: item?.type === 'transfer' ? item.fromAccountId : null,
      to: item?.type === 'transfer' ? item.toAccountId : null,
    };
  });

  protected readonly accountOptions = computed<SelectOption<number>[]>(() =>
    this.choicesWith(this.originalAccounts().account).map((account) => this.toAccountOption(account)),
  );
  /** Al editar siempre hay al menos la cuenta original, aunque esté desactivada. */
  protected readonly hasUsableAccounts = computed(() => this.usableAccounts().length > 0 || this.editing() !== null);

  /** Cuenta que define la moneda del monto: la del ingreso o gasto, o el origen de la transferencia. */
  protected readonly account = computed(() => {
    const value = this.formValue();
    const id = this.type() === 'transfer' ? value.fromAccountId : value.accountId;

    return this.findAccount(id);
  });
  protected readonly destination = computed(() =>
    this.type() === 'transfer' ? this.findAccount(this.formValue().toAccountId) : null,
  );
  /** Cuentas de las que puede salir una transferencia; al pagar una tarjeta, todas menos esa tarjeta. */
  protected readonly sourceOptions = computed<SelectOption<number>[]>(() => {
    const cardId = this.cardPayment()?.cardId;

    return this.choicesWith(this.originalAccounts().from)
      .filter((account) => account.id !== cardId)
      .map((account) => this.toAccountOption(account));
  });
  /** Cuentas a las que puede llegar la transferencia: todas las utilizables menos el origen. */
  protected readonly destinationOptions = computed<SelectOption<number>[]>(() =>
    this.choicesWith(this.originalAccounts().to)
      .filter((account) => account.id !== this.formValue().fromAccountId)
      .map((account) => this.toAccountOption(account)),
  );

  /** Saldo actual de la cuenta elegida, ya formateado; `null` si no se conoce. */
  protected readonly balanceText = computed(() => this.balanceOf(this.account()));
  /** Saldo actual de la cuenta destino de la transferencia. */
  protected readonly destinationBalanceText = computed(() => this.balanceOf(this.destination()));

  /**
   * Categoría de sistema que exige la ruta de la transferencia (pago de tarjeta o avance); null si
   * admite cualquiera del usuario.
   */
  private readonly requiredCategoryCode = computed(() =>
    this.type() === 'transfer' ? requiredRouteCategoryCode(this.account(), this.destination()) : null,
  );

  /**
   * Categorías que admite la ruta elegida: si exige una de sistema, solo esa; si no, todas menos
   * las de sistema reservadas al pago de tarjeta y al avance.
   */
  private readonly routeCategories = computed(() => {
    const required = this.requiredCategoryCode();

    return this.categories().filter((category) =>
      required ? category.code === required : !ROUTE_CATEGORY_CODES.includes(category.code ?? ''),
    );
  });

  /**
   * La ruta exige una categoría de sistema que el usuario todavía no tiene (su primer pago de tarjeta
   * o su primer avance): el backend la crea y la asigna al guardar, así que no se ofrece selector.
   */
  protected readonly autoSystemCategory = computed(() => {
    const required = this.requiredCategoryCode();

    return required && this.categoriesStatus() === 'ready' && this.routeCategories().length === 0 ? required : null;
  });

  /** Si se puede dejar sin categoría y crear una nueva: en todo movimiento salvo el pago de tarjeta y el avance. */
  protected readonly categoryIsFree = computed(() => this.requiredCategoryCode() === null);

  /**
   * Opciones del selector de categoría: «Sin categoría» (salvo cuando la ruta exige una de sistema)
   * y las activas del tipo (y la original al editar).
   */
  protected readonly categoryOptions = computed<SelectOption<number | null>[]>(() => {
    // Las categorías de sistema se nombran por su código, en el idioma activo, cuando el scope ya cargó.
    const ready = this.translations() !== null;
    const options: SelectOption<number | null>[] = this.routeCategories().map((category) => {
      const name = category.code && ready
        ? this.transloco.translate(`transactions.systemCategories.${category.code}`)
        : category.name;

      return { value: category.id, label: category.isActive ? name : this.inactiveLabel(name) };
    });

    if (!this.categoryIsFree()) {
      return options;
    }

    const none = ready ? this.transloco.translate('transactions.form.noCategory') : '';

    return [{ value: null, label: none }, ...options];
  });

  /** Formulario breve para crear una categoría sin salir del movimiento; abierto o no. */
  protected readonly creatingCategory = signal(false);
  protected readonly isCreatingCategory = signal(false);
  /** Error al crear la categoría: un código conocido o un texto ya traducido. */
  protected readonly newCategoryError = signal<FieldMessage | string | null>(null);
  protected readonly newCategoryNameMax = TRANSACTION_CATEGORY_NAME_MAX_LENGTH;
  /** Nombre de la categoría nueva; va fuera del formulario del movimiento para no afectar su validez. */
  protected readonly newCategoryName = this.formBuilder.control('', [
    Validators.maxLength(TRANSACTION_CATEGORY_NAME_MAX_LENGTH),
  ]);
  private readonly newCategoryValue = toSignal(this.newCategoryName.valueChanges, { initialValue: '' });
  protected readonly newCategoryLength = computed(() => this.newCategoryValue().length);

  /** Mensaje del fallo de la TRM, si lo hay. */
  protected readonly rateMessage = computed(() => {
    const state = this.rateState();

    return state.status === 'error' ? state.message : '';
  });

  protected readonly currency = computed(() => this.account()?.currency ?? 'COP');
  protected readonly symbol = computed(() => currencySymbol(this.currency(), this.locale()));
  protected readonly descriptionLength = computed(() => this.formValue().description.length);

  /** Si la transferencia cambia de moneda y el monto que llega se calcula con la TRM. */
  protected readonly crossCurrency = computed(() => {
    const from = this.account();
    const to = this.destination();

    return this.type() === 'transfer' && !!from && !!to && isCrossCurrency(from.currency, to.currency);
  });

  /** Fecha para la que se consulta la TRM; `null` cuando no hace falta o la fecha no es válida. */
  private readonly rateDate = computed(() => {
    const date = this.formValue().date;

    return this.crossCurrency() && date && date <= todayInputDate() ? date : null;
  });

  /**
   * Estado de la TRM para la fecha elegida. Si el resultado guardado es de otra fecha, la nueva
   * consulta aún no llegó: se trata como cargando y no se permite transferir con la TRM anterior.
   */
  protected readonly rateState = computed<RateState>(() => {
    const date = this.rateDate();
    const result = this.rateResult();

    if (date === null) {
      return { status: 'idle' };
    }

    return result.status !== 'idle' && result.date === date ? result : { status: 'loading', date };
  });
  private readonly rateRetries = new Subject<void>();

  /** Monto escrito, si es válido. */
  private readonly amount = computed(() => {
    const value = parseAmount(this.formValue().amount);

    return Number.isFinite(value) && value > 0 ? value : null;
  });

  /** Lo que llega a la cuenta destino de una transferencia entre monedas, sin formato. */
  private readonly previewAmount = computed(() => {
    const state = this.rateState();
    const from = this.account();
    const to = this.destination();
    const amount = this.amount();

    if (state.status !== 'ready' || !this.crossCurrency() || !from || !to || amount === null) {
      return null;
    }

    return previewDestinationAmount(
      amount,
      from.currency as TransactionCurrency,
      to.currency as TransactionCurrency,
      state.rate.rate,
    );
  });

  /** Vista previa de lo que llega a la cuenta destino, ya formateada. */
  protected readonly preview = computed(() => {
    const state = this.rateState();
    const from = this.account();
    const to = this.destination();
    const amount = this.amount();

    if (state.status !== 'ready' || !this.crossCurrency() || !from || !to || amount === null) {
      return null;
    }

    const value = previewDestinationAmount(
      amount,
      from.currency as TransactionCurrency,
      to.currency as TransactionCurrency,
      state.rate.rate,
    );

    return formatMoney(value, to.currency, this.locale());
  });

  /** Datos de la TRM para la lista de definición: vigencia, valor y fórmula aplicada. */
  protected readonly rateDetails = computed(() => {
    const state = this.rateState();
    const from = this.account();

    if (state.status !== 'ready' || !from) {
      return null;
    }

    const locale = this.locale();
    const { rate, validFrom, validTo } = state.rate;
    const amount = this.amount();

    return {
      validity: {
        from: formatDate(validFrom, 'mediumDate', locale),
        to: formatDate(validTo, 'mediumDate', locale),
      },
      rate: formatMoney(rate, 'COP', locale),
      formula:
        amount === null
          ? null
          : {
              key: `transactions.form.rate.${from.currency === 'COP' ? 'formulaDivide' : 'formulaMultiply'}`,
              params: { amount: formatMoney(amount, from.currency, locale), rate: formatMoney(rate, 'COP', locale) },
            },
    };
  });

  /** Si la fecha elegida cae en un mes cerrado: no se puede guardar hasta reabrirlo o cambiarla. */
  protected readonly dateLocked = computed(() => this.lockedNote()?.locked() ?? false);

  /**
   * Sin TRM no se puede calcular ni crear una transferencia entre monedas, y no se guarda un
   * movimiento con fecha en un mes cerrado.
   */
  protected readonly canSubmit = computed(
    () =>
      !this.isSubmitting() &&
      !this.dateLocked() &&
      !this.insufficientFunds() &&
      (!this.crossCurrency() || this.rateState().status === 'ready') &&
      (!this.installable() || (this.interestRate() !== undefined && this.financingTerms() !== undefined)),
  );

  /** Un gasto con tarjeta: puede ser a cuotas y muestra el cupo que queda. */
  protected readonly isCardExpense = computed(() => this.type() === 'expense' && this.account()?.isCreditCard === true);

  /**
   * Un avance: transferencia de una tarjeta a una cuenta normal. Puede ser a cuotas y llevar la
   * comisión del banco. Un pago de tarjeta nunca lo es: su destino es la tarjeta.
   */
  protected readonly isCardAdvance = computed(
    () => this.type() === 'transfer' && !this.cardPayment() && isCardAdvanceRoute(this.account(), this.destination()),
  );

  /** Movimiento que sale de una tarjeta y se cobra en cuotas: una compra o un avance. */
  protected readonly installable = computed(() => this.isCardExpense() || this.isCardAdvance());

  /** Comisión del avance escrita y válida; null sin comisión, fuera de un avance o si no es válida. */
  private readonly advanceFee = computed(() => {
    const text = this.formValue().advanceFee.trim();

    if (!this.isCardAdvance() || !text || amountValidator(this.form.controls.advanceFee) !== null) {
      return null;
    }

    return parseAmount(text);
  });

  /** Comisión y total a pagar del avance con ella; la comisión no entra en el plan de cuotas. */
  protected readonly advanceTotal = computed(() => {
    const fee = this.advanceFee();
    const state = this.installmentPreview();

    if (fee === null || state.status !== 'ready') {
      return null;
    }

    return { fee: this.money(fee), total: this.money(state.preview.totalAmount + fee) };
  });

  /** Se puede cobrar interés: una compra a 2 cuotas o más, o un avance aun a 1 cuota. */
  protected readonly interestApplies = computed(() => this.formValue().installments > 1 || this.isCardAdvance());

  /** Tasa escrita, si aplica y es válida; null sin interés. `undefined` si falta o no es válida. */
  private readonly interestRate = computed<number | null | undefined>(() => {
    const value = this.formValue();

    if (!hasRate(value.rateOption) || !this.interestApplies()) {
      return null;
    }

    const rate = parseAmount(value.interestRate);

    return value.interestRate.trim() && Number.isFinite(rate) && this.form.controls.interestRate.valid ? rate : undefined;
  });

  /** Tasa de referencia de la tarjeta para el día de la compra (fase 07). */
  protected readonly referenceState = signal<ReferenceState>({ status: 'idle' });

  /** La tasa de referencia que corresponde a la tarjeta y el día actuales; null si no hay o no ha llegado. */
  protected readonly reference = computed<CardReferenceRate | null>(() => {
    const state = this.referenceState();
    const account = this.account();

    return state.status === 'ready' && account?.id === state.cardId && state.day === this.formValue().date ? state.rate : null;
  });

  /** Método que se aplicará: el elegido o, sin elegir, el predeterminado de la tarjeta. */
  protected readonly effectiveMethod = computed<AmortizationMethod>(
    () => this.formValue().amortizationMethod ?? this.reference()?.defaultAmortizationMethod ?? 'fixedPayment',
  );

  /** Se ofrece la promoción: una compra o avance a 2 cuotas o más. */
  protected readonly promotionApplies = computed(() => this.installable() && this.formValue().installments > 1);

  /** Promoción escrita y válida; null sin promoción; `undefined` si falta o no es válida. */
  private readonly promotion = computed<FinancingPromotion | null | undefined>(() => {
    const value = this.formValue();

    if (!this.promotionApplies() || value.promotion === 'none') {
      return null;
    }

    if (value.promotion === 'interestFree') {
      return { kind: 'interestFree' };
    }

    const covered = Number(value.promotionInstallments.trim());
    const coveredValid = /^\d+$/.test(value.promotionInstallments.trim()) && covered >= 1 && covered < value.installments;

    if (!coveredValid) {
      return undefined;
    }

    if (value.promotion === 'interestFreeInstallments') {
      return { kind: 'interestFreeInstallments', installments: covered };
    }

    const rate = parseAmount(value.promotionRate);

    return value.promotionRate.trim() && Number.isFinite(rate) && this.form.controls.promotionRate.valid
      ? { kind: 'preferentialRate', installments: covered, annualInterestRate: rate }
      : undefined;
  });

  /**
   * Condiciones de la financiación que se envían (fase 07); null si no aplica (fuera de una compra o avance que
   * cobre interés); `undefined` si falta algún dato válido.
   */
  private readonly financingTerms = computed<FinancingTermsInput | null | undefined>(() => {
    if (!this.installable() || !this.interestApplies()) {
      return null;
    }

    const value = this.formValue();
    const rate = this.interestRate();
    const promotion = this.promotion();

    if (rate === undefined || promotion === undefined) {
      return undefined;
    }

    // Solo «Tasa de la tarjeta» depende de la referencia: así su llegada no reinicia el plan de las demás opciones.
    const reference = value.rateOption === 'reference' ? (this.reference()?.annualRate ?? null) : null;
    let terms: Pick<FinancingTermsInput, 'rateKind' | 'rateSource'>;

    switch (value.rateOption) {
      case 'reference':
      case 'custom':
        // Una tasa escrita de 0 es «sin interés»; la de referencia solo cuenta como tal si no se cambió.
        terms =
          rate === 0
            ? { rateKind: 'zero', rateSource: 'manual' }
            : {
                rateKind: 'known',
                rateSource: value.rateOption === 'reference' && reference !== null && rate === reference ? 'cardReference' : 'manual',
              };
        break;
      case 'zero':
        terms = { rateKind: 'zero', rateSource: null };
        break;
      case 'unknown':
        terms = { rateKind: 'unknown', rateSource: null };
        break;
    }

    return { ...terms, rateType: null, amortizationMethod: value.amortizationMethod, promotion };
  });

  /** Lo que se le pide al backend para calcular el plan; null si aún falta algún dato válido. */
  private readonly previewRequest = computed<InstallmentPreviewRequest | null>(() => {
    const account = this.account();
    const amount = this.amount();
    const value = this.formValue();
    const rate = this.interestRate();

    if (!this.installable() || !account || amount === null || !value.date || value.date > todayInputDate()) {
      return null;
    }

    if (rate === undefined || value.installments < INSTALLMENTS_MIN || value.installments > INSTALLMENTS_MAX) {
      return null;
    }

    const financing = this.financingTerms();

    if (financing === undefined) {
      return null;
    }

    return {
      fromAccountId: account.id,
      amount,
      date: toUtcIso(value.date),
      installments: value.installments,
      annualInterestRate: rate,
      // Un avance se simula sin categoría: la de transferencia no aplica a las cuotas.
      categoryId: this.isCardAdvance() ? null : value.categoryId,
      isAdvance: this.isCardAdvance(),
      financing,
    };
  });

  protected readonly installmentPreview = signal<InstallmentPreviewState>({ status: 'idle' });

  /** La persona eligió a propósito «Sin interés» o «Con interés» (o el movimiento ya lo traía). */
  private readonly interestChosen = signal(false);
  /** Se pidió confirmar que la compra a cuotas no tiene interés. */
  private readonly askingNoInterest = signal(false);

  /** Compra nueva con tarjeta a 2 cuotas o más, sin tasa, sin que la persona haya elegido «Sin interés». */
  private readonly needsNoInterestConfirmation = computed(
    () =>
      !this.editing() &&
      this.isCardExpense() &&
      this.formValue().installments > 1 &&
      this.formValue().rateOption === 'zero' &&
      this.formValue().promotion !== 'interestFree' &&
      !this.interestChosen(),
  );

  /** Muestra el aviso «Registrar sin intereses» mientras siga aplicando. */
  protected readonly showNoInterestPrompt = computed(() => this.askingNoInterest() && this.needsNoInterestConfirmation());

  /**
   * Movimiento para el aviso de impacto en los presupuestos (fase 05.1): un gasto o compra con tarjeta, o un
   * avance. null en ingresos, transferencias normales, pagos de tarjeta o mientras falte un dato válido. Es solo
   * un aviso: nunca bloquea el guardado.
   */
  protected readonly budgetPlanImpactRequest = computed<BudgetPlanImpactRequest | null>(() => {
    const type = this.type();
    const value = this.formValue();
    const amount = this.amount();
    const account = this.account();

    if (type === 'income' || amount === null || !account || this.cardPayment() || !value.date) {
      return null;
    }

    if (type === 'transfer' && !this.isCardAdvance()) {
      return null;
    }

    const installable = this.installable();
    const rate = this.interestRate();

    return {
      type,
      fromAccountId: account.id,
      toAccountId: type === 'transfer' ? (this.destination()?.id ?? null) : null,
      categoryId: type === 'expense' ? value.categoryId : null,
      amount,
      date: toUtcIso(value.date),
      installments: installable ? value.installments : null,
      annualInterestRate: installable ? (rate ?? null) : null,
      // La comisión del avance consume los presupuestos que la cuentan (limitación de la fase 05.1).
      advanceFee: this.isCardAdvance() ? this.advanceFee() : null,
      excludeTransactionId: this.editing()?.id ?? null,
      financing: installable ? (this.financingTerms() ?? null) : null,
    };
  });
  /**
   * Movimiento para el aviso de impacto en los depósitos de bajo monto (fase 08): ingresos, gastos y transferencias
   * (también pagos de tarjeta), con la fecha elegida. Al editar se excluye el movimiento original. null mientras falte
   * un dato válido. Es solo un aviso: nunca bloquea el guardado.
   */
  protected readonly lowAmountImpactRequest = computed<LowAmountImpactRequest | null>(() => {
    const type = this.type();
    const value = this.formValue();
    const amount = this.amount();
    const account = this.account();
    const destination = this.destination();

    if (amount === null || !account || !value.date || (type === 'transfer' && !destination)) {
      return null;
    }

    return {
      type,
      fromAccountId: type === 'income' ? null : account.id,
      toAccountId: type === 'income' ? account.id : type === 'transfer' ? destination!.id : null,
      amount,
      date: toUtcIso(value.date),
      excludeTransactionId: this.editing()?.id ?? null,
    };
  });

  /**
   * Fase 09: movimiento para la estimación del GMF (gastos y transferencias; un ingreso no es disposición). El backend
   * decide si aplica según la cuenta. Nunca bloquea el guardado.
   */
  protected readonly gmfPreviewRequest = computed<GmfPreviewRequest | null>(() =>
    this.type() === 'income' ? null : this.lowAmountImpactRequest(),
  );
  /** Fase 09: GMF que se confirma al guardar; null = no se toca (queda estimado o como estaba). */
  protected readonly gmfChoice = signal<TransactionGmfChoice | null>(null);
  /** Se eligió confirmar el cobro con un importe que no es válido: no se guarda como si no se hubiera elegido. */
  protected readonly gmfInvalid = signal(false);
  /** Fase 09: GMF ya confirmado del movimiento que se edita, formateado; null si no tiene. */
  protected readonly gmfConfirmedText = computed(() => {
    const amount = this.editing()?.gmfConfirmedAmount;

    return amount == null ? null : formatMoney(amount, 'COP', this.locale());
  });
  /** Fase 09: el backend pidió decidir qué pasa con el GMF confirmado del movimiento que se edita. */
  protected readonly askingGmfAction = signal(false);
  /** Fase 09: acción elegida para el GMF confirmado al editar; solo se envía tras la pregunta. */
  private readonly gmfChargeAction = signal<GmfChargeAction | null>(null);

  /** «Conservar» o «eliminar» el GMF confirmado: guarda de nuevo con esa decisión. */
  protected chooseGmfAction(action: 'keep' | 'remove'): void {
    this.gmfChargeAction.set(action);
    this.askingGmfAction.set(false);
    this.submit();
  }

  /** Muestra todos los meses del impacto en el presupuesto, no solo los primeros. */
  protected readonly showAllBudgetImpact = signal(false);
  /** Meses del impacto en el presupuesto que se ven sin expandir. */
  protected readonly budgetImpactPreviewCount = BUDGET_IMPACT_PREVIEW_COUNT;

  /** Nombre de la categoría elegida, para el impacto proyectado en su presupuesto. */
  protected readonly categoryName = computed(() => {
    const id = this.formValue().categoryId;

    return id == null ? null : (this.categoryOptions().find((option) => option.value === id)?.label ?? null);
  });

  /**
   * Cupo disponible de la tarjeta antes y después de la compra o el avance: baja todo el capital y,
   * en un avance, también la comisión.
   */
  protected readonly creditAfterPurchase = computed(() => {
    const account = this.account();
    const amount = this.amount();

    if (!this.installable() || !account || account.availableCredit === null) {
      return null;
    }

    const after = amount === null ? null : account.availableCredit - amount - (this.advanceFee() ?? 0);

    return {
      name: account.name,
      before: formatMoney(account.availableCredit, account.currency, this.locale()),
      after: after === null ? null : formatMoney(after, account.currency, this.locale()),
    };
  });

  /**
   * Si el gasto o la transferencia supera el saldo de la cuenta origen (o el cupo, en una tarjeta):
   * el disponible ya formateado y si es cupo; null si alcanza. Al editar desde la misma cuenta, lo
   * que ya descontó el movimiento original vuelve a estar disponible.
   */
  protected readonly insufficientFunds = computed(() => {
    const account = this.account();
    const amount = this.amount();

    if (this.type() === 'income' || !account || amount === null) {
      return null;
    }

    const original = this.editing();
    const sameAccount = original !== null && original.type !== 'income' && original.fromAccountId === account.id;
    const refund = sameAccount ? original.amount + (original.isCardAdvance ? (original.advanceFee ?? 0) : 0) : 0;
    const spend = amount + (this.advanceFee() ?? 0);

    // Como el backend: al editar desde la misma cuenta no se bloquea si lo que sale no aumenta,
    // aunque la cuenta ya esté sobregirada.
    if (sameAccount && spend <= refund) {
      return null;
    }

    const exceeded = exceedsAvailable(account, spend, refund);

    return exceeded
      ? { available: formatMoney(Math.max(0, exceeded.available), account.currency, this.locale()), credit: account.isCreditCard }
      : null;
  });

  /** Filtros del listado que el panel conserva al cerrarse. */
  private readonly queryParams = toSignal(this.route.queryParams, { initialValue: {} as Record<string, unknown> });

  /** Las pestañas de tipo conservan los filtros del listado, pero no los datos de un pago de tarjeta. */
  protected readonly typeTabQuery = computed(() => (this.cardPayment() ? {} : this.queryParams()));

  /** Al cerrar, un pago de tarjeta vuelve a su extracto; cualquier otro movimiento, al listado. */
  protected readonly closeLink = computed(() => {
    const payment = this.cardPayment();

    return payment ? ['/accounts', payment.cardId, 'statement'] : [LIST_URL];
  });
  protected readonly closeQuery = computed(() => {
    const payment = this.cardPayment();

    if (!payment) {
      return this.queryParams();
    }

    return payment.statement ? { month: `${payment.statement.year}-${String(payment.statement.month).padStart(2, '0')}` } : {};
  });

  /** La tarjeta que se paga, si el panel se abrió desde un extracto. */
  protected readonly payingCard = computed(() => {
    const payment = this.cardPayment();

    return payment ? this.findAccount(payment.cardId) : null;
  });

  /** Deuda total de la tarjeta que se paga, en positivo y en su moneda. */
  private readonly cardDebt = computed(() => {
    const card = this.payingCard();

    return card?.currentBalance != null && card.currentBalance < 0 ? -card.currentBalance : 0;
  });

  /** Montos sugeridos, en la moneda de la tarjeta; solo los que tienen algo por pagar. */
  protected readonly payPresets = computed(() => {
    const card = this.payingCard();
    const due = this.cardPayment()?.due ?? null;

    if (!card || this.type() !== 'transfer') {
      return [];
    }

    const presets: { id: PayPreset; amount: number }[] = [];

    if (due !== null && due > 0) {
      presets.push({ id: 'statement', amount: due });
    }
    if (this.cardDebt() > 0) {
      presets.push({ id: 'all', amount: this.cardDebt() });
    }

    return presets.map((preset) => ({ ...preset, text: formatMoney(preset.amount, card.currency, this.locale()) }));
  });

  /**
   * Monto sugerido convertido a la moneda de la cuenta origen, que es la que se escribe. Entre monedas
   * usa la TRM de la fecha del pago, la misma con la que el backend calcula lo que llega a la tarjeta.
   */
  private readonly presetSourceAmount = computed<number | null>(() => {
    const preset = this.payPresets().find((item) => item.id === this.payPreset());
    const from = this.account();
    const card = this.payingCard();

    if (!preset || !from || !card) {
      return null;
    }

    if (from.currency === card.currency) {
      return preset.amount;
    }

    const state = this.rateState();

    if (state.status !== 'ready') {
      return null;
    }

    return roundAwayFromZero(card.currency === 'USD' ? preset.amount * state.rate.rate : preset.amount / state.rate.rate);
  });

  /** Cómo quedan la cuenta origen y la deuda de la tarjeta después del pago. */
  protected readonly paymentOutcome = computed(() => {
    const from = this.account();
    const card = this.payingCard();
    const amount = this.amount();

    if (!from || !card || amount === null || this.formValue().toAccountId !== card.id) {
      return null;
    }

    const locale = this.locale();
    const arriving = from.currency === card.currency ? amount : this.previewAmount();

    return {
      fromName: from.name,
      fromAfter: from.currentBalance == null ? null : formatMoney(from.currentBalance - amount, from.currency, locale),
      cardName: card.name,
      debtAfter: arriving === null ? null : formatMoney(Math.max(0, this.cardDebt() - arriving), card.currency, locale),
    };
  });

  private categoriesRequest: Subscription | null = null;

  constructor() {
    const controls = this.form.controls;
    controls.amount.valueChanges.subscribe(() => this.amountServerError.set(null));
    controls.description.valueChanges.subscribe(() => this.descriptionServerError.set(null));
    controls.categoryId.valueChanges.subscribe(() => this.categoryServerError.set(null));
    this.newCategoryName.valueChanges.subscribe(() => this.newCategoryError.set(null));
    controls.accountId.valueChanges.subscribe(() => this.accountServerError.set(null));
    controls.toAccountId.valueChanges.subscribe(() => this.accountServerError.set(null));
    controls.fromAccountId.valueChanges.subscribe((fromId) => {
      this.accountServerError.set(null);

      // El destino no puede ser el mismo origen.
      if (fromId !== null && controls.toAccountId.value === fromId) {
        controls.toAccountId.setValue(null);
      }
    });

    controls.installments.valueChanges.subscribe(() => this.installmentsServerError.set(null));
    controls.interestRate.valueChanges.subscribe(() => this.installmentsServerError.set(null));
    controls.advanceFee.valueChanges.subscribe(() => this.advanceFeeServerError.set(null));
    // La comisión solo se valida (y se envía) en un avance; fuera de él conserva lo escrito.
    // Al volverse avance se propone la categoría de sistema de avances; si deja de serlo, se suelta.
    effect(() => {
      const advance = this.isCardAdvance();

      untracked(() => {
        if (advance) {
          controls.advanceFee.enable({ emitEvent: false });
        } else {
          controls.advanceFee.disable({ emitEvent: false });
        }
      });
    });
    // La categoría sigue a la ruta: se elige la de sistema que exige y se suelta si deja de aplicar.
    effect(() => {
      const required = this.requiredCategoryCode();
      const categories = this.categories();

      untracked(() => this.syncRouteCategory(required, categories));
    });
    controls.date.valueChanges.subscribe(() => this.closedInstallmentMonth.set(null));
    controls.accountId.valueChanges.subscribe(() => this.closedInstallmentMonth.set(null));
    controls.installments.valueChanges.subscribe(() => this.closedInstallmentMonth.set(null));
    controls.customInstallments.valueChanges.subscribe((text) => {
      const value = Number(text.trim());

      if (text.trim() && Number.isInteger(value) && value >= INSTALLMENTS_MIN && value <= INSTALLMENTS_MAX) {
        controls.installments.setValue(value);
      }
    });
    // Si la persona cambia el monto sugerido, la sugerencia deja de estar elegida.
    controls.amount.valueChanges.subscribe((text) => {
      if (this.presetText !== null && text !== this.presetText) {
        this.payPreset.set(null);
        this.presetText = null;
      }
    });

    controls.rateOption.valueChanges.subscribe(() => this.installmentsServerError.set(null));
    controls.promotion.valueChanges.subscribe(() => this.installmentsServerError.set(null));
    this.loadAccounts();

    // Fase 07: la tasa de referencia de la tarjeta para el día de la compra; es una sugerencia editable.
    toObservable(this.referenceKey)
      .pipe(
        debounceTime(200),
        distinctUntilChanged((a, b) => a?.cardId === b?.cardId && a?.day === b?.day),
        switchMap((key) => {
          if (key === null) {
            return of<ReferenceState>({ status: 'idle' });
          }

          return this.getReferenceRate.execute(key.cardId, key.day).pipe(
            map((rate): ReferenceState => ({ status: 'ready', ...key, rate })),
            catchError(() => of<ReferenceState>({ status: 'error', ...key })),
            startWith<ReferenceState>({ status: 'loading', ...key }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.referenceState.set(state));

    // Con la tasa de referencia a la mano, «Tasa de la tarjeta» la escribe (si la persona no escribió otra) y, en
    // una compra nueva donde aún no se eligió nada, se propone como opción.
    effect(() => {
      const reference = this.reference();

      untracked(() => this.applyReference(reference));
    });

    // El plan de cuotas lo calcula el backend; se pide cuando los datos dejan de cambiar.
    toObservable(this.previewRequest)
      .pipe(
        // Un recálculo con los mismos datos no reinicia la espera.
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        debounceTime(300),
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        switchMap((request) => (request === null ? of<InstallmentPreviewState>({ status: 'idle' }) : this.fetchPreview(request))),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.installmentPreview.set(state));

    // Al elegir un monto sugerido se escribe en el campo, ya convertido si hace falta la TRM.
    effect(() => {
      const amount = this.presetSourceAmount();

      if (amount === null) {
        return;
      }

      untracked(() => {
        const text = String(amount);
        this.presetText = text;
        controls.amount.setValue(text);
        controls.amount.markAsDirty();
      });
    });

    // Se pide la TRM al cambiar la fecha o el par de monedas, y al reintentar.
    merge(toObservable(this.rateDate), this.rateRetries.pipe(map(() => this.rateDate())))
      .pipe(
        switchMap((date) => (date === null ? of<RateState>({ status: 'idle' }) : this.fetchRate(date))),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.rateResult.set(state));

    // Al cambiar de tipo con el selector, Angular reutiliza el panel: se adapta con cada parámetro.
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        const id = params.get('id');

        if (id !== null) {
          this.editId = Number(id);
          this.loadForEdit();
          return;
        }

        this.editLoad?.unsubscribe();
        this.filledAmountText = null;
        const type = params.get('type');
        const prefill = this.navigationPrefill();
        this.open(prefill?.type ?? (isTransactionType(type) ? type : 'expense'));
        if (prefill) {
          this.appliedPrefill = prefill;
          this.applyPrefill(prefill);
        }
      });

    // «Completar» otro borrador del mismo tipo con el panel ya abierto no cambia los parámetros de la ruta.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        const prefill = this.navigationPrefill();

        if (prefill && prefill !== this.appliedPrefill && this.editId === null) {
          this.appliedPrefill = prefill;
          this.open(prefill.type);
          this.applyPrefill(prefill);
        }
      });

    // Un pago de tarjeta llega desde el extracto con la tarjeta, el mes y lo que falta por pagar.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((query) => this.openCardPayment(query));

    // Lleva el foco al título para que el lector de pantalla anuncie el panel recién abierto.
    afterNextRender(() => this.heading()?.nativeElement.focus());
  }

  protected amountError(): FieldMessage | null {
    const server = this.amountServerError();

    if (server) {
      return this.codeMessage(server);
    }

    const control = this.form.controls.amount;

    if (!this.showsError(control)) {
      return control.valid ? this.fundsMessage() : null;
    }

    if (control.hasError('amountTooLarge')) {
      return { key: 'transactions.form.amountTooLarge', params: this.amountParams };
    }

    if (control.hasError('amountInvalid')) {
      return { key: 'transactions.form.amountInvalid', params: this.amountParams };
    }

    return control.hasError('amountNotPositive')
      ? { key: 'transactions.form.amountPositive' }
      : { key: 'transactions.form.amountRequired' };
  }

  /** Error del monto cuando supera el saldo o el cupo; se muestra apenas se escribe. */
  private fundsMessage(): FieldMessage | null {
    const funds = this.insufficientFunds();

    return funds
      ? { key: `transactions.form.${funds.credit ? 'overCreditLimit' : 'insufficientFunds'}`, params: { available: funds.available } }
      : null;
  }

  /** Error de la cuenta de un ingreso o gasto. */
  protected accountError(): FieldMessage | null {
    const server = this.accountServerError();

    if (server) {
      return this.codeMessage(server);
    }

    return this.showsError(this.form.controls.accountId)
      ? { key: `transactions.form.accountRequired.${this.type()}` }
      : null;
  }

  protected fromError(): FieldMessage | null {
    return this.showsError(this.form.controls.fromAccountId) ? { key: 'transactions.form.fromRequired' } : null;
  }

  /** Error del destino de una transferencia; los errores de cuenta del backend se muestran aquí. */
  protected toError(): FieldMessage | null {
    const server = this.accountServerError();

    if (server) {
      return this.codeMessage(server);
    }

    return this.showsError(this.form.controls.toAccountId) ? { key: 'transactions.form.toRequired' } : null;
  }

  protected descriptionError(): FieldMessage | null {
    const code =
      this.descriptionServerError() ??
      (this.showsError(this.form.controls.description) ? TransactionErrorCode.DescriptionMaxLength : null);

    return code ? this.codeMessage(code) : null;
  }

  /** La categoría es opcional: solo se muestran los rechazos del backend (tipo o regla de sistema). */
  protected categoryError(): FieldMessage | null {
    const code = this.categoryServerError();

    return code ? this.codeMessage(code) : null;
  }

  /** Abre el formulario breve de nueva categoría y lleva el foco a su nombre. */
  protected startCategoryCreation(): void {
    this.newCategoryName.reset('');
    this.newCategoryError.set(null);
    this.creatingCategory.set(true);
    afterNextRender(() => this.newCategoryInput()?.nativeElement.focus(), { injector: this.injector });
  }

  protected cancelCategoryCreation(): void {
    this.creatingCategory.set(false);
    this.newCategoryError.set(null);
    afterNextRender(() => document.getElementById('transaction-category')?.focus(), { injector: this.injector });
  }

  protected newCategoryMessage(): FieldMessage | string | null {
    const error = this.newCategoryError();

    if (error) {
      return error;
    }

    return this.newCategoryName.touched && this.newCategoryName.hasError('maxlength')
      ? this.codeMessage(TransactionErrorCode.CategoryNameMaxLength)
      : null;
  }

  protected isFieldMessage(message: FieldMessage | string): message is FieldMessage {
    return typeof message !== 'string';
  }

  /**
   * Crea la categoría con el tipo del movimiento y la deja elegida. El resto del formulario no se
   * toca: el monto, las cuentas, la fecha y la descripción siguen como estaban.
   */
  protected submitNewCategory(event?: Event): void {
    // Intro en el nombre no debe enviar el movimiento.
    event?.preventDefault();
    this.newCategoryName.markAsTouched();
    const name = this.newCategoryName.value.trim();

    if (this.isCreatingCategory()) {
      return;
    }

    if (!name) {
      this.newCategoryError.set(this.codeMessage(TransactionErrorCode.CategoryNameRequired));
      return;
    }

    if (this.newCategoryName.invalid) {
      return;
    }

    const type = this.type();
    this.isCreatingCategory.set(true);
    this.createCategory
      .execute(type, name)
      .pipe(finalize(() => this.isCreatingCategory.set(false)))
      .subscribe({
        next: (category) => {
          // Si mientras tanto cambió el tipo, la categoría queda creada pero no aplica a este movimiento.
          if (this.type() !== type) {
            return;
          }

          this.categories.update((current) =>
            [...current.filter((item) => item.id !== category.id), category].sort((a, b) =>
              a.name.localeCompare(b.name),
            ),
          );
          this.form.controls.categoryId.setValue(category.id);
          this.creatingCategory.set(false);
          afterNextRender(() => document.getElementById('transaction-category')?.focus(), {
            injector: this.injector,
          });
        },
        error: (error: unknown) => {
          const code = error instanceof TransactionError ? error.code : null;
          this.newCategoryError.set(
            code && NEW_CATEGORY_ERROR_CODES.includes(code) ? this.codeMessage(code) : this.messageOf(error),
          );
        },
      });
  }

  protected installmentsError(): FieldMessage | null {
    const server = this.installmentsServerError();

    if (server) {
      return this.codeMessage(server);
    }

    const control = this.form.controls.customInstallments;

    return control.touched && control.invalid
      ? { key: 'transactions.form.installments.outOfRange', params: this.installmentLimits }
      : null;
  }

  protected advanceFeeError(): FieldMessage | null {
    const server = this.advanceFeeServerError();

    if (server) {
      return this.codeMessage(server);
    }

    const control = this.form.controls.advanceFee;

    return control.touched && control.invalid ? { key: 'transactions.errors.TRANSACTION_ADVANCE_FEE_INVALID' } : null;
  }

  protected interestRateError(): FieldMessage | null {
    const control = this.form.controls.interestRate;
    const value = this.formValue();

    if (!hasRate(value.rateOption) || !this.interestApplies() || !control.touched) {
      return null;
    }

    if (!value.interestRate.trim()) {
      return { key: 'transactions.form.installments.rateRequired' };
    }

    return control.invalid ? { key: 'transactions.form.installments.rateInvalid', params: this.rateLimits } : null;
  }

  /** Elige un número de cuotas de las opciones rápidas. */
  protected chooseInstallments(count: number): void {
    this.form.controls.customInstallments.setValue('', { emitEvent: false });
    this.form.controls.customInstallments.markAsUntouched();
    this.form.controls.installments.setValue(count);
  }

  protected setInterest(withInterest: boolean): void {
    this.setRateOption(withInterest ? 'custom' : 'zero');
  }

  /** Elige qué se sabe de la tasa; con «Tasa de la tarjeta» escribe la de referencia si la hay. */
  protected setRateOption(option: RateOption): void {
    this.form.controls.rateOption.setValue(option);
    this.interestChosen.set(true);
    this.askingNoInterest.set(false);

    if (option === 'reference') {
      this.applyReference(this.reference(), true);
    }
  }

  /** «No conozco la tasa» desde el aviso: la compra se guarda con tasa desconocida (no 0 %). */
  protected confirmUnknownRate(): void {
    this.setRateOption('unknown');
    this.submit();
  }

  protected setAmortizationMethod(method: AmortizationMethod): void {
    this.form.controls.amortizationMethod.setValue(method);
  }

  protected setPromotion(choice: PromotionChoice): void {
    this.form.controls.promotion.setValue(choice);
  }

  /** Error de la promoción, si la persona ya intentó guardar o tocó el campo. */
  protected promotionError(): FieldMessage | null {
    const value = this.formValue();

    if (!this.promotionApplies() || value.promotion === 'none' || value.promotion === 'interestFree') {
      return null;
    }

    const installmentsControl = this.form.controls.promotionInstallments;
    const rateControl = this.form.controls.promotionRate;

    if (!installmentsControl.touched && !rateControl.touched) {
      return null;
    }

    return this.promotion() === undefined
      ? { key: `transactions.form.financing.promotionErrors.${value.promotion}`, params: { max: value.installments - 1 } }
      : null;
  }

  /** Clave de la tasa de referencia que se consulta: la tarjeta y el día de la compra. */
  private readonly referenceKey = computed<{ cardId: number; day: string } | null>(() => {
    const account = this.account();
    const day = this.formValue().date;

    return this.installable() && account && day && day <= todayInputDate() ? { cardId: account.id, day } : null;
  });

  /** Texto de la tasa que puso la referencia, para saber si la persona la cambió después. */
  private referenceText: string | null = null;

  /**
   * Escribe la tasa de referencia en el campo cuando aplica. `force` la escribe aunque haya otra tasa (al elegir la
   * opción a propósito); sin él solo reemplaza un campo vacío o la referencia anterior.
   */
  private applyReference(reference: CardReferenceRate | null, force = false): void {
    const controls = this.form.controls;

    if (!reference || reference.annualRate === null) {
      return;
    }

    const text = String(reference.annualRate);

    // Compra nueva sin decisión sobre el interés: se propone la tasa de la tarjeta.
    if (!this.editing() && !this.interestChosen() && controls.rateOption.value === 'zero' && !controls.interestRate.value.trim()) {
      controls.rateOption.setValue('reference');
      force = true;
    }

    if (controls.rateOption.value !== 'reference') {
      return;
    }

    const current = controls.interestRate.value.trim();

    if (force || !current || current === this.referenceText) {
      this.referenceText = text;
      controls.interestRate.setValue(text);
    }
  }

  /** «Registrar sin intereses»: la persona confirma que la compra a cuotas no tiene interés y se guarda. */
  protected confirmNoInterest(): void {
    this.interestChosen.set(true);
    this.askingNoInterest.set(false);
    this.submit();
  }

  /** «Agregar la tasa»: elige «Con interés» y lleva el foco al campo de la tasa. */
  protected addInterestRate(): void {
    this.setInterest(true);
    setTimeout(() => document.getElementById('transaction-interest-rate')?.focus());
  }

  protected choosePreset(preset: PayPreset): void {
    this.payPreset.set(preset);
  }

  /** Mes `{year, month}` como fecha `YYYY-MM-01` para formatearlo con el pipe en UTC. */
  /** Porcentaje consumido proyectado, redondeado a un decimal: «112,5 %». */
  protected impactPercent(percent: number): string {
    return `${formatNumber(percent, this.locale(), '1.0-1')} %`;
  }

  protected monthDate(month: { year: number; month: number }): string {
    return `${month.year}-${String(month.month).padStart(2, '0')}-01`;
  }

  /** Monto en la moneda de la cuenta elegida, ya formateado. */
  /**
   * Fase 07: el rango de valores cuando las cuotas no son iguales (abono constante a capital o una promoción). Nulo si todas
   * valen lo mismo, sin contar la última, que solo absorbe el redondeo: entonces basta «N × cuota».
   */
  protected installmentRange(schedule: readonly { amount: number }[]): { min: number; max: number } | null {
    const amounts = schedule.map((item) => item.amount);
    const head = amounts.slice(0, -1);
    if (head.length === 0 || head.every((amount) => amount === head[0])) {
      return null;
    }
    return { min: Math.min(...amounts), max: Math.max(...amounts) };
  }

  protected money(amount: number, currency = this.currency()): string {
    return formatMoney(amount, currency, this.locale());
  }

  protected dateError(): FieldMessage | null {
    const control = this.form.controls.date;

    if (!this.showsError(control)) {
      return null;
    }

    return control.hasError('future') ? { key: 'transactions.form.dateFuture' } : { key: 'transactions.form.dateRequired' };
  }

  /**
   * Ayuda con el saldo de una cuenta, ya formateado; `null` si no se conoce. En una tarjeta el saldo
   * negativo es deuda, así que se muestra lo que se debe (o el saldo a favor) en positivo.
   */
  private balanceOf(account: TransactionAccountOption | null): { key: string; amount: string } | null {
    if (account?.currentBalance == null) {
      return null;
    }

    const balance = account.currentBalance;
    const money = (value: number) => formatMoney(value, account.currency, this.locale());

    if (!account.isCreditCard) {
      return { key: 'transactions.form.balance', amount: money(balance) };
    }

    return balance > 0
      ? { key: 'transactions.form.cardCredit', amount: money(balance) }
      : { key: 'transactions.form.cardDebt', amount: money(-balance) };
  }

  protected loadAccounts(): void {
    // Al recargar tras un error del backend, el formulario sigue visible con las cuentas anteriores.
    if (this.accountsStatus() !== 'ready') {
      this.accountsStatus.set('loading');
    }

    this.listAccounts.execute().subscribe({
      next: (accounts) => {
        this.accounts.set(accounts);
        this.accountsStatus.set('ready');
      },
      error: () => this.accountsStatus.set('error'),
    });
  }

  protected loadCategories(): void {
    const type = this.type();
    this.categoriesRequest?.unsubscribe();
    this.categoriesStatus.set('loading');
    this.categoriesRequest = this.listCategories.execute(type).subscribe({
      next: (categories) => {
        // El backend ya filtra por tipo; se comprueba aquí también para no ofrecer una categoría
        // que luego rechace con TRANSACTION_CATEGORY_TYPE_MISMATCH. Las desactivadas no se ofrecen,
        // salvo la original del movimiento que se edita: el backend deja conservarla.
        const original = this.editing()?.categoryId ?? null;
        this.categories.set(
          categories.filter(
            (category) => (category.isActive || category.id === original) && categoryAppliesTo(category, type),
          ),
        );
        this.categoriesStatus.set('ready');
      },
      error: () => this.categoriesStatus.set('error'),
    });
  }

  /** «Usar hoy» de la nota de fecha cerrada. */
  protected useToday(date: string): void {
    this.form.controls.date.setValue(date);
    this.form.controls.date.markAsDirty();
  }

  protected retryRate(): void {
    this.rateRetries.next();
  }

  /** Escape cierra el panel, salvo que haya cambios sin guardar. */
  protected closeOnEscape(): void {
    if (!this.form.dirty) {
      this.close();
    }
  }

  protected close(): void {
    void this.router.navigate(this.closeLink(), { queryParams: this.closeQuery() });
  }

  protected submit(): void {
    this.formError.set('');

    if (
      this.hasVisibleErrors() ||
      this.gmfInvalid() ||
      (this.installable() && (this.interestRate() === undefined || this.financingTerms() === undefined))
    ) {
      this.form.markAllAsTouched();
      return;
    }

    if (!this.canSubmit()) {
      return;
    }

    // Una compra a varias cuotas sin tasa no se asume sin interés en silencio: se pide confirmarlo.
    if (this.needsNoInterestConfirmation()) {
      this.askingNoInterest.set(true);
      return;
    }

    this.isSubmitting.set(true);
    const editing = this.editing();
    const draftId = this.draftId();
    // Un borrador se confirma (el backend evita duplicarlo); un movimiento suelto lleva su clave.
    const draft = this.draft();
    const key = this.idempotencyKey();
    const standalone = !editing && draftId === null;

    if (standalone) {
      this.submissions.start(key, draft, this.submissionCurrency(draft));
    }

    const request = editing
      ? this.updateTransaction.execute(editing.id, draft)
      : draftId !== null
        ? this.confirmDraft.execute(draftId, draft)
        : this.createTransaction.execute(draft, key);

    request.pipe(finalize(() => this.isSubmitting.set(false))).subscribe({
      next: (transaction) => {
        if (editing) {
          this.workspace.updated();
        } else {
          this.submissions.finish(key);
          this.idempotencyKey.set(newIdempotencyKey());
          this.draftId.set(null);
          this.workspace.saved(transaction);
        }

        // Si la fecha era anterior a la primera cuenta, se abrieron meses: se ofrece cerrarlos.
        this.earlyNote()?.announce();
        this.close();
      },
      error: (error: unknown) => {
        if (standalone) {
          // Sin respuesta no se sabe si quedó guardado: se conserva para repetirlo con la misma clave, aun si se recarga.
          if (error instanceof TransactionError && error.outcomeUnknown) {
            this.formError.set(this.transloco.translate('transactions.unconfirmed.retryHere'));
            return;
          }

          this.submissions.finish(key);
        }

        this.handleSubmitError(error);
      },
    });
  }

  /** Moneda de la cuenta que mueve el dinero, para nombrar el envío si queda sin respuesta. */
  private submissionCurrency(draft: TransactionDraft): string {
    const accountId = draft.type === 'income' ? draft.toAccountId : draft.fromAccountId;

    return this.findAccount(accountId)?.currency ?? 'COP';
  }

  /**
   * Guarda lo escrito como borrador, sin validar que esté completo: no afecta saldos ni reportes
   * hasta confirmarlo. Si ya era un borrador, se actualiza.
   */
  protected saveAsDraft(): void {
    if (this.isSavingDraft() || this.isSubmitting() || this.editing()) {
      return;
    }

    this.formError.set('');
    this.isSavingDraft.set(true);
    this.saveStoredDraft
      .execute(this.draftInput(), this.draftId())
      .pipe(finalize(() => this.isSavingDraft.set(false)))
      .subscribe({
        next: () => {
          this.workspace.draftSaved();
          this.form.markAsPristine();
          this.close();
        },
        error: (error: unknown) => this.formError.set(this.messageOf(error)),
      });
  }

  /** Lo escrito hasta ahora, sin exigir que esté completo. */
  private draftInput(): StoredDraftInput {
    const value = this.form.getRawValue();
    const amount = parseAmount(value.amount);
    const type = this.type();
    const card = this.isCardExpense() || this.isCardAdvance();
    const installments = card ? value.installments : null;

    return {
      type,
      amount: amount !== null && amount > 0 ? amount : null,
      date: value.date ? toUtcIso(value.date) : null,
      fromAccountId: type === 'income' ? null : type === 'transfer' ? value.fromAccountId : value.accountId,
      toAccountId: type === 'expense' ? null : type === 'transfer' ? value.toAccountId : value.accountId,
      categoryId: value.categoryId,
      description: value.description,
      installments,
      annualInterestRate:
        installments !== null && (installments > 1 || this.isCardAdvance()) ? (this.interestRate() ?? null) : null,
      advanceFee: this.isCardAdvance() ? this.advanceFee() : null,
    };
  }

  /** Valores con los que se abrió el formulario desde el registro rápido o un borrador. */
  private navigationPrefill(): TransactionPrefill | null {
    const state = this.router.currentNavigation()?.extras.state;
    const prefill = state?.[PREFILL_STATE_KEY] as TransactionPrefill | undefined;

    return prefill && isTransactionType(prefill.type) ? prefill : null;
  }

  /** Llena el formulario con lo que la persona ya había escrito; queda como cambio sin guardar. */
  private applyPrefill(prefill: TransactionPrefill): void {
    const controls = this.form.controls;
    const installments = prefill.installments ?? 1;
    const rate = prefill.annualInterestRate;
    // Un avance lleva interés aun a 1 cuota; una compra, solo a 2 cuotas o más.
    const withInterest =
      (installments > 1 || prefill.type === 'transfer') && ((rate !== null && rate > 0) || prefill.askInterestRate === true);

    // Con una tasa o con «Agregar la tasa», la persona ya decidió sobre el interés.
    if (withInterest) {
      this.interestChosen.set(true);
    }

    this.form.patchValue({
      amount: prefill.amount === null ? '' : String(prefill.amount),
      description: prefill.description ?? '',
      date: prefill.day && prefill.day <= todayInputDate() ? prefill.day : todayInputDate(),
      accountId: prefill.type === 'income' ? prefill.toAccountId : prefill.type === 'expense' ? prefill.fromAccountId : null,
      fromAccountId: prefill.type === 'transfer' ? prefill.fromAccountId : null,
      toAccountId: prefill.type === 'transfer' ? prefill.toAccountId : null,
      installments,
      customInstallments: (INSTALLMENT_CHOICES as readonly number[]).includes(installments) ? '' : String(installments),
      rateOption: withInterest ? 'custom' : 'zero',
      interestRate: withInterest && rate !== null ? String(rate) : '',
      amortizationMethod: null,
      promotion: 'none',
      promotionInstallments: '',
      promotionRate: '',
      advanceFee: prefill.advanceFee == null ? '' : String(prefill.advanceFee),
    });
    // `open` deja la categoría vacía y la vuelve a cargar: se fija después.
    controls.categoryId.setValue(prefill.categoryId);
    this.draftId.set(prefill.draftId);

    if (prefill.idempotencyKey) {
      this.idempotencyKey.set(prefill.idempotencyKey);
    }

    this.form.markAsDirty();
  }

  /**
   * Errores de los campos que se ven. Las cuotas a mano y la tasa quedan en el formulario aunque se
   * oculten (al pasar a una cuenta normal o elegir «Sin interés») y no se envían: no deben bloquear.
   */
  private hasVisibleErrors(): boolean {
    const { customInstallments, interestRate, promotionRate, ...rest } = this.form.controls;
    const value = this.form.getRawValue();
    const installable = this.installable();

    return (
      Object.values(rest).some((control) => control.enabled && control.invalid) ||
      (installable && customInstallments.invalid) ||
      (installable && this.interestApplies() && hasRate(value.rateOption) && interestRate.invalid) ||
      (this.promotionApplies() && value.promotion === 'preferentialRate' && promotionRate.invalid)
    );
  }

  /**
   * Carga el movimiento de la ruta `:id/edit` y llena el formulario con sus datos. Si ya no se
   * puede modificar (mes cerrado o cuenta de solo lectura) no se muestra el formulario.
   */
  protected loadForEdit(): void {
    const id = this.editId;

    if (id === null || !Number.isInteger(id)) {
      this.editStatus.set('notFound');
      return;
    }

    this.editStatus.set('loading');
    this.editError.set('');
    this.askingDelete.set(false);
    this.editLoad?.unsubscribe();
    this.editLoad = this.getTransaction.execute(id).subscribe({
      next: (transaction) => {
        this.editing.set(transaction);

        // Una deuda que la tarjeta ya tenía se gestiona desde la financiación de la tarjeta (fase 07).
        if (!transaction.canModify || transaction.isPreexistingDebt) {
          this.editStatus.set('locked');
          return;
        }

        this.open(transaction.type);
        this.fill(transaction);
        this.editStatus.set('ready');
      },
      error: (error: unknown) => {
        if (error instanceof TransactionError && error.code === TransactionErrorCode.NotFound) {
          this.editStatus.set('notFound');
          return;
        }

        this.editError.set(this.messageOf(error));
        this.editStatus.set('error');
      },
    });
  }

  /** Nombre del movimiento que se edita: su descripción o su tipo. */
  protected editLabel(transaction: Transaction): string {
    return transactionName(transaction, (key) => this.transloco.translate(key));
  }

  /** Llena el formulario con un movimiento guardado, sin marcarlo como modificado. */
  private fill(transaction: Transaction): void {
    const controls = this.form.controls;
    const installments = transaction.type === 'expense' || transaction.isCardAdvance ? transaction.installments : 1;
    const rate = transaction.annualInterestRate;
    // Un avance lleva interés aun a 1 cuota; una compra, solo a 2 cuotas o más.
    const withInterest = (installments > 1 || transaction.isCardAdvance) && rate !== null && rate > 0;
    const financing = transaction.financing ?? null;
    const promotion = financing?.promotion ?? null;

    // El backend guarda hasta 3 decimales y el formulario admite 2: si el monto no se toca, se
    // envía el guardado en vez del redondeado.
    const amountText = String(Math.round(transaction.amount * 100) / 100);
    this.filledAmountText = amountText;

    this.form.patchValue({
      amount: amountText,
      description: transaction.description ?? '',
      date: dayOf(transaction.date),
      categoryId: transaction.categoryId,
      accountId: transaction.type === 'income' ? transaction.toAccountId : transaction.fromAccountId,
      fromAccountId: transaction.type === 'transfer' ? transaction.fromAccountId : null,
      toAccountId: transaction.type === 'transfer' ? transaction.toAccountId : null,
      installments,
      customInstallments: (INSTALLMENT_CHOICES as readonly number[]).includes(installments) ? '' : String(installments),
      rateOption: rateOptionOf(financing, withInterest),
      interestRate: withInterest ? String(rate) : '',
      amortizationMethod: financing?.amortizationMethod ?? null,
      promotion: promotion ?? 'none',
      promotionInstallments: financing?.promotionInstallments ? String(financing.promotionInstallments) : '',
      promotionRate: financing?.promotionAnnualRate != null ? String(financing.promotionAnnualRate) : '',
      advanceFee: transaction.advanceFee === null ? '' : String(Math.round(transaction.advanceFee * 100) / 100),
    });
    // `open` deja la categoría vacía y la vuelve a cargar: se fija después y se recuerda.
    controls.categoryId.setValue(transaction.categoryId);
    this.form.markAsPristine();
    this.form.markAsUntouched();
  }

  /** Arma el borrador del tipo elegido con los valores del formulario. */
  private draft(): TransactionDraft {
    const value = this.form.getRawValue();
    const editing = this.editing();
    const gmf = this.type() === 'income' ? null : this.gmfChoice();
    const gmfChargeAction = editing ? this.gmfChargeAction() : null;
    const base = {
      amount: editing && value.amount === this.filledAmountText ? editing.amount : parseAmount(value.amount),
      date: toUtcIso(value.date),
      description: value.description,
      // Fase 09: solo viajan si se eligieron.
      ...(gmf ? { gmf } : {}),
      ...(gmfChargeAction ? { gmfChargeAction } : {}),
    };

    switch (this.type()) {
      case 'income':
        return { ...base, type: 'income', categoryId: value.categoryId, toAccountId: value.accountId! };
      case 'expense': {
        const installments = this.isCardExpense() ? value.installments : 1;

        return {
          ...base,
          type: 'expense',
          categoryId: value.categoryId,
          fromAccountId: value.accountId!,
          installments,
          annualInterestRate: installments > 1 ? (this.interestRate() ?? null) : null,
          financing: installments > 1 ? (this.financingTerms() ?? null) : null,
        };
      }
      case 'transfer': {
        // Solo un avance lleva cuotas, tasa y comisión; al dejar de serlo se envían vacías.
        const advance = this.isCardAdvance();
        const installments = advance ? value.installments : 1;

        return {
          ...base,
          type: 'transfer',
          categoryId: value.categoryId,
          fromAccountId: value.fromAccountId!,
          toAccountId: value.toAccountId!,
          installments,
          annualInterestRate: advance ? (this.interestRate() ?? null) : null,
          advanceFee: advance ? this.advanceFee() : null,
          financing: advance ? (this.financingTerms() ?? null) : null,
        };
      }
    }
  }

  /**
   * Adapta el formulario al tipo indicado. Se conservan monto, descripción y fecha; la cuenta
   * pasa de un tipo a otro y la categoría se reinicia porque cambia la lista.
   */
  private open(type: TransactionType): void {
    const previous = this.type();
    const controls = this.form.controls;
    this.type.set(type);
    this.draftId.set(null);
    this.formError.set('');
    this.amountServerError.set(null);
    this.accountServerError.set(null);
    this.categoryServerError.set(null);
    this.descriptionServerError.set(null);
    this.installmentsServerError.set(null);
    this.advanceFeeServerError.set(null);
    this.closedInstallmentMonth.set(null);
    controls.categoryId.setValue(null);
    this.creatingCategory.set(false);

    if (previous !== 'transfer' && type === 'transfer' && controls.fromAccountId.value === null) {
      controls.fromAccountId.setValue(controls.accountId.value);
    } else if (previous === 'transfer' && type !== 'transfer' && controls.accountId.value === null) {
      controls.accountId.setValue(controls.fromAccountId.value);
    }

    const transfer = type === 'transfer';
    setRequired(controls.accountId, !transfer);
    setRequired(controls.fromAccountId, transfer);
    setRequired(controls.toAccountId, transfer);
    // Al cambiar de tipo la categoría vuelve a estar vacía: no se acusa el error hasta volver a enviar.
    controls.categoryId.markAsUntouched();

    this.loadCategories();
  }

  private fetchPreview(request: InstallmentPreviewRequest): Observable<InstallmentPreviewState> {
    return this.previewInstallments.execute(request).pipe(
      map((preview): InstallmentPreviewState => ({ status: 'ready', preview })),
      catchError((error: unknown) => of<InstallmentPreviewState>({ status: 'error', message: this.messageOf(error) })),
      startWith<InstallmentPreviewState>({ status: 'loading' }),
    );
  }

  /** Lee el pago de tarjeta de la URL y llena destino, monto sugerido y descripción. */
  private openCardPayment(query: { get(name: string): string | null }): void {
    const cardId = Number(query.get('payCard'));

    if (!query.get('payCard') || !Number.isInteger(cardId)) {
      this.cardPayment.set(null);
      return;
    }

    const due = Number(query.get('due'));
    const statement = parseMonth(query.get('statement'));
    const controls = this.form.controls;

    this.cardPayment.set({ cardId, statement, due: query.get('due') && Number.isFinite(due) ? due : null });
    controls.toAccountId.setValue(cardId);

    if (!controls.description.value && statement) {
      const month = formatDate(this.monthDate(statement), 'MMMM y', this.locale(), 'UTC');
      controls.description.setValue(this.transloco.translate('transactions.form.pay.description', { month }));
    }

    this.payPreset.set(statement && query.get('due') ? 'statement' : 'all');
  }

  /**
   * Ajusta la categoría a la ruta de la transferencia. Si la ruta exige una categoría de sistema
   * (pago de tarjeta o avance), se elige esa; si falta o está desactivada, se vacía la elegida
   * para que no se envíe una que el backend rechazaría. Si la ruta ya no exige ninguna y la
   * elegida es una de ellas, también se vacía.
   */
  private syncRouteCategory(required: string | null, categories: readonly TransactionCategoryOption[]): void {
    const control = this.form.controls.categoryId;

    if (required) {
      const category = categories.find((item) => item.code === required);
      const expected = category?.id ?? null;

      if (control.value !== expected) {
        control.setValue(expected);
      }

      return;
    }

    const current = categories.find((category) => category.id === control.value);

    if (current && ROUTE_CATEGORY_CODES.includes(current.code ?? '')) {
      control.setValue(null);
    }
  }

  private fetchRate(date: string): Observable<RateState> {
    return this.getExchangeRate.execute(date).pipe(
      map((rate): RateState => ({ status: 'ready', date, rate })),
      catchError((error: unknown) => of<RateState>({ status: 'error', date, message: this.messageOf(error) })),
      startWith<RateState>({ status: 'loading', date }),
    );
  }

  /** Ubica el error del backend junto a su campo; si no pertenece a ninguno, lo muestra en el formulario. */
  private handleSubmitError(error: unknown): void {
    const code = error instanceof TransactionError ? error.code : null;

    // La clave ya registró un movimiento con otros datos (se cambió el formulario tras un corte):
    // el mensaje lo explica y el próximo envío cuenta como un movimiento nuevo.
    if (code === TransactionErrorCode.IdempotencyConflict) {
      this.idempotencyKey.set(newIdempotencyKey());
    }

    // Fase 09: el movimiento tiene GMF confirmado; se pregunta qué hacer con el cobro y se vuelve a guardar.
    if (code === TransactionErrorCode.GmfChargeActionRequired && this.editing()) {
      this.askingGmfAction.set(true);
      return;
    }

    // Si se rechazó el guardado con una acción ya elegida (p. ej. el cobro tiene reintegros), se olvida: el próximo
    // guardado vuelve a preguntar y el usuario puede elegir otra opción en vez de repetir la misma falla.
    if (this.gmfChargeAction() !== null) {
      this.gmfChargeAction.set(null);
    }

    if (code === TransactionErrorCode.PeriodClosed) {
      const closed = error instanceof TransactionError ? error.closedMonth : null;
      const dateMonth = this.form.controls.date.value.slice(0, 7);

      if (closed && `${closed.year}-${String(closed.month).padStart(2, '0')}` !== dateMonth) {
        // La fecha está abierta, pero una cuota cae en un mes cerrado.
        this.closedInstallmentMonth.set(closed);
      } else {
        // Otro dispositivo pudo cerrar el mes: la nota de la fecha lo explica y ofrece reabrirlo.
        this.lockedNote()?.markLocked(this.form.controls.date.value);
      }
    } else if (code && INSTALLMENT_ERROR_CODES.includes(code)) {
      this.installmentsServerError.set(code);
    } else if (code && ADVANCE_FEE_ERROR_CODES.includes(code) && this.isCardAdvance()) {
      this.advanceFeeServerError.set(code);
    } else if (code && AMOUNT_ERROR_CODES.includes(code)) {
      this.amountServerError.set(code);

      // El saldo que se mostraba pudo quedar viejo (otro dispositivo gastó): se recargan las cuentas
      // para que, al cambiar el monto, la validación local use lo disponible real.
      if (code === TransactionErrorCode.InsufficientFunds) {
        this.loadAccounts();
      }
    } else if (code && ACCOUNT_ERROR_CODES.includes(code)) {
      this.accountServerError.set(code);
      // La cuenta pudo cambiar (desactivada o borrada): se recargan las opciones.
      this.loadAccounts();
    } else if (code && CATEGORY_ERROR_CODES.includes(code)) {
      this.categoryServerError.set(code);
      this.loadCategories();
    } else if (code && DESCRIPTION_ERROR_CODES.includes(code)) {
      this.descriptionServerError.set(code);
    } else if (code && RATE_ERROR_CODES.includes(code)) {
      const date = this.rateDate();
      if (date !== null) {
        this.rateResult.set({ status: 'error', date, message: this.messageOf(error) });
      } else {
        this.formError.set(this.messageOf(error));
      }
    } else {
      this.formError.set(this.messageOf(error));
    }
  }

  /** Cuentas utilizables más la original del rol, si se edita y ya está desactivada; en orden por nombre. */
  private choicesWith(originalId: number | null): TransactionAccountOption[] {
    return this.accounts().filter(
      (account) => isUsableAccount(account) || (account.id === originalId && isTransactionCurrency(account.currency)),
    );
  }

  /** Opción del selector de cuentas: el nombre con su moneda, para distinguir COP de USD. */
  private toAccountOption(account: TransactionAccountOption): SelectOption<number> {
    const label = `${account.name} · ${account.currency}`;

    return { value: account.id, label: account.isActive ? label : this.inactiveLabel(label) };
  }

  /** Nombre de una cuenta o categoría desactivada que se conserva al editar. */
  private inactiveLabel(name: string): string {
    return this.translations() === null
      ? name
      : this.transloco.translate('transactions.form.edit.inactiveOption', { name });
  }

  private findAccount(id: number | null): TransactionAccountOption | null {
    return id === null ? null : (this.accounts().find((account) => account.id === id) ?? null);
  }

  private codeMessage(code: TransactionErrorCode): FieldMessage {
    return {
      key: `transactions.errors.${code}`,
      params: { descriptionMax: TRANSACTION_DESCRIPTION_MAX_LENGTH, categoryNameMax: TRANSACTION_CATEGORY_NAME_MAX_LENGTH },
    };
  }

  private showsError(control: { touched: boolean; valid: boolean }): boolean {
    return control.touched && !control.valid;
  }

  private messageOf(error: unknown): string {
    return error instanceof TransactionError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}

/** Activa o quita el requisito de un control sin tocar su valor. */
function setRequired(control: AbstractControl, required: boolean): void {
  const validator: ValidatorFn = Validators.required;

  if (required) {
    control.addValidators(validator);
  } else {
    control.removeValidators(validator);
  }

  control.updateValueAndValidity({ emitEvent: false });
}

/** «Otra» cantidad de cuotas: vacía, o un entero entre el mínimo y el máximo del backend. */
function customInstallmentsValidator(control: AbstractControl<string>): ValidationErrors | null {
  const text = control.value.trim();
  const value = Number(text);

  return !text || (Number.isInteger(value) && value >= INSTALLMENTS_MIN && value <= INSTALLMENTS_MAX)
    ? null
    : { installmentsOutOfRange: true };
}

/** Comisión opcional: vacía, o un monto con las mismas reglas que el del movimiento. */
function optionalAmountValidator(control: AbstractControl<string>): ValidationErrors | null {
  return control.value.trim() ? amountValidator(control) : null;
}

/** Tasa EA: vacía (la exige la vista solo con interés), o un número entre 0 y 200 con hasta 2 decimales. */
function interestRateValidator(control: AbstractControl<string>): ValidationErrors | null {
  const text = control.value.trim();

  if (!text) {
    return null;
  }

  const value = parseAmount(text);

  return /^\d+(?:[.,]\d{1,2})?$/.test(text) && value >= INTEREST_RATE_MIN && value <= INTEREST_RATE_MAX
    ? null
    : { rateInvalid: true };
}

/** Rechaza fechas posteriores a hoy: el backend no tiene TRM para ellas. */
function notInFuture(control: AbstractControl<string>): ValidationErrors | null {
  return control.value && control.value > todayInputDate() ? { future: true } : null;
}

/**
 * Hoy en hora de Colombia, con el formato `YYYY-MM-DD` del `<input type="date">`. El backend decide
 * la TRM y qué es una fecha futura en esa zona, así que el límite del formulario usa la misma.
 */
function todayInputDate(): string {
  // `en-CA` formatea las fechas como `YYYY-MM-DD`.
  return new Intl.DateTimeFormat('en-CA', { timeZone: TRANSACTION_TIME_ZONE }).format(new Date());
}

/**
 * Convierte la fecha elegida (`YYYY-MM-DD`) en ISO 8601 UTC con `Z`. Se toma el mediodía de Colombia (UTC−5), la zona
 * con la que el backend decide el día, sin depender de la del navegador.
 */
function toUtcIso(date: string): string {
  return `${date}T17:00:00.000Z`;
}

/**
 * Opción de tasa de una compra guardada: con las condiciones de la fase 07 se respeta lo que se sabía (también la
 * tasa desconocida); sin ellas (compra anterior), una tasa > 0 es «otra tasa» y lo demás «sin interés».
 */
function rateOptionOf(financing: TransactionFinancing | null, withRate: boolean): RateOption {
  switch (financing?.rateKind) {
    case 'unknown':
      return 'unknown';
    case 'zero':
      return 'zero';
    case 'known':
    case 'estimated':
      return withRate ? (financing.rateSource === 'cardReference' ? 'reference' : 'custom') : 'zero';
    default:
      return withRate ? 'custom' : 'zero';
  }
}
