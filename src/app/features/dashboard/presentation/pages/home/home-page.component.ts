import { formatCurrency, formatDate, formatPercent } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { SelectComponent, SelectOption } from '@shared/ui/select/select.component';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import { InfoTooltipComponent } from '@shared/ui/info-tooltip/info-tooltip.component';
import { formatMoney } from '@shared/money/money-format';
import { LucideArrowDownLeft, LucideArrowLeftRight, LucideArrowUpRight, LucideEye, LucideEyeOff, LucidePlus, LucideZap } from '@lucide/angular';
import { LanguageService } from '@core/i18n/language.service';
import {
  ClosedMonthBadgeComponent,
  PeriodBannerComponent,
  PeriodOverlaysComponent,
  PeriodSelectorComponent,
} from '@features/periods';
import { ThemeService } from '@core/theme/theme.service';
import { GetMonthSummaryUseCase, SaveFinancialPreferencesUseCase } from '../../../application/get-month-summary.use-case';
import { GetCushionUseCase } from '../../../application/cushion-use-cases';
import { GetRecentMovementsUseCase } from '../../../application/get-recent-movements.use-case';
import { GetPendingSummaryUseCase } from '../../../application/pending-summary.use-case';
import {
  CategorySpent,
  ExpenseComponent,
  HORIZON_TYPES,
  HorizonRequest,
  HorizonType,
  MonthSummary,
  monthKey,
  monthOfDay,
  todayInDashboardZone,
} from '../../../domain/month-summary';
import { groupByDay, previousAverages } from '../../../domain/overview-insights';
import { RecentMovement } from '../../../domain/recent-movement';
import { CashFlowBar, CashFlowChartComponent } from '../../components/cash-flow-chart.component';
import { CushionCardComponent, CushionLoad } from '../../components/cushion-card/cushion-card.component';
import { CushionSheetComponent } from '../../components/cushion-sheet/cushion-sheet.component';
import { MonthlyExpensesSheetComponent } from '../../components/monthly-expenses-sheet/monthly-expenses-sheet.component';
import { PendingSummaryCardComponent, PendingSummaryLoad } from '../../components/pending-summary-card/pending-summary-card.component';

/** Texto que reemplaza un monto cuando el usuario decide ocultarlos. */
const MASK = '•••••';

/** Categoría del mes con su parte del gasto, de 0 a 1. */
interface CategoryShare extends CategorySpent {
  share: number;
}

/** Categorías que «En qué se fue» muestra antes de desplazarse. */
const VISIBLE_CATEGORIES = 5;

/** Días del mes que se pueden elegir como día de ingreso. */
const INCOME_DAYS = Array.from({ length: 31 }, (_, index) => index + 1);

/** Una fila del desglose del gasto mensual. */
interface BreakdownRow {
  component: ExpenseComponent;
  key: string;
  amount: number;
}

/** Un indicador secundario: su id de prueba, su clave de traducción y su valor. */
interface SecondaryItem {
  id: string;
  key: string;
  value: number;
}

/** Estado de las cifras reales del mes que alimentan el bloque principal. */
type SummaryState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; summary: MonthSummary };

/** Estado de «Movimientos recientes», que carga aparte del bloque principal. */
type RecentState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; movements: RecentMovement[] };

/** Estado de guardar una preferencia financiera desde el selector de horizonte. */
type SaveState = 'idle' | 'saving' | 'saved' | 'error';

@Component({
  selector: 'app-home-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    SelectComponent,
    DatePickerComponent,
    InfoTooltipComponent,
    TranslocoDirective,
    CashFlowChartComponent,
    CushionCardComponent,
    CushionSheetComponent,
    MonthlyExpensesSheetComponent,
    PendingSummaryCardComponent,
    ClosedMonthBadgeComponent,
    PeriodBannerComponent,
    PeriodOverlaysComponent,
    PeriodSelectorComponent,
    LucideArrowDownLeft,
    LucideArrowLeftRight,
    LucideArrowUpRight,
    LucideEye,
    LucideEyeOff,
    LucidePlus,
    LucideZap,
  ],
  templateUrl: './home-page.component.html',
  styleUrls: ['./home-page.component.css'],
})
export class HomePageComponent {
  private readonly destroyRef = inject(DestroyRef);
  private summaryRequest?: Subscription;
  private readonly getCushion = inject(GetCushionUseCase);
  private readonly languageService = inject(LanguageService);
  private readonly themeService = inject(ThemeService);
  private readonly getMonthSummary = inject(GetMonthSummaryUseCase);
  private readonly saveFinancialPreferences = inject(SaveFinancialPreferencesUseCase);
  private readonly getRecentMovements = inject(GetRecentMovementsUseCase);
  private readonly getPendingSummary = inject(GetPendingSummaryUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly theme = this.themeService.theme;
  protected readonly locale = this.languageService.language;

  /** «Tu colchón», que carga aparte del bloque principal. */
  protected readonly cushionState = signal<CushionLoad>({ status: 'loading' });

  /** El colchón cargado, para la hoja; `null` mientras carga o si falló. */
  protected readonly readyCushion = computed(() => {
    const state = this.cushionState();

    return state.status === 'ready' ? state.cushion : null;
  });

  /** Fase 10: resumen de pendientes, que carga aparte del bloque principal. */
  protected readonly pendingState = signal<PendingSummaryLoad>({ status: 'loading' });

  /** Si la hoja para elegir cuentas y meta está abierta. */
  protected readonly cushionSheetOpen = signal(false);

  /** Si la hoja del detalle del gasto mensual está abierta, y con qué componente. */
  protected readonly expenseSheetOpen = signal(false);
  protected readonly expenseSheetComponent = signal<ExpenseComponent | null>(null);

  /** Si los montos se muestran enmascarados (por ejemplo, en un lugar público). */
  protected readonly amountsHidden = signal(false);

  /** Hoy en la hora de Colombia: define el mes del bloque principal. */
  protected readonly today = todayInDashboardZone();

  /** Mes del Resumen; independiente del horizonte del comprometido. */
  protected readonly month = monthOfDay(this.today);

  /** Cifras reales del mes en curso, por moneda. */
  protected readonly summaryState = signal<SummaryState>({ status: 'loading' });

  /** Si se están pidiendo cifras nuevas sin ocultar las que ya se ven (por ejemplo, al cambiar el horizonte). */
  protected readonly refreshing = signal(false);
  protected readonly refreshError = signal('');

  /** Últimos movimientos del usuario, de cualquier mes. */
  protected readonly recentState = signal<RecentState>({ status: 'loading' });

  /** Moneda pedida en `?currency=`; `null` muestra la primera disponible. */
  private readonly currency = signal<string | null>(null);

  /** Desplegable de moneda junto al monto disponible. */
  protected readonly currencyFilter = new FormControl<string | null>(null);

  /** Horizonte elegido en esta visita; `null` usa el guardado en la cuenta. No se guarda salvo que el usuario lo pida. */
  private readonly horizonRequest = signal<HorizonRequest | null>(null);

  /** Horizonte guardado en la cuenta, tal como lo informó la primera respuesta. */
  private readonly savedHorizon = signal<HorizonType | null>(null);

  protected readonly horizonControl = new FormControl<HorizonType>('EndOfMonth', { nonNullable: true });
  protected readonly horizonEndControl = new FormControl<string | null>(null);
  protected readonly incomeDayControl = new FormControl<number | null>(null);

  protected readonly saveState = signal<SaveState>('idle');

  protected readonly incomeDayOptions = computed<SelectOption<number>[]>(() => {
    this.locale();

    return INCOME_DAYS.map((day) => ({ value: day, label: this.transloco.translate('dashboard.home.horizon.incomeDayOption', { day }) }));
  });

  protected readonly horizonOptions = computed<SelectOption<HorizonType>[]>(() => {
    this.locale();

    return HORIZON_TYPES.map((type) => ({ value: type, label: this.transloco.translate(`dashboard.home.horizon.${type}`) }));
  });

  private readonly summary = computed(() => {
    const state = this.summaryState();

    return state.status === 'ready' ? state.summary : null;
  });

  /** El horizonte que aplicó el backend, con el período exacto. */
  protected readonly horizon = computed(() => this.summary()?.horizon ?? null);

  /** Ingresos y gastos del mes sin categoría, con el enlace que los filtra en Movimientos. */
  protected readonly uncategorized = computed(() => this.summary()?.uncategorized ?? 0);
  protected readonly uncategorizedQuery = { month: monthKey(this.month), category: 'uncategorized' };

  private readonly currencies = computed(() => {
    // Los pesos van primero: son la moneda por defecto del Resumen.
    return [...(this.summary()?.currencies ?? [])].sort((a, b) => Number(b.currency === 'COP') - Number(a.currency === 'COP'));
  });

  /** La moneda pedida si el mes la tiene; si no, la primera (COP primero cuando existe). */
  protected readonly activeCurrency = computed(() => {
    const currencies = this.currencies();
    const chosen = this.currency();

    return currencies.some((item) => item.currency === chosen) ? chosen : (currencies[0]?.currency ?? null);
  });

  /** Cifras en la moneda activa; `null` si no hay ninguna moneda con datos. */
  protected readonly activeFigures = computed(() => this.currencies().find((item) => item.currency === this.activeCurrency()) ?? null);

  protected readonly currencyOptions = computed<SelectOption<string>[]>(() => {
    this.locale();

    return this.currencies().map((item) => ({
      value: item.currency,
      label: `${this.transloco.translate(`dashboard.home.hero.currency.${item.currency}`)} · ${item.currency}`,
    }));
  });

  /** Si la moneda activa no tiene nada que mostrar todavía. */
  protected readonly isEmpty = computed(() => {
    const figures = this.activeFigures();

    return (
      !figures ||
      (figures.income === 0 &&
        figures.spent === 0 &&
        figures.operatingCash === 0 &&
        figures.committed === 0 &&
        figures.totalDebt === 0 &&
        figures.cushionBalance === 0)
    );
  });

  /** El desplegable solo aparece cuando hay más de una moneda. */
  protected readonly hasManyCurrencies = computed(() => this.currencies().length > 1);

  /** El período exacto del horizonte en palabras. */
  protected readonly periodText = computed(() => {
    const horizon = this.horizon();
    this.locale();

    if (!horizon) {
      return '';
    }

    return horizon.startDate === horizon.endDate
      ? this.transloco.translate('dashboard.home.horizon.periodToday', { date: this.periodDate(horizon.endDate, horizon.endDate) })
      : this.transloco.translate('dashboard.home.horizon.period', {
          start: this.periodDate(horizon.startDate, horizon.endDate),
          end: this.periodDate(horizon.endDate, horizon.startDate),
        });
  });

  /** Si se muestra el selector del día de ingreso: se pidió «hasta mi próximo ingreso» sin día configurado. */
  protected readonly needsIncomeDay = computed(() => {
    const horizon = this.horizon();

    return horizon?.requestedType === 'NextIncome' && horizon.isFallback;
  });

  /** Ofrece guardar el horizonte elegido si difiere del guardado (la fecha personalizada nunca se guarda). */
  protected readonly canSaveDefault = computed(() => {
    const horizon = this.horizon();
    const saved = this.savedHorizon();

    return !!horizon && horizon.requestedType !== 'CustomDate' && !horizon.isFallback && saved !== null && horizon.requestedType !== saved;
  });

  /** Indicadores secundarios, en el orden en que se muestran. */
  protected readonly secondaryItems = computed<SecondaryItem[]>(() => {
    const figures = this.activeFigures();

    return figures
      ? [
          { id: 'operating-cash', key: 'operatingCash', value: figures.operatingCash },
          { id: 'cushion', key: 'cushion', value: figures.cushionBalance },
          { id: 'economic-expenses', key: 'economicExpenses', value: figures.economicExpenses },
          { id: 'economic-result', key: 'economicResult', value: figures.economicResult },
          { id: 'total-debt', key: 'totalDebt', value: figures.totalDebt },
          { id: 'cash-flow-net', key: 'cashFlow', value: figures.flow.net },
        ]
      : [];
  });

  /** Filas del desglose del gasto mensual, en el orden de la fórmula. */
  protected readonly breakdownRows = computed<BreakdownRow[]>(() => {
    const breakdown = this.activeFigures()?.breakdown;

    return breakdown
      ? [
          { component: 'direct', key: 'direct', amount: breakdown.direct },
          { component: 'installmentPrincipal', key: 'installmentPrincipal', amount: breakdown.installmentPrincipal },
          { component: 'interest', key: 'interest', amount: breakdown.interest },
          { component: 'fee', key: 'fees', amount: breakdown.fees },
          { component: 'tax', key: 'taxes', amount: breakdown.taxes },
        ]
      : [];
  });

  /** Historial de ingreso y gasto mensual con la forma `yyyy-MM` que usan los promedios. */
  private readonly monthlyHistory = computed(() =>
    (this.activeFigures()?.history ?? []).map((point) => ({ month: monthKey(point), income: point.income, expenses: point.spent })),
  );

  /** Historial de entradas y salidas efectivas para el gráfico de flujo de caja. */
  private readonly cashHistory = computed(() =>
    (this.activeFigures()?.history ?? []).map((point) => ({ month: monthKey(point), income: point.inflow, expenses: point.outflow })),
  );

  /** Promedios de ingreso y gasto mensual de los meses anteriores; `null` si no hay ninguno. */
  protected readonly averages = computed(() => previousAverages({ month: monthKey(this.month), cashFlow: this.monthlyHistory() }));

  /** Promedio de entradas efectivas de los meses anteriores, para la línea del gráfico. */
  protected readonly cashAverages = computed(() => previousAverages({ month: monthKey(this.month), cashFlow: this.cashHistory() }));

  /** Categorías del gasto mensual con su parte del total, en el orden del backend (de mayor a menor). */
  protected readonly categoryShares = computed<CategoryShare[]>(() => {
    const categories = this.activeFigures()?.categories ?? [];
    const total = categories.reduce((sum, category) => sum + category.spent, 0);

    return categories.map((category) => ({ ...category, share: total > 0 ? category.spent / total : 0 }));
  });

  protected readonly visibleCategories = VISIBLE_CATEGORIES;

  /** Movimientos recientes agrupados por día, con «Hoy» y «Ayer» respecto a hoy en Colombia. */
  protected readonly days = computed(() => {
    const state = this.recentState();

    return state.status === 'ready' ? groupByDay(state.movements, this.today) : [];
  });

  protected readonly bars = computed<CashFlowBar[]>(() =>
    this.cashHistory().map((point) => ({
      label: formatDate(`${point.month}-01T00:00:00`, 'LLL', this.locale()),
      income: point.income,
      expenses: point.expenses,
    })),
  );

  /** Marcas cortas del eje (4 M, 4M); vacías cuando los montos están ocultos. */
  protected readonly formatTick = computed(() => {
    const hidden = this.amountsHidden();
    const format = new Intl.NumberFormat(this.locale(), { notation: 'compact', maximumFractionDigits: 1 });

    return (value: number): string => (hidden ? '' : format.format(value));
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => this.currency.set(params.get('currency')));

    effect(() => this.currencyFilter.setValue(this.activeCurrency(), { emitEvent: false }));

    // El selector refleja lo que pidió el usuario (o lo guardado), no el respaldo a fin de mes.
    effect(() => {
      const horizon = this.horizon();

      if (horizon) {
        this.horizonControl.setValue(horizon.requestedType, { emitEvent: false });
        this.horizonEndControl.setValue(horizon.requestedType === 'CustomDate' ? horizon.endDate : null, { emitEvent: false });
        this.incomeDayControl.setValue(horizon.expectedIncomeDay, { emitEvent: false });
      }
    });

    this.currencyFilter.valueChanges.pipe(takeUntilDestroyed()).subscribe((currency) => this.chooseCurrency(currency));
    this.horizonControl.valueChanges.pipe(takeUntilDestroyed()).subscribe((type) => this.chooseHorizon(type));
    this.horizonEndControl.valueChanges.pipe(takeUntilDestroyed()).subscribe((end) => {
      if (end && end >= this.today) {
        this.requestHorizon({ type: 'CustomDate', endDate: end });
      }
    });

    this.loadSummary();
    this.loadRecent();
    this.loadCushion();
    this.loadPending();
  }

  /** Pide el resumen de pendientes; también sirve de reintento. */
  protected loadPending(): void {
    this.pendingState.set({ status: 'loading' });
    this.getPendingSummary.execute().subscribe({
      next: (summary) => this.pendingState.set({ status: 'ready', summary }),
      error: (error: unknown) =>
        this.pendingState.set({
          status: 'error',
          message: error instanceof Error ? error.message : this.transloco.translate('errors.generic'),
        }),
    });
  }

  /** Pide el colchón; también sirve de reintento y de recarga tras guardar la hoja. */
  protected loadCushion(): void {
    this.cushionState.set({ status: 'loading' });
    this.getCushion.execute().subscribe({
      next: (cushion) => this.cushionState.set({ status: 'ready', cushion }),
      error: (error: unknown) =>
        this.cushionState.set({
          status: 'error',
          message: error instanceof Error ? error.message : this.transloco.translate('errors.generic'),
        }),
    });
  }

  protected openCushionSheet(): void {
    this.cushionSheetOpen.set(true);
  }

  protected onCushionSaved(): void {
    this.cushionSheetOpen.set(false);
    this.loadCushion();
    this.loadSummary();
  }

  /** Abre el detalle del gasto mensual, opcionalmente en un componente. */
  protected openExpenseSheet(component: ExpenseComponent | null = null): void {
    this.expenseSheetComponent.set(component);
    this.expenseSheetOpen.set(true);
  }

  /**
   * Pide las cifras del mes en curso con el horizonte elegido; también sirve de reintento tras un error. Si ya hay
   * cifras, se quedan a la vista mientras llegan las nuevas.
   */
  protected loadSummary(): void {
    this.summaryRequest?.unsubscribe();
    this.refreshError.set('');
    const keep = this.summaryState().status === 'ready';
    const request = this.horizonRequest();

    if (keep) {
      this.refreshing.set(true);
    } else {
      this.summaryState.set({ status: 'loading' });
    }

    this.summaryRequest = this.getMonthSummary.execute(this.month, request).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (summary) => {
        this.refreshing.set(false);
        this.summaryState.set({ status: 'ready', summary });

        if (request === null && summary.horizon) {
          this.savedHorizon.set(summary.horizon.requestedType);
        }
      },
      error: (error: unknown) => {
        this.refreshing.set(false);
        const message = error instanceof Error ? error.message : this.transloco.translate('errors.generic');
        if (keep) {
          this.refreshError.set(message);
        } else {
          this.summaryState.set({ status: 'error', message });
        }
      },
    });
  }

  /** Pide los últimos movimientos; también sirve de reintento tras un error. */
  protected loadRecent(): void {
    this.recentState.set({ status: 'loading' });
    this.getRecentMovements.execute().subscribe({
      next: (movements) => this.recentState.set({ status: 'ready', movements }),
      error: (error: unknown) =>
        this.recentState.set({
          status: 'error',
          message: error instanceof Error ? error.message : this.transloco.translate('errors.generic'),
        }),
    });
  }

  /** Guarda el día de ingreso (y conserva el horizonte guardado) y vuelve a pedir las cifras. */
  protected saveIncomeDay(): void {
    const day = this.incomeDayControl.value;

    if (day === null) {
      return;
    }

    const saved = this.savedHorizon();
    this.savePreferences({ expectedIncomeDay: day, financialHorizon: saved && saved !== 'CustomDate' ? saved : 'EndOfMonth' });
  }

  /** Guarda el horizonte que se ve como el predeterminado de la cuenta. */
  protected saveDefaultHorizon(): void {
    const horizon = this.horizon();

    if (this.refreshing() || this.refreshError() || !horizon || horizon.requestedType === 'CustomDate') {
      return;
    }

    this.savePreferences({ expectedIncomeDay: horizon.expectedIncomeDay, financialHorizon: horizon.requestedType });
  }

  /** Título de un movimiento sin descripción: su categoría, o el tipo si no tiene. */
  protected movementLabel(movement: RecentMovement): string {
    if (movement.isCardPayment) {
      return this.transloco.translate('dashboard.home.recent.cardPayment');
    }

    if (movement.isCardAdvance) {
      return this.transloco.translate('dashboard.home.recent.advance');
    }

    if (movement.taxNature) {
      return this.transloco.translate(`dashboard.home.recent.${movement.taxNature}`);
    }

    if (movement.isAdvanceFee) {
      return this.transloco.translate('dashboard.home.recent.advanceFee');
    }

    return movement.categoryName ?? this.transloco.translate(`dashboard.home.recent.${movement.kind}`);
  }

  /**
   * Línea secundaria: «Origen → Destino» en una transferencia (con sus cuotas si es un avance);
   * «Categoría · Cuenta» en los demás.
   */
  protected movementMeta(movement: RecentMovement): string {
    const installments =
      movement.installments > 1
        ? this.transloco.translate('dashboard.home.recent.installments', { count: movement.installments })
        : null;

    if (movement.kind === 'transfer') {
      const route = this.transloco.translate('dashboard.home.recent.route', {
        from: movement.fromAccountName ?? '',
        to: movement.toAccountName ?? '',
      });

      return [route, installments].filter(Boolean).join(' · ');
    }

    const account = movement.kind === 'income' ? movement.toAccountName : movement.fromAccountName;

    return [movement.categoryName, account, installments].filter(Boolean).join(' · ');
  }

  /** Nombre accesible del ícono de información de un indicador. */
  protected tooltipLabel(nameKey: string): string {
    return this.transloco.translate('dashboard.home.tooltips.open', { name: this.transloco.translate(nameKey) });
  }

  /** Lleva la moneda a la URL; la primera disponible no se escribe, como el mes actual. */
  private chooseCurrency(currency: string | null): void {
    const first = this.currencies()[0]?.currency ?? null;
    const value = currency === null || currency === first ? null : currency;

    void this.router.navigate([], { queryParams: { currency: value }, queryParamsHandling: 'merge' });
  }

  /** Cambia el horizonte solo en esta visita. La fecha personalizada empieza en el final del período que se ve. */
  private chooseHorizon(type: HorizonType): void {
    if (type === 'CustomDate') {
      const end = this.horizonEndControl.value ?? this.horizon()?.endDate ?? this.today;
      this.horizonEndControl.setValue(end, { emitEvent: false });
      this.requestHorizon({ type, endDate: end });
      return;
    }

    this.requestHorizon({ type });
  }

  private requestHorizon(request: HorizonRequest): void {
    this.saveState.set('idle');
    this.horizonRequest.set(request);
    this.loadSummary();
  }

  private savePreferences(preferences: { expectedIncomeDay: number | null; financialHorizon: Exclude<HorizonType, 'CustomDate'> }): void {
    this.saveState.set('saving');
    this.saveFinancialPreferences.execute(preferences).subscribe({
      next: (saved) => {
        this.saveState.set('saved');
        this.savedHorizon.set(saved.financialHorizon);
        this.loadSummary();
      },
      error: () => this.saveState.set('error'),
    });
  }

  /** Fecha del período: sin año si ambos extremos caen en el año de hoy. */
  private periodDate(date: string, other: string): string {
    const sameYear = date.slice(0, 4) === this.today.slice(0, 4) && other.slice(0, 4) === this.today.slice(0, 4);
    const pattern = this.isSpanish()
      ? sameYear
        ? "d 'de' MMMM"
        : "d 'de' MMMM 'de' y"
      : sameYear
        ? 'MMMM d'
        : 'MMMM d, y';

    return formatDate(`${date}T00:00:00`, pattern, this.locale());
  }

  /** Formatea un monto en la moneda activa del bloque principal, o lo enmascara. */
  protected heroMoney(value: number): string {
    const formatted = this.money(value, false, this.activeCurrency() ?? 'COP');

    // Signo menos tipográfico (−) en lugar del guion, que en el número grande se ve corto.
    return formatted.replace(/^-/, '−');
  }

  /** Monto corto en la moneda activa ($5,2 M), para la leyenda del promedio. */
  protected compactMoney(value: number): string {
    return this.money(value, true, this.activeCurrency() ?? 'COP');
  }

  /** Formatea un monto en la moneda del resumen, o lo enmascara si están ocultos. */
  protected money(value: number, compact = false, currencyCode?: string): string {
    if (this.amountsHidden()) {
      return MASK;
    }

    const currency = currencyCode ?? 'COP';

    if (compact) {
      const format = new Intl.NumberFormat(this.locale(), { style: 'currency', currency, currencyDisplay: 'narrowSymbol', notation: 'compact', maximumFractionDigits: 1 });
      return format.format(value);
    }

    // Los pesos no usan centavos; en otras monedas, si los hay, se muestran completos (899,50, no 899,5).
    const hasCents = currency !== 'COP' && !Number.isInteger(value);

    return formatCurrency(value, this.locale(), '$', currency, hasCents ? '1.2-2' : '1.0-0');
  }

  /** Monto de un movimiento con el símbolo de su moneda (US$ en dólares), igual que el listado de movimientos. */
  protected movementMoney(value: number, currency: string): string {
    if (this.amountsHidden()) {
      return MASK;
    }

    const hasCents = currency !== 'COP' && !Number.isInteger(value);

    return formatMoney(value, currency, this.locale(), hasCents ? '1.2-2' : '1.0-0');
  }

  /** Porcentaje con hasta un decimal en el idioma activo. */
  protected percent(value: number): string {
    return formatPercent(value, this.locale(), '1.0-1');
  }

  /** Fecha larga de un día: «viernes 17 de octubre» / «Friday, October 17». */
  protected longDate(date: string): string {
    const pattern = this.isSpanish() ? "EEEE d 'de' MMMM" : 'EEEE, MMMM d';

    return formatDate(`${date}T00:00:00`, pattern, this.locale());
  }

  /** Día y mes: «31 de octubre» / «October 31». */
  protected shortDate(date: string): string {
    const pattern = this.isSpanish() ? "d 'de' MMMM" : 'MMMM d';

    return formatDate(`${date}T00:00:00`, pattern, this.locale());
  }

  /** Mes de un extracto: «noviembre» / «November». */
  protected statementMonth(year: number, month: number): string {
    return formatDate(`${year}-${String(month).padStart(2, '0')}-01T00:00:00`, 'MMMM', this.locale());
  }

  /** Solo la primera letra en mayúscula («Sábado 17 de octubre»), a diferencia de `capitalize`. */
  protected capitalized(text: string): string {
    return text.charAt(0).toLocaleUpperCase(this.locale()) + text.slice(1);
  }

  private isSpanish(): boolean {
    return this.locale().startsWith('es');
  }

  protected toggleAmounts(): void {
    this.amountsHidden.update((hidden) => !hidden);
  }
}
