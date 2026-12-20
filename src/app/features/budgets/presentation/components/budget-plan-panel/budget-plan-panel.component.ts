import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucideLock, LucideX } from '@lucide/angular';
import { Subscription, catchError, finalize, map, of, startWith } from 'rxjs';
import { CurrencyCatalog } from '@core/currencies/currency-catalog';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { isExactAmount, normalizeAmount, parseAmount } from '@shared/money/amount-input';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { InfoTooltipComponent } from '@shared/ui/info-tooltip/info-tooltip.component';
import {
  GetBudgetPlanUseCase,
  ListBudgetAccountOptionsUseCase,
  RemoveBudgetPlanUseCase,
  SaveBudgetPlanUseCase,
} from '../../../application/budget-plan-use-cases';
import {
  BUDGET_AMOUNT_MAX_DECIMALS,
  BUDGET_AMOUNT_MAX_INTEGER_DIGITS,
  BUDGETABLE_CATEGORY_TYPES,
  BudgetMonth,
  formatMonthKey,
  parseMonth,
} from '../../../domain/budget';
import {
  BUDGET_PLAN_DEFAULT_CRITICAL,
  BUDGET_PLAN_DEFAULT_WARNING,
  BUDGET_PLAN_KINDS,
  BUDGET_PLAN_NAME_MAX_LENGTH,
  BudgetAccountOption,
  BudgetPlan,
  BudgetPlanInput,
  BudgetPlanKind,
  alertThresholdsValid,
  kindOf,
  periodValid,
  shapeOf,
} from '../../../domain/budget-plan';
import {
  BudgetError,
  BudgetErrorCode,
  CURRENCY_ERROR_CODES,
  AMOUNT_ERROR_CODES,
  PLAN_ACCOUNT_ERROR_CODES,
  PLAN_ALERT_ERROR_CODES,
  PLAN_CATEGORY_ERROR_CODES,
  PLAN_NAME_ERROR_CODES,
  PLAN_PERIOD_ERROR_CODES,
} from '../../../domain/budget-error';
import { currencySymbol } from '../../budget-format';
import { BudgetWorkspace } from '../../budget-workspace';

/** Estado del panel: nuevo, cargando el presupuesto, listo, inexistente o con error al leerlo. */
type PanelStatus = 'loading' | 'ready' | 'notFound' | 'error';

/** Campo con error, para ubicar los del backend junto a su control. */
type PlanField = 'name' | 'amount' | 'currency' | 'categories' | 'accounts' | 'period' | 'alerts';

/** Texto traducible: clave y parámetros. */
interface Copy {
  key: string;
  params?: Record<string, unknown>;
}

/** Una opción de la lista de categorías o cuentas. */
interface ChoiceView {
  id: number;
  label: string;
  checked: boolean;
}

/** Ruta del listado, a la que vuelve el panel al cerrarse. */
const LIST_URL = '/budgets';

/** Número mayor que cero con hasta 2 decimales y 15 cifras enteras. */
function planAmountValidator(control: AbstractControl<string>): ValidationErrors | null {
  const value = (control.value ?? '').trim();

  if (!value) {
    return { required: true };
  }

  const normalized = normalizeAmount(value);

  if (normalized === null) {
    return { amountInvalid: true };
  }

  const [integer, decimals = ''] = normalized.split('.');

  if (decimals.length > BUDGET_AMOUNT_MAX_DECIMALS) {
    return { amountInvalid: true };
  }

  if (integer.replace(/^0+(?=\d)/, '').length > BUDGET_AMOUNT_MAX_INTEGER_DIGITS || !isExactAmount(normalized)) {
    return { amountTooLarge: true };
  }

  return Number(normalized) > 0 ? null : { amountPositive: true };
}

/**
 * Panel para crear o editar un presupuesto multidimensional (ruta `plans/new` o `plans/:planId`). Muestra solo
 * los campos de la modalidad elegida; un presupuesto que cubre meses cerrados (`isLocked`) solo admite cambiar
 * nombre, alertas y mes final. Avisa los cambios con `BudgetWorkspace` para que la página recargue.
 */
@Component({
  selector: 'app-budget-plan-panel',
  imports: [MoneyInputDirective, ReactiveFormsModule, RouterLink, TranslocoDirective, InfoTooltipComponent, LucideLock, LucideX],
  templateUrl: './budget-plan-panel.component.html',
})
export class BudgetPlanPanelComponent {
  private readonly getPlan = inject(GetBudgetPlanUseCase);
  private readonly savePlan = inject(SaveBudgetPlanUseCase);
  private readonly removePlan = inject(RemoveBudgetPlanUseCase);
  private readonly listAccounts = inject(ListBudgetAccountOptionsUseCase);
  private readonly workspace = inject(BudgetWorkspace);
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  protected readonly listUrl = LIST_URL;
  protected readonly kinds = BUDGET_PLAN_KINDS;
  protected readonly nameMax = BUDGET_PLAN_NAME_MAX_LENGTH;
  protected readonly amountParams = { decimals: BUDGET_AMOUNT_MAX_DECIMALS, digits: BUDGET_AMOUNT_MAX_INTEGER_DIGITS };
  protected readonly locale = inject(LanguageService).language;

  private readonly catalog = toSignal(inject(CurrencyCatalog).list().pipe(catchError(() => of([]))), {
    initialValue: [],
  });
  protected readonly currencies = computed(() => this.catalog().map((currency) => currency.code));
  /** Cuentas activas del usuario; vacía mientras llegan o si fallaron. */
  private readonly accounts = toSignal(
    this.listAccounts.execute().pipe(catchError(() => of<BudgetAccountOption[]>([]))),
    { initialValue: [] },
  );

  /** Presupuesto que se edita; null al crear. */
  protected readonly plan = signal<BudgetPlan | null>(null);
  protected readonly planId = signal<number | null>(null);
  protected readonly isNew = computed(() => this.planId() === null);
  protected readonly status = signal<PanelStatus>('ready');
  protected readonly loadError = signal('');
  /** Cubre meses cerrados: solo nombre, alertas y mes final. */
  protected readonly isLocked = computed(() => this.plan()?.isLocked === true);

  protected readonly isSubmitting = signal(false);
  protected readonly isRemoving = signal(false);
  protected readonly confirmingRemove = signal(false);
  protected readonly formError = signal('');
  protected readonly serverErrors = signal<Partial<Record<PlanField, BudgetErrorCode>>>({});
  protected readonly submitted = signal(false);

  protected readonly form = this.formBuilder.group({
    name: this.formBuilder.control(''),
    kind: this.formBuilder.control<BudgetPlanKind>('global'),
    includeAdvances: this.formBuilder.control(false),
    amount: this.formBuilder.control('', planAmountValidator),
    currency: this.formBuilder.control('COP'),
    categoryIds: this.formBuilder.control<number[]>([]),
    /** En las modalidades de tarjetas: true mira todas las tarjetas de la moneda. */
    allCards: this.formBuilder.control(true),
    accountIds: this.formBuilder.control<number[]>([]),
    isRecurring: this.formBuilder.control(true),
    start: this.formBuilder.control(''),
    end: this.formBuilder.control(''),
    alertsEnabled: this.formBuilder.control(true),
    warningPercent: this.formBuilder.control(String(BUDGET_PLAN_DEFAULT_WARNING)),
    criticalPercent: this.formBuilder.control(String(BUDGET_PLAN_DEFAULT_CRITICAL)),
  });

  protected readonly value = toSignal(
    this.form.valueChanges.pipe(
      map(() => this.form.getRawValue()),
      startWith(this.form.getRawValue()),
    ),
    { requireSync: true },
  );

  protected readonly kind = computed(() => this.value().kind);
  protected readonly usesCategories = computed(() => this.kind() === 'category' || this.kind() === 'categoryGroup');
  protected readonly isCardKind = computed(() => this.kind() === 'cardPurchases' || this.kind() === 'debtObligations');
  protected readonly usesAccounts = computed(() => this.kind() === 'account' || (this.isCardKind() && !this.value().allCards));
  protected readonly symbol = computed(() => currencySymbol(this.value().currency, this.locale()));
  /** Texto de ayuda de la modalidad elegida. */
  protected readonly helpKey = computed(() =>
    this.kind() === 'cardPurchases' && this.value().includeAdvances ? 'budgets.plans.help.newDebt' : `budgets.plans.help.${this.kind()}`,
  );

  /** Categorías de gasto activas y, al editar, las ya elegidas aunque estén desactivadas. */
  protected readonly categoryChoices = computed<ChoiceView[]>(() => {
    const selected = new Set(this.value().categoryIds);
    const options = this.workspace
      .categories()
      .filter((category) => category.isActive && category.type !== null && BUDGETABLE_CATEGORY_TYPES.includes(category.type))
      .map((category) => ({ id: category.id, label: category.name }));
    const known = new Set(options.map((option) => option.id));
    const kept = (this.plan()?.categories ?? []).filter((item) => !known.has(item.id)).map((item) => ({ id: item.id, label: item.name }));

    return [...options, ...kept].map((option) => ({ ...option, checked: selected.has(option.id) }));
  });

  /** Cuentas de la moneda; en las modalidades de tarjetas, solo tarjetas de crédito. */
  protected readonly accountChoices = computed<ChoiceView[]>(() => {
    const value = this.value();
    const cardsOnly = this.isCardKind();
    const selected = new Set(value.accountIds);
    const options = this.accounts()
      .filter((account) => account.currency === value.currency && (!cardsOnly || account.isCreditCard))
      .map((account) => ({ id: account.id, label: account.name }));
    const known = new Set(options.map((option) => option.id));
    const plan = this.plan();
    const kept =
      plan && plan.currency === value.currency
        ? plan.accounts
            .filter((item) => !known.has(item.id) && (!cardsOnly || item.isCreditCard))
            .map((item) => ({ id: item.id, label: item.name }))
        : [];

    return [...options, ...kept].map((option) => ({ ...option, checked: selected.has(option.id) }));
  });

  protected readonly title = computed(() => this.plan()?.name ?? null);

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const raw = params.get('planId');
      const id = raw === null ? null : Number(raw);

      this.open(id !== null && Number.isInteger(id) && id > 0 ? id : raw === null ? null : -1);
    });

    // Al cambiar los datos se limpia el error del backend de ese campo.
    const clear = (field: PlanField) => () =>
      this.serverErrors.update((errors) => {
        const next = { ...errors };
        delete next[field];
        return next;
      });
    const controls = this.form.controls;
    controls.name.valueChanges.subscribe(clear('name'));
    controls.amount.valueChanges.subscribe(clear('amount'));
    controls.currency.valueChanges.subscribe(clear('currency'));
    controls.categoryIds.valueChanges.subscribe(clear('categories'));
    controls.accountIds.valueChanges.subscribe(clear('accounts'));
    controls.allCards.valueChanges.subscribe(clear('accounts'));
    controls.start.valueChanges.subscribe(clear('period'));
    controls.end.valueChanges.subscribe(clear('period'));
    controls.warningPercent.valueChanges.subscribe(clear('alerts'));
    controls.criticalPercent.valueChanges.subscribe(clear('alerts'));

    // Al cambiar de moneda o de modalidad, las cuentas elegidas pueden dejar de aplicar.
    controls.currency.valueChanges.subscribe(() => this.pruneAccounts());
    controls.kind.valueChanges.subscribe((kind) => {
      this.pruneAccounts();

      // «Por categoría» lleva una sola: se conserva la primera elegida.
      if (kind === 'category' && controls.categoryIds.value.length > 1) {
        controls.categoryIds.setValue(controls.categoryIds.value.slice(0, 1));
      }
    });

    // Al crear, si la moneda propuesta no está en el catálogo, se propone la primera que sí.
    effect(() => {
      const codes = this.currencies();

      untracked(() => {
        const control = this.form.controls.currency;

        if (this.isNew() && codes.length && !codes.includes(control.value) && !this.form.dirty) {
          control.setValue(codes[0]);
        }
      });
    });

    inject(DestroyRef).onDestroy(() => this.workspace.selectedPlanId.set(null));
    afterNextRender(() => this.heading()?.nativeElement.focus());
  }

  // --- Errores por campo -------------------------------------------------------------------------

  protected nameError(): Copy | null {
    const server = this.serverErrors().name;

    if (server) {
      return { key: `budgets.errors.${server}` };
    }

    const name = this.value().name.trim();

    if (!this.shows('name')) {
      return null;
    }

    if (!name) {
      return { key: 'budgets.plans.form.nameRequired' };
    }

    return name.length > BUDGET_PLAN_NAME_MAX_LENGTH
      ? { key: 'budgets.plans.form.nameTooLong', params: { max: BUDGET_PLAN_NAME_MAX_LENGTH } }
      : null;
  }

  protected amountError(): Copy | null {
    const server = this.serverErrors().amount;

    if (server) {
      return { key: `budgets.errors.${server}` };
    }

    const control = this.form.controls.amount;

    if (!this.shows('amount') || control.disabled) {
      return null;
    }

    if (control.hasError('required')) {
      return { key: 'budgets.plans.form.amountRequired' };
    }

    if (control.hasError('amountTooLarge')) {
      return { key: 'budgets.form.amountTooLarge', params: this.amountParams };
    }

    if (control.hasError('amountInvalid')) {
      return { key: 'budgets.form.amountInvalid', params: this.amountParams };
    }

    return control.hasError('amountPositive') ? { key: 'budgets.plans.form.amountPositive' } : null;
  }

  protected currencyError(): Copy | null {
    const server = this.serverErrors().currency;

    return server ? { key: `budgets.errors.${server}` } : null;
  }

  protected categoriesError(): Copy | null {
    const server = this.serverErrors().categories;

    if (server) {
      return { key: `budgets.errors.${server}` };
    }

    if (!this.usesCategories() || !this.submitted()) {
      return null;
    }

    const count = this.value().categoryIds.length;

    if (this.kind() === 'category') {
      return count === 1 ? null : { key: 'budgets.plans.form.categoryRequired' };
    }

    return count >= 2 ? null : { key: 'budgets.plans.form.categoryGroupRequired' };
  }

  protected accountsError(): Copy | null {
    const server = this.serverErrors().accounts;

    if (server) {
      return { key: `budgets.errors.${server}` };
    }

    if (!this.usesAccounts() || !this.submitted() || this.value().accountIds.length > 0) {
      return null;
    }

    return { key: this.isCardKind() ? 'budgets.plans.form.cardsRequired' : 'budgets.plans.form.accountsRequired' };
  }

  protected periodError(): Copy | null {
    const server = this.serverErrors().period;

    if (server) {
      return { key: `budgets.errors.${server}` };
    }

    if (!this.submitted()) {
      return null;
    }

    const value = this.value();
    const start = parseMonth(value.start);

    if (!start) {
      return { key: 'budgets.plans.form.startRequired' };
    }

    if (!value.isRecurring || !value.end) {
      return null;
    }

    const end = parseMonth(value.end);

    return end && periodValid(start, end) ? null : { key: 'budgets.plans.form.endBeforeStart' };
  }

  protected alertsError(): Copy | null {
    const server = this.serverErrors().alerts;

    if (server) {
      return { key: `budgets.errors.${server}` };
    }

    const value = this.value();

    if (!value.alertsEnabled || !this.submitted()) {
      return null;
    }

    return alertThresholdsValid(Number(value.warningPercent), Number(value.criticalPercent))
      ? null
      : { key: 'budgets.plans.form.thresholdsInvalid' };
  }

  // --- Acciones ---------------------------------------------------------------------------------

  protected chooseKind(kind: BudgetPlanKind): void {
    if (!this.isLocked()) {
      this.form.controls.kind.setValue(kind);
    }
  }

  protected chooseCurrency(code: string): void {
    if (!this.isLocked()) {
      this.form.controls.currency.setValue(code);
    }
  }

  /** Marca o desmarca una categoría; «Por categoría» deja solo la elegida. */
  protected toggleCategory(id: number, checked: boolean): void {
    const control = this.form.controls.categoryIds;

    if (this.kind() === 'category') {
      control.setValue(checked ? [id] : []);
    } else {
      control.setValue(checked ? [...new Set([...control.value, id])] : control.value.filter((item) => item !== id));
    }

    control.markAsDirty();
  }

  protected toggleAccount(id: number, checked: boolean): void {
    const control = this.form.controls.accountIds;
    control.setValue(checked ? [...new Set([...control.value, id])] : control.value.filter((item) => item !== id));
    control.markAsDirty();
  }

  protected closeOnEscape(): void {
    if (!this.form.dirty) {
      this.close();
    }
  }

  protected close(): void {
    void this.router.navigate([LIST_URL], { queryParams: this.router.parseUrl(this.router.url).queryParams });
  }

  protected submit(): void {
    this.formError.set('');
    this.submitted.set(true);
    this.form.markAllAsTouched();

    const input = this.input();

    if (
      !input ||
      this.nameError() ||
      this.amountError() ||
      this.categoriesError() ||
      this.accountsError() ||
      this.periodError() ||
      this.alertsError()
    ) {
      return;
    }

    this.isSubmitting.set(true);
    this.savePlan
      .execute(input, this.planId())
      .pipe(finalize(() => this.isSubmitting.set(false)))
      .subscribe({
        next: (plan) => {
          this.workspace.done({ kind: 'planSaved', name: plan.name });
          this.close();
        },
        error: (error: unknown) => this.handleError(error),
      });
  }

  protected askRemove(): void {
    this.confirmingRemove.set(true);
  }

  protected cancelRemove(): void {
    this.confirmingRemove.set(false);
  }

  /** Elimina el presupuesto tras confirmarlo; los movimientos y saldos no cambian. */
  protected confirmRemove(): void {
    const plan = this.plan();

    if (!plan) {
      return;
    }

    this.formError.set('');
    this.isRemoving.set(true);
    this.removePlan
      .execute(plan.id)
      .pipe(finalize(() => this.isRemoving.set(false)))
      .subscribe({
        next: () => {
          this.workspace.done({ kind: 'planRemoved', name: plan.name });
          this.close();
        },
        error: (error: unknown) => {
          this.confirmingRemove.set(false);
          this.handleError(error);
        },
      });
  }

  // --- Internos ---------------------------------------------------------------------------------

  /** Un error del cliente se muestra tras tocar el campo o intentar guardar. */
  private shows(field: 'name' | 'amount'): boolean {
    return this.submitted() || this.form.controls[field].touched;
  }

  /** Arma lo que se envía; null si falta la moneda en el catálogo. */
  private input(): BudgetPlanInput | null {
    const value = this.form.getRawValue();
    const plan = this.plan();
    const currencyId =
      plan && plan.currency === value.currency
        ? plan.currencyId
        : (this.catalog().find((item) => item.code === value.currency)?.id ?? null);

    if (currencyId === null) {
      this.formError.set(this.transloco.translate(GENERIC_ERROR_KEY));
      return null;
    }

    const accountIds = this.usesAccounts() ? value.accountIds : [];
    const shape = shapeOf(value.kind, { includeAdvances: value.includeAdvances, accountCount: accountIds.length });
    const start = parseMonth(value.start) ?? this.workspace.month();
    const end = value.isRecurring ? parseMonth(value.end) : null;
    const amount = parseAmount(value.amount);

    return {
      name: value.name,
      scope: shape.scope,
      metric: shape.metric,
      currencyId,
      amount: Number.isFinite(amount) ? amount : 0,
      isRecurring: value.isRecurring,
      start,
      end,
      categoryIds: this.usesCategories() ? value.categoryIds : [],
      accountIds,
      alertsEnabled: value.alertsEnabled,
      warningPercent: Number(value.warningPercent),
      criticalPercent: Number(value.criticalPercent),
    };
  }

  private open(id: number | null): void {
    this.planId.set(id);
    this.plan.set(null);
    this.submitted.set(false);
    this.confirmingRemove.set(false);
    this.formError.set('');
    this.serverErrors.set({});
    this.workspace.selectedPlanId.set(id !== null && id > 0 ? id : null);
    this.loading?.unsubscribe();
    this.reset(null);

    if (id === null) {
      this.status.set('ready');
      return;
    }

    if (id <= 0) {
      this.status.set('notFound');
      return;
    }

    this.status.set('loading');
    this.loading = this.getPlan.execute(id).subscribe({
      next: (plan) => {
        this.plan.set(plan);
        this.reset(plan);
        this.status.set('ready');
      },
      error: (error: unknown) => {
        if (error instanceof BudgetError && error.code === BudgetErrorCode.PlanNotFound) {
          this.status.set('notFound');
        } else {
          this.loadError.set(error instanceof BudgetError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY));
          this.status.set('error');
        }
      },
    });
  }

  private loading: Subscription | null = null;

  /** Llena el formulario con el presupuesto (o los valores por defecto) y bloquea lo que no se puede cambiar. */
  private reset(plan: BudgetPlan | null): void {
    const month: BudgetMonth = this.workspace.month();
    const filtered = this.route.snapshot.queryParamMap.get('currency');
    const kind = plan ? kindOf(plan) : 'global';

    this.form.reset({
      name: plan?.name ?? '',
      kind,
      includeAdvances: plan?.metric === 'newDebt',
      amount: plan ? String(plan.amount) : '',
      currency: plan?.currency ?? (filtered || 'COP'),
      categoryIds: plan?.categories.map((item) => item.id) ?? [],
      allCards: plan ? plan.scope !== 'accounts' : true,
      accountIds: plan?.accounts.map((item) => item.id) ?? [],
      isRecurring: plan?.isRecurring ?? true,
      start: formatMonthKey(plan?.start ?? month),
      end: plan?.end ? formatMonthKey(plan.end) : '',
      alertsEnabled: plan?.alertsEnabled ?? true,
      warningPercent: String(plan?.warningPercent ?? BUDGET_PLAN_DEFAULT_WARNING),
      criticalPercent: String(plan?.criticalPercent ?? BUDGET_PLAN_DEFAULT_CRITICAL),
    });

    // Con meses cerrados solo cambian nombre, alertas y mes final.
    const locked = plan?.isLocked === true;
    const lockable = [
      this.form.controls.kind,
      this.form.controls.includeAdvances,
      this.form.controls.amount,
      this.form.controls.currency,
      this.form.controls.categoryIds,
      this.form.controls.allCards,
      this.form.controls.accountIds,
      this.form.controls.isRecurring,
      this.form.controls.start,
    ];

    for (const control of lockable) {
      if (locked) {
        control.disable({ emitEvent: false });
      } else {
        control.enable({ emitEvent: false });
      }
    }

    // `disable` sin evento no actualiza la señal del formulario: se fuerza una emisión.
    this.form.updateValueAndValidity();
  }

  /** Quita las cuentas que no son de la moneda o, en las modalidades de tarjetas, que no son tarjetas. */
  private pruneAccounts(): void {
    // Se leen los valores del formulario y no la señal: el cambio del control llega antes que el del grupo.
    const { currency, kind } = this.form.getRawValue();
    const cardsOnly = kind === 'cardPurchases' || kind === 'debtObligations';
    const plan = this.plan();
    const valid = new Set([
      ...this.accounts()
        .filter((account) => account.currency === currency && (!cardsOnly || account.isCreditCard))
        .map((account) => account.id),
      ...(plan && plan.currency === currency
        ? plan.accounts.filter((item) => !cardsOnly || item.isCreditCard).map((item) => item.id)
        : []),
    ]);
    const control = this.form.controls.accountIds;
    const kept = control.value.filter((id) => valid.has(id));

    if (kept.length !== control.value.length && this.accounts().length) {
      control.setValue(kept);
    }
  }

  /** Ubica el error del backend junto a su campo; si no pertenece a ninguno, lo muestra en el formulario. */
  private handleError(error: unknown): void {
    const code = error instanceof BudgetError ? error.code : null;
    const field: PlanField | null = !code
      ? null
      : PLAN_NAME_ERROR_CODES.includes(code)
        ? 'name'
        : AMOUNT_ERROR_CODES.includes(code)
          ? 'amount'
          : CURRENCY_ERROR_CODES.includes(code)
            ? 'currency'
            : PLAN_CATEGORY_ERROR_CODES.includes(code)
              ? 'categories'
              : PLAN_ACCOUNT_ERROR_CODES.includes(code)
                ? 'accounts'
                : PLAN_PERIOD_ERROR_CODES.includes(code)
                  ? 'period'
                  : PLAN_ALERT_ERROR_CODES.includes(code)
                    ? 'alerts'
                    : null;

    if (field && code) {
      this.serverErrors.update((errors) => ({ ...errors, [field]: code }));
      return;
    }

    this.formError.set(error instanceof BudgetError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY));

    // Otro dispositivo pudo borrarlo o cerrar un mes que cubre: la página lo refleja.
    if (code === BudgetErrorCode.PlanNotFound || code === BudgetErrorCode.PlanLocked) {
      this.workspace.refresh();
    }
  }
}
