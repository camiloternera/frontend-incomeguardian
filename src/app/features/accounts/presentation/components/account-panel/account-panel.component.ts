import { DatePipe, DecimalPipe, getCurrencySymbol } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucideBan, LucidePlus, LucideShield, LucideX } from '@lucide/angular';
import { Observable, Subscription, finalize, forkJoin } from 'rxjs';
import { CatalogCurrency, CurrencyCatalog } from '@core/currencies/currency-catalog';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { dayPattern } from '@shared/dates/date-patterns';
import { notBlank } from '@shared/forms/not-blank.validator';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import { SelectComponent, SelectOption } from '@shared/ui/select/select.component';
import {
  CreateAccountUseCase,
  GetAccountUseCase,
  ListAccountKindsUseCase,
  UpdateAccountUseCase,
} from '../../../application/account-use-cases';
import {
  ACCOUNT_BALANCE_MAX_DECIMALS,
  ACCOUNT_BALANCE_MAX_INTEGER_DIGITS,
  ACCOUNT_NAME_MAX_LENGTH,
  Account,
  AccountKind,
  AccountKindOption,
  CARD_DAY_MAX,
  CARD_DAY_MIN,
  Currency,
  isCurrency,
} from '../../../domain/account';
import {
  AccountError,
  AccountErrorCode,
  CREDIT_LIMIT_ERROR_CODES,
  CURRENCY_ERROR_CODES,
  KIND_ERROR_CODES,
  NAME_ERROR_CODES,
  INSTITUTION_ERROR_CODES,
  OPENING_DATE_ERROR_CODES,
  PAYMENT_DAY_ERROR_CODES,
  PRODUCT_ERROR_CODES,
  STATEMENT_DAY_ERROR_CODES,
} from '../../../domain/account-error';
import {
  cardDayOf,
  nextStatementDate,
  paymentDueDate,
  statementMonthFor,
} from '../../../domain/credit-card-calendar';
import { cardFieldsValidator } from '../../validators/card-fields';
import { AccountWorkspace } from '../../account-workspace';
import { moneyDigits as balanceDigits } from '@shared/money/money-format';
import { balanceValidator, parseBalance } from '../../validators/balance.validator';
import {
  openingInstant,
  openingNotInFuture,
  toOffsetIso,
  toOpeningParts,
} from '../../validators/opening-date';
import { MoneyPipe } from '@shared/money/money.pipe';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { InfoTooltipComponent } from '@shared/ui/info-tooltip/info-tooltip.component';
import {
  CreateFinancialInstitutionUseCase,
  GetLowAmountParametersUseCase,
  ListFinancialInstitutionsUseCase,
  ListFinancialProductsUseCase,
} from '../../../application/financial-product-use-cases';
import {
  CREDIT_CARD_PRODUCT,
  FINANCIAL_PRODUCTS,
  FinancialInstitution,
  FinancialParameter,
  FinancialProduct,
  FinancialProductOption,
  INSTITUTION_KINDS,
  INSTITUTION_NAME_MAX_LENGTH,
  InstitutionKind,
  LOW_AMOUNT_CURRENCY,
  LOW_AMOUNT_PRODUCT,
  PARAMETER_CODES,
  productsForKind,
} from '../../../domain/financial-product';
import { todayInColombia } from '../../../domain/card-financing';
import { TaxTreatmentEditorComponent } from '../tax-treatment-editor/tax-treatment-editor.component';
import { ReconciliationPanelComponent } from '../reconciliation-panel/reconciliation-panel.component';

/** Estado del panel: listo para editar, cargando, sin cuenta o con una cuenta desactivada. */
type PanelStatus = 'ready' | 'loading' | 'notFound' | 'readOnly';

/** Mensaje a mostrar bajo un campo: clave de traducción y sus parámetros. */
interface FieldMessage {
  key: string;
  params?: Record<string, unknown>;
}

/** Parámetros de un depósito de bajo monto para la sección informativa: cargando, listos o no disponibles. */
type LimitParameters =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'ready'; balance: FinancialParameter; debits: FinancialParameter; uvt: FinancialParameter | null };

/** Si el backend no responde, el catálogo de productos que conoce la app: `creditCard` solo en tarjetas. */
const FALLBACK_PRODUCTS: FinancialProductOption[] = FINANCIAL_PRODUCTS.map((code) => ({
  code,
  forCreditCards: code === CREDIT_CARD_PRODUCT,
  hasLowAmountLimits: code === LOW_AMOUNT_PRODUCT,
}));

/** Ruta del listado, a la que vuelve el panel al cerrarse. */
const LIST_URL = '/accounts';

/**
 * Panel para crear, editar o consultar una cuenta junto a la lista (en mobile ocupa la pantalla).
 * Vive en una ruta hija del listado y le comunica los cambios mediante `AccountWorkspace`.
 */
@Component({
  selector: 'app-account-panel',
  imports: [
    MoneyInputDirective,
    MoneyPipe,
    DatePipe,
    DecimalPipe,
    DatePickerComponent,
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    SelectComponent,
    InfoTooltipComponent,
    TaxTreatmentEditorComponent,
    ReconciliationPanelComponent,
    LucideBan,
    LucidePlus,
    LucideShield,
    LucideX,
  ],
  templateUrl: './account-panel.component.html',
})
export class AccountPanelComponent {
  private readonly getAccount = inject(GetAccountUseCase);
  private readonly createAccount = inject(CreateAccountUseCase);
  private readonly updateAccount = inject(UpdateAccountUseCase);
  private readonly workspace = inject(AccountWorkspace);
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly currencyCatalog = inject(CurrencyCatalog);
  private readonly listKinds = inject(ListAccountKindsUseCase);
  private readonly listInstitutions = inject(ListFinancialInstitutionsUseCase);
  private readonly createInstitution = inject(CreateFinancialInstitutionUseCase);
  private readonly listProducts = inject(ListFinancialProductsUseCase);
  private readonly getLimitParameters = inject(GetLowAmountParametersUseCase);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  protected readonly listUrl = LIST_URL;
  protected readonly locale = inject(LanguageService).language;
  /** Patrón de fecha del idioma activo, con el mes en letras. */
  protected readonly day = computed(() => dayPattern(this.locale()));
  /** Monedas activas del catálogo que la app sabe mostrar; vacío mientras llega. */
  private readonly catalog = signal<CatalogCurrency[]>([]);
  /** Códigos que ofrece el selector, en el orden del catálogo. */
  protected readonly currencies = computed(() =>
    this.catalog()
      .map((currency) => currency.code)
      .filter(isCurrency),
  );
  /** Tipos activos del catálogo; vacío mientras llega. */
  private readonly kindCatalog = signal<AccountKindOption[]>([]);
  /** Códigos que ofrece el selector de tipo, en el orden del catálogo. */
  protected readonly kinds = computed(() => this.kindCatalog().map((kind) => kind.code));
  protected readonly nameMax = ACCOUNT_NAME_MAX_LENGTH;
  protected readonly balanceDigits = balanceDigits;
  protected readonly balanceParams = {
    decimals: ACCOUNT_BALANCE_MAX_DECIMALS,
    digits: ACCOUNT_BALANCE_MAX_INTEGER_DIGITS,
  };
  protected readonly notFoundCode = AccountErrorCode.NotFound;

  /** Cuenta en edición; `null` cuando se crea una nueva. Cambia si se pasa de una fila a otra. */
  protected readonly accountId = signal<number | null>(null);
  protected readonly isEdit = computed(() => this.accountId() !== null);
  /** La cuenta tal como llegó del backend, para desactivarla y para el resumen de solo lectura. */
  protected readonly account = signal<Account | null>(null);

  /** Con movimientos la cuenta ya no admite cambiar el nombre, la moneda ni el tipo. */
  protected readonly identityLocked = computed(() => this.account()?.hasTransactions === true);

  protected readonly status = signal<PanelStatus>('ready');
  protected readonly loadError = signal('');
  protected readonly isSubmitting = signal(false);
  protected readonly formError = signal('');

  /** Si el pie del panel pide confirmar la desactivación. */
  protected readonly confirmingDeactivate = signal(false);
  protected readonly isDeactivating = signal(false);

  /** Errores que devolvió el backend para cada campo; se limpian al cambiar el campo. */
  protected readonly nameServerError = signal<AccountErrorCode | null>(null);
  protected readonly currencyServerError = signal<AccountErrorCode | null>(null);
  protected readonly openingServerError = signal<AccountErrorCode | null>(null);
  protected readonly kindServerError = signal<AccountErrorCode | null>(null);
  protected readonly balanceServerError = signal<AccountErrorCode | null>(null);
  protected readonly creditLimitServerError = signal<AccountErrorCode | null>(null);
  protected readonly statementDayServerError = signal<AccountErrorCode | null>(null);
  protected readonly paymentDayServerError = signal<AccountErrorCode | null>(null);
  protected readonly institutionServerError = signal<AccountErrorCode | null>(null);
  protected readonly productServerError = signal<AccountErrorCode | null>(null);

  /** Fase 08: entidades visibles (globales y propias) y catálogo de productos; vacíos mientras llegan. */
  private readonly institutions = signal<FinancialInstitution[]>([]);
  private readonly productCatalog = signal<FinancialProductOption[]>([]);
  /** Parámetros vigentes hoy para la sección de límites; null hasta que se elige depósito de bajo monto. */
  protected readonly limitParameters = signal<LimitParameters | null>(null);
  protected readonly institutionKinds = INSTITUTION_KINDS;
  protected readonly institutionNameMax = INSTITUTION_NAME_MAX_LENGTH;
  protected readonly lowAmountProduct = LOW_AMOUNT_PRODUCT;
  /** Formulario en línea para registrar una entidad que no está en la lista. */
  protected readonly addingInstitution = signal(false);
  protected readonly savingInstitution = signal(false);
  protected readonly institutionFormError = signal('');
  protected readonly institutionForm = this.formBuilder.group({
    name: ['', [notBlank, Validators.maxLength(INSTITUTION_NAME_MAX_LENGTH)]],
    kind: this.formBuilder.control<InstitutionKind>('bank'),
  });

  /** Carga en curso; se cancela al pasar a otra cuenta para que una respuesta vieja no pise la actual. */
  private loading: Subscription | null = null;

  /** Hoy en el navegador: tope del selector de fecha de apertura. Se renueva al abrir el panel. */
  protected readonly today = signal(toOpeningParts(new Date()).day);

  protected readonly accountForm = this.formBuilder.group(
    {
      name: ['', [notBlank, Validators.maxLength(ACCOUNT_NAME_MAX_LENGTH)]],
      kind: this.formBuilder.control<AccountKind>('standard'),
      currency: this.formBuilder.control<Currency>('COP', Validators.required),
      /** En una tarjeta es la deuda, escrita en positivo; se envía en negativo. */
      initialBalance: ['', balanceValidator],
      /** Cupo opcional de la tarjeta; vacío si no se registra. */
      creditLimit: ['', (control: AbstractControl<string>) => (control.value.trim() ? balanceValidator(control) : null)],
      statementDay: this.formBuilder.control<number | null>(null),
      paymentDay: this.formBuilder.control<number | null>(null),
      openingDay: ['', Validators.required],
      openingTime: ['', Validators.required],
      /** Si la cuenta va al colchón; se ignora (y se envía `false`) en una tarjeta. */
      isCushion: this.formBuilder.control(false),
      /** Fase 08: la entidad (null: sin entidad, como el efectivo). */
      financialInstitutionId: this.formBuilder.control<number | null>(null),
      /** Fase 08: el producto de una cuenta normal; en una tarjeta siempre es `creditCard` y no se elige. */
      financialProduct: this.formBuilder.control<FinancialProduct | null>(null),
      /** Fase 08, al editar: desde cuándo aplica un producto distinto; vacío corrige la clasificación. */
      productEffectiveFrom: [''],
    },
    { validators: [openingNotInFuture, cardFieldsValidator] },
  );

  private readonly formValue = toSignal(this.accountForm.valueChanges, {
    initialValue: this.accountForm.getRawValue(),
  });

  protected readonly nameLength = computed(() => this.formValue().name?.length ?? 0);
  protected readonly currency = computed(() => this.formValue().currency ?? 'COP');

  /** El tipo, leído del control: `formValue` lo omite cuando el control está deshabilitado. */
  private readonly kind = toSignal(this.accountForm.controls.kind.valueChanges, {
    initialValue: this.accountForm.controls.kind.value,
  });
  protected readonly isCard = computed(() => this.kind() === 'credit_card');

  /** La marca de colchón, leída del control para pintar el switch. */
  protected readonly isCushion = toSignal(this.accountForm.controls.isCushion.valueChanges, {
    initialValue: this.accountForm.controls.isCushion.value,
  });

  protected toggleCushion(): void {
    const control = this.accountForm.controls.isCushion;
    control.setValue(!control.value);
    control.markAsDirty();
  }

  /** Entidades que ofrece el selector: las activas y, al editar, la que ya tiene la cuenta aunque esté inactiva. */
  protected readonly institutionOptions = computed<SelectOption<number | null>[]>(() => {
    this.locale();
    const currentId = this.account()?.financialInstitutionId ?? null;
    const visible = this.institutions().filter((item) => item.isActive || item.id === currentId);

    return [
      { value: null, label: this.transloco.translate('accounts.form.institution.none') },
      ...visible.map((item) => ({
        value: item.id,
        label: item.isGlobal ? item.name : this.transloco.translate('accounts.form.institution.ownOption', { name: item.name }),
      })),
    ];
  });

  /** El producto elegido en el selector (solo cuentas normales). */
  protected readonly selectedProduct = computed(() => (this.isCard() ? CREDIT_CARD_PRODUCT : (this.formValue().financialProduct ?? null)));

  /** Productos del tipo elegido; sin clasificar solo se ofrece si la cuenta aún no tiene producto. */
  protected readonly productOptions = computed<SelectOption<FinancialProduct | null>[]>(() => {
    this.locale();
    const catalog = this.productCatalog().length ? this.productCatalog() : FALLBACK_PRODUCTS;
    const options = productsForKind(catalog, false).map((item) => ({
      value: item.code as FinancialProduct | null,
      label: this.transloco.translate(`accounts.products.${item.code}`),
    }));
    const current = this.account()?.financialProduct ?? null;

    return current === null || current === CREDIT_CARD_PRODUCT
      ? [{ value: null, label: this.transloco.translate('accounts.products.unclassified') }, ...options]
      : options;
  });

  /** Al editar una cuenta ya clasificada, un producto distinto puede aplicar desde una fecha (cambio) o corregirla. */
  protected readonly productChanging = computed(() => {
    const current = this.account()?.financialProduct ?? null;
    const selected = this.selectedProduct();

    return this.isEdit() && !this.isCard() && current !== null && current !== CREDIT_CARD_PRODUCT && selected !== null && selected !== current;
  });

  /** Un depósito de bajo monto en otra moneda: el backend lo rechaza, así que se avisa antes de enviar. */
  protected readonly lowAmountCurrencyMismatch = computed(
    () => this.selectedProduct() === LOW_AMOUNT_PRODUCT && this.currency() !== LOW_AMOUNT_CURRENCY,
  );

  /** Días del 1 al 31 para el corte y el pago; la etiqueta del campo ya dice de qué día se trata. */
  protected readonly dayOptions: SelectOption<number>[] = Array.from(
    { length: CARD_DAY_MAX - CARD_DAY_MIN + 1 },
    (_, index) => ({ value: CARD_DAY_MIN + index, label: String(CARD_DAY_MIN + index) }),
  );

  /**
   * Próximo corte y fecha límite de ESE corte, según los días elegidos (no la del último corte sin
   * pagar). `paysNextMonth` indica que el pago cae en el mes siguiente al corte.
   */
  protected readonly cardPreview = computed(() => {
    const { statementDay, paymentDay } = this.formValue();

    if (!this.isCard() || !statementDay || !paymentDay) {
      return null;
    }

    const today = cardDayOf(new Date());

    return {
      statementDate: nextStatementDate(today, statementDay),
      paymentDueDate: paymentDueDate(statementMonthFor(today, statementDay), statementDay, paymentDay),
      paysNextMonth: paymentDay <= statementDay,
    };
  });

  /** Símbolo de la moneda elegida para el prefijo del saldo; el código se añade solo si el símbolo no lo dice. */
  protected readonly currencySymbol = computed(() =>
    getCurrencySymbol(this.currency(), 'wide', this.locale()),
  );

  constructor() {
    const controls = this.accountForm.controls;
    controls.name.valueChanges.subscribe(() => this.nameServerError.set(null));
    controls.currency.valueChanges.subscribe(() => this.currencyServerError.set(null));
    controls.openingDay.valueChanges.subscribe(() => this.openingServerError.set(null));
    controls.openingTime.valueChanges.subscribe(() => this.openingServerError.set(null));
    controls.kind.valueChanges.subscribe(() => this.kindServerError.set(null));
    controls.initialBalance.valueChanges.subscribe(() => this.balanceServerError.set(null));
    controls.creditLimit.valueChanges.subscribe(() => this.creditLimitServerError.set(null));
    controls.statementDay.valueChanges.subscribe(() => this.statementDayServerError.set(null));
    controls.paymentDay.valueChanges.subscribe(() => this.paymentDayServerError.set(null));
    controls.financialInstitutionId.valueChanges.subscribe(() => this.institutionServerError.set(null));
    controls.productEffectiveFrom.valueChanges.subscribe(() => this.productServerError.set(null));
    controls.currency.valueChanges.subscribe(() => this.productServerError.set(null));
    controls.financialProduct.valueChanges.subscribe((product) => {
      this.productServerError.set(null);

      if (product === LOW_AMOUNT_PRODUCT) {
        this.loadLimitParameters();
      }
    });

    // Si fallan, el selector de entidades queda solo con «Sin entidad» y el de productos usa el catálogo conocido.
    this.listInstitutions
      .execute()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (items) => this.institutions.set(items), error: () => undefined });
    this.listProducts
      .execute()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (items) => this.productCatalog.set(items), error: () => undefined });

    // Si falla, el selector queda vacío y el envío vuelve a pedir el catálogo.
    this.listKinds
      .execute()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (kinds) => this.kindCatalog.set(kinds), error: () => undefined });
    this.currencyCatalog
      .list()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (currencies) => this.catalog.set(currencies), error: () => undefined });

    // Al pasar de editar una fila a otra, Angular reutiliza el panel: se reinicia con cada id.
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe((params) => this.open(parseId(params.get('id'))));

    inject(DestroyRef).onDestroy(() => this.workspace.selectedId.set(null));

    // Lleva el foco al título para que el lector de pantalla anuncie el panel recién abierto.
    afterNextRender(() => this.heading()?.nativeElement.focus());
  }

  protected nameError(): FieldMessage | null {
    const control = this.accountForm.controls.name;
    const local = this.showsError(control)
      ? control.hasError('maxlength')
        ? AccountErrorCode.NameMaxLength
        : AccountErrorCode.NameRequired
      : null;
    const code = this.nameServerError() ?? local;

    return code ? this.codeMessage(code) : null;
  }

  protected currencyError(): FieldMessage | null {
    const code =
      this.currencyServerError() ??
      (this.showsError(this.accountForm.controls.currency)
        ? AccountErrorCode.CurrencyRequired
        : null);

    return code ? this.codeMessage(code) : null;
  }

  /** Error de la fecha de apertura: falta el día o la hora, es futura o lo rechazó el backend. */
  protected openingError(): FieldMessage | null {
    const { openingDay, openingTime } = this.accountForm.controls;
    const touched = openingDay.touched || openingTime.touched;
    let local: AccountErrorCode | null = null;

    if (touched && (openingDay.invalid || openingTime.invalid)) {
      local = AccountErrorCode.OpeningDateRequired;
    } else if (touched && this.accountForm.hasError('openingFuture')) {
      local = AccountErrorCode.OpeningDateFuture;
    }

    const code = this.openingServerError() ?? local;

    return code ? this.codeMessage(code) : null;
  }

  protected balanceError(): FieldMessage | null {
    const control = this.accountForm.controls.initialBalance;
    const serverCode = this.balanceServerError();

    if (serverCode) {
      return this.codeMessage(serverCode);
    }

    if (control.touched && control.valid && this.isCard() && this.accountForm.hasError('debtNegative')) {
      return { key: 'accounts.form.card.debtNegative' };
    }

    if (!this.showsError(control)) {
      return null;
    }

    if (control.hasError('balanceTooLarge')) {
      return { key: 'accounts.form.balanceTooLarge', params: this.balanceParams };
    }

    return { key: 'accounts.form.balanceInvalid', params: this.balanceParams };
  }

  protected kindError(): FieldMessage | null {
    const code = this.kindServerError();

    return code ? this.codeMessage(code) : null;
  }

  protected creditLimitError(): FieldMessage | null {
    const code = this.creditLimitServerError();
    const control = this.accountForm.controls.creditLimit;

    if (code) {
      return this.codeMessage(code);
    }

    if (!control.touched) {
      return null;
    }

    if (!control.valid) {
      return control.hasError('balanceTooLarge')
        ? { key: 'accounts.form.balanceTooLarge', params: this.balanceParams }
        : { key: 'accounts.form.balanceInvalid', params: this.balanceParams };
    }

    return this.accountForm.hasError('creditLimitInvalid')
      ? this.codeMessage(AccountErrorCode.CreditLimitInvalid)
      : null;
  }

  protected statementDayError(): FieldMessage | null {
    const local =
      this.accountForm.controls.statementDay.touched && this.accountForm.hasError('statementDayRequired')
        ? AccountErrorCode.StatementDayRequired
        : null;
    const code = this.statementDayServerError() ?? local;

    return code ? this.codeMessage(code) : null;
  }

  protected paymentDayError(): FieldMessage | null {
    const local =
      this.accountForm.controls.paymentDay.touched && this.accountForm.hasError('paymentDayRequired')
        ? AccountErrorCode.PaymentDayRequired
        : null;
    const code = this.paymentDayServerError() ?? local;

    return code ? this.codeMessage(code) : null;
  }

  protected institutionError(): FieldMessage | null {
    const code = this.institutionServerError();

    return code ? this.codeMessage(code) : null;
  }

  /** Error del producto: un depósito de bajo monto fuera de COP o lo que rechazó el backend. */
  protected productError(): FieldMessage | null {
    const code =
      this.productServerError() ?? (this.lowAmountCurrencyMismatch() ? AccountErrorCode.ProductCurrencyInvalid : null);

    return code ? this.codeMessage(code) : null;
  }

  protected institutionNameError(): FieldMessage | null {
    const control = this.institutionForm.controls.name;

    if (!this.showsError(control)) {
      return null;
    }

    return this.codeMessage(
      control.hasError('maxlength') ? AccountErrorCode.InstitutionNameMaxLength : AccountErrorCode.InstitutionNameRequired,
    );
  }

  protected openInstitutionForm(): void {
    this.institutionForm.reset({ name: '', kind: 'bank' });
    this.institutionFormError.set('');
    this.addingInstitution.set(true);
    setTimeout(() => document.getElementById('institution-name')?.focus());
  }

  protected cancelInstitutionForm(): void {
    this.addingInstitution.set(false);
    this.institutionFormError.set('');
  }

  /** Registra la entidad propia y la deja elegida; un nombre repetido pide elegirla de la lista. */
  protected saveInstitution(): void {
    this.institutionFormError.set('');

    if (this.institutionForm.invalid) {
      this.institutionForm.markAllAsTouched();
      return;
    }

    if (this.savingInstitution()) {
      return;
    }

    this.savingInstitution.set(true);
    this.createInstitution
      .execute(this.institutionForm.getRawValue())
      .pipe(finalize(() => this.savingInstitution.set(false)))
      .subscribe({
        next: (created) => {
          this.institutions.update((items) =>
            [...items.filter((item) => item.id !== created.id), created].sort((a, b) =>
              a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
            ),
          );
          this.accountForm.controls.financialInstitutionId.setValue(created.id);
          this.accountForm.markAsDirty();
          this.addingInstitution.set(false);
        },
        error: (error: unknown) => this.institutionFormError.set(this.messageOf(error)),
      });
  }

  protected retry(): void {
    const id = this.accountId();

    if (id !== null) {
      this.load(id);
    }
  }

  /** Escape cierra el panel, salvo que haya cambios sin guardar. */
  protected closeOnEscape(): void {
    if (!this.accountForm.dirty) {
      this.close();
    }
  }

  protected close(): void {
    void this.router.navigateByUrl(LIST_URL);
  }

  protected submit(): void {
    this.formError.set('');

    if (this.accountForm.invalid || this.lowAmountCurrencyMismatch()) {
      this.accountForm.markAllAsTouched();
      return;
    }

    const id = this.accountId();
    const value = this.accountForm.getRawValue();
    const currencyId = this.currencyIdOf(value.currency);
    const accountKindId = this.kindIdOf(value.kind);

    if (currencyId === null || accountKindId === null) {
      // Sin catálogos no se sabe qué ids enviar: se vuelven a pedir y se avisa.
      this.currencyCatalog.list().subscribe({ next: (currencies) => this.catalog.set(currencies), error: () => undefined });
      this.listKinds.execute().subscribe({ next: (kinds) => this.kindCatalog.set(kinds), error: () => undefined });
      this.formError.set(this.transloco.translate(GENERIC_ERROR_KEY));
      return;
    }

    const isCard = value.kind === 'credit_card';
    const balance = parseBalance(value.initialBalance);
    const limit = value.creditLimit.trim();
    const draft = {
      name: value.name,
      kind: value.kind,
      accountKindId,
      currencyId,
      // La deuda se escribe en positivo y el backend la guarda en negativo; `|| 0` evita enviar -0.
      initialBalance: isCard ? -balance || 0 : balance,
      // El formulario es válido, así que el día y la hora forman un instante.
      openingDate: toOffsetIso(openingInstant(value.openingDay, value.openingTime)!),
      creditLimit: isCard && limit ? parseBalance(limit) : null,
      statementDay: isCard ? value.statementDay : null,
      paymentDay: isCard ? value.paymentDay : null,
      isCushion: !isCard && value.isCushion,
      financialInstitutionId: value.financialInstitutionId,
      ...this.productFields(isCard, value.financialProduct, value.productEffectiveFrom),
    };
    const request: Observable<Account> =
      id === null ? this.createAccount.execute(draft) : this.updateAccount.execute(id, draft);

    this.isSubmitting.set(true);
    request.pipe(finalize(() => this.isSubmitting.set(false))).subscribe({
      next: (account) => {
        this.workspace.saved(account, id === null ? 'created' : 'updated');
        this.close();
      },
      error: (error: unknown) => this.handleSubmitError(error),
    });
  }

  /**
   * Producto a enviar: en una tarjeta, `creditCard` salvo que ya lo tenga; en una cuenta normal, el elegido si cambia.
   * El mismo producto (o ninguno) se omite y el backend conserva la clasificación. La fecha solo acompaña un cambio.
   */
  private productFields(
    isCard: boolean,
    selected: FinancialProduct | null,
    effectiveFrom: string,
  ): { financialProduct: FinancialProduct | null; productEffectiveFrom: string | null } {
    const current = this.account()?.financialProduct ?? null;
    const product = isCard ? CREDIT_CARD_PRODUCT : selected;

    if (product === null || product === current) {
      return { financialProduct: null, productEffectiveFrom: null };
    }

    return {
      financialProduct: product,
      productEffectiveFrom: !isCard && this.productChanging() && effectiveFrom ? effectiveFrom : null,
    };
  }

  /** Pide una vez los parámetros vigentes hoy para la sección de límites; si faltan, quedan como no disponibles. */
  private loadLimitParameters(): void {
    const current = this.limitParameters();

    if (current !== null && current.status !== 'unavailable') {
      return;
    }

    this.limitParameters.set({ status: 'loading' });
    this.getLimitParameters.execute(todayInColombia()).subscribe({
      next: (parameters) => {
        const find = (code: string) => parameters.find((item) => item.code === code) ?? null;
        const balance = find(PARAMETER_CODES.balanceLimit);
        const debits = find(PARAMETER_CODES.monthlyDebitLimit);

        this.limitParameters.set(
          balance && debits ? { status: 'ready', balance, debits, uvt: find(PARAMETER_CODES.uvt) } : { status: 'unavailable' },
        );
      },
      error: () => this.limitParameters.set({ status: 'unavailable' }),
    });
  }

  protected askDeactivate(): void {
    this.formError.set('');
    this.confirmingDeactivate.set(true);
  }

  protected cancelDeactivate(): void {
    this.confirmingDeactivate.set(false);
  }

  protected confirmDeactivate(): void {
    const account = this.account();

    if (!account) {
      return;
    }

    this.isDeactivating.set(true);
    this.workspace
      .deactivate(account)
      .pipe(finalize(() => this.isDeactivating.set(false)))
      .subscribe({
        next: () => this.close(),
        error: (error: unknown) => {
          this.confirmingDeactivate.set(false);

          if (error instanceof AccountError && error.code === AccountErrorCode.NotFound) {
            this.status.set('notFound');
            return;
          }

          this.formError.set(this.messageOf(error));
        },
      });
  }

  /** Prepara el panel para crear (`null`) o para editar la cuenta indicada. */
  private open(id: number | null): void {
    this.loading?.unsubscribe();
    this.loading = null;
    this.accountId.set(id);
    this.workspace.selectedId.set(id);
    this.account.set(null);
    this.confirmingDeactivate.set(false);
    this.formError.set('');
    this.nameServerError.set(null);
    this.currencyServerError.set(null);
    this.openingServerError.set(null);
    this.kindServerError.set(null);
    this.balanceServerError.set(null);
    this.creditLimitServerError.set(null);
    this.statementDayServerError.set(null);
    this.paymentDayServerError.set(null);
    this.institutionServerError.set(null);
    this.productServerError.set(null);
    this.addingInstitution.set(false);

    // Una cuenta nueva abre por defecto ahora mismo.
    const now = toOpeningParts(new Date());
    this.today.set(now.day);
    this.accountForm.reset({
      name: '',
      kind: 'standard',
      currency: 'COP',
      initialBalance: '',
      creditLimit: '',
      statementDay: null,
      paymentDay: null,
      openingDay: now.day,
      openingTime: now.time,
      isCushion: false,
      financialInstitutionId: null,
      financialProduct: null,
      productEffectiveFrom: '',
    });
    this.accountForm.controls.name.enable({ emitEvent: false });
    this.accountForm.controls.currency.enable({ emitEvent: false });
    this.accountForm.controls.kind.enable({ emitEvent: false });

    if (id === null) {
      this.status.set('ready');
      return;
    }

    this.load(id);
  }

  private load(id: number): void {
    this.status.set('loading');
    this.loadError.set('');

    this.loading?.unsubscribe();
    this.loading = forkJoin({ account: this.getAccount.execute(id), currencies: this.currencyCatalog.list() }).subscribe({
      next: ({ account, currencies }) => {
        this.catalog.set(currencies);
        this.account.set(account);
        const opening = toOpeningParts(new Date(account.openingDate));
        const isCard = account.kind === 'credit_card';
        this.accountForm.reset({
          name: account.name,
          kind: account.kind,
          currency: account.currency,
          // En una tarjeta se edita la deuda en positivo; `|| 0` evita mostrar -0.
          initialBalance: String(isCard ? -account.initialBalance || 0 : account.initialBalance),
          creditLimit: account.creditLimit === null ? '' : String(account.creditLimit),
          statementDay: account.statementDay,
          paymentDay: account.paymentDay,
          openingDay: opening.day,
          openingTime: opening.time,
          isCushion: account.isCushion,
          financialInstitutionId: account.financialInstitutionId,
          // En una tarjeta el producto no se elige: el selector queda vacío.
          financialProduct: isCard ? null : account.financialProduct,
          productEffectiveFrom: '',
        });
        // Con movimientos el backend ya no deja cambiar nombre, moneda ni tipo; se envían igual al guardar.
        if (account.hasTransactions) {
          this.accountForm.controls.name.disable({ emitEvent: false });
          this.accountForm.controls.currency.disable({ emitEvent: false });
          this.accountForm.controls.kind.disable({ emitEvent: false });
        }
        // Una cuenta desactivada o en una moneda inactiva del catálogo (EUR) solo se consulta.
        const activeCurrency = currencies.some((currency) => currency.id === account.currencyId);
        this.status.set(account.isActive && activeCurrency ? 'ready' : 'readOnly');
      },
      error: (error: unknown) => {
        if (error instanceof AccountError && error.code === AccountErrorCode.NotFound) {
          this.status.set('notFound');
          return;
        }

        this.loadError.set(this.messageOf(error));
      },
    });
  }

  /** Ubica el error del backend junto a su campo; si no pertenece a ninguno, lo muestra en el formulario. */
  private handleSubmitError(error: unknown): void {
    const code = error instanceof AccountError ? error.code : null;

    if (code && NAME_ERROR_CODES.includes(code)) {
      this.nameServerError.set(code);
    } else if (code && CURRENCY_ERROR_CODES.includes(code)) {
      this.currencyServerError.set(code);
    } else if (code && OPENING_DATE_ERROR_CODES.includes(code)) {
      this.openingServerError.set(code);
    } else if (code && KIND_ERROR_CODES.includes(code)) {
      this.kindServerError.set(code);
    } else if (code === AccountErrorCode.CardInitialBalancePositive) {
      this.balanceServerError.set(code);
    } else if (code && CREDIT_LIMIT_ERROR_CODES.includes(code)) {
      this.creditLimitServerError.set(code);
    } else if (code && STATEMENT_DAY_ERROR_CODES.includes(code)) {
      this.statementDayServerError.set(code);
    } else if (code && PAYMENT_DAY_ERROR_CODES.includes(code)) {
      this.paymentDayServerError.set(code);
    } else if (code && INSTITUTION_ERROR_CODES.includes(code)) {
      this.institutionServerError.set(code);
    } else if (code && PRODUCT_ERROR_CODES.includes(code)) {
      this.productServerError.set(code);
    } else if (code === AccountErrorCode.NotFound) {
      this.status.set('notFound');
    } else {
      this.formError.set(this.messageOf(error));
    }
  }

  /** Id de catálogo del código elegido; con la moneda bloqueada, el que ya tiene la cuenta. */
  private currencyIdOf(code: Currency): number | null {
    const account = this.account();

    if (account && account.currency === code) {
      return account.currencyId;
    }

    return this.catalog().find((currency) => currency.code === code)?.id ?? null;
  }

  /** Id de catálogo del tipo elegido; con el tipo bloqueado, el que ya tiene la cuenta. */
  private kindIdOf(code: AccountKind): number | null {
    const account = this.account();

    if (account && account.kind === code) {
      return account.accountKindId;
    }

    return this.kindCatalog().find((kind) => kind.code === code)?.id ?? null;
  }

  private codeMessage(code: AccountErrorCode): FieldMessage {
    return {
      key: `accounts.errors.${code}`,
      params: { nameMax: ACCOUNT_NAME_MAX_LENGTH, institutionMax: INSTITUTION_NAME_MAX_LENGTH },
    };
  }

  private showsError(control: { touched: boolean; valid: boolean }): boolean {
    return control.touched && !control.valid;
  }

  private messageOf(error: unknown): string {
    return error instanceof AccountError
      ? error.message
      : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}

/** Convierte el parámetro de la ruta en un id entero, o `null` si no hay (crear). */
function parseId(raw: string | null): number | null {
  const id = raw === null ? NaN : Number(raw);

  return Number.isInteger(id) ? id : null;
}
