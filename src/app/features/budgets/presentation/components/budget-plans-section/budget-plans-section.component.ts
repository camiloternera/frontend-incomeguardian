import { formatNumber } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucideLock, LucidePlus, LucideRepeat, LucideTriangleAlert, LucideX } from '@lucide/angular';
import { Subscription, catchError, map, of, switchMap } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { ThemeService } from '@core/theme/theme.service';
import { injectPeriodChanges } from '@features/periods';
import { InfoTooltipComponent } from '@shared/ui/info-tooltip/info-tooltip.component';
import {
  AcknowledgeBudgetPlanAlertUseCase,
  GetBudgetPlanMonthUseCase,
  GetBudgetPlanProjectionUseCase,
  ListBudgetPlanAlertsUseCase,
} from '../../../application/budget-plan-use-cases';
import { BudgetMonth, formatMonthKey } from '../../../domain/budget';
import {
  BUDGET_PLAN_PROJECTION_MONTHS,
  BudgetAlertLevel,
  BudgetPlan,
  BudgetPlanAlert,
  BudgetPlanKind,
  BudgetPlanMonth,
  BudgetPlanStatus,
  barWidth,
  hasEstimateWarning,
  isCardMetric,
  kindOf,
} from '../../../domain/budget-plan';
import { BudgetError } from '../../../domain/budget-error';
import { formatMoney, monthInSentence, monthLabel } from '../../budget-format';
import { BudgetWorkspace } from '../../budget-workspace';

/** Texto traducible: clave y parámetros. */
interface Copy {
  key: string;
  params?: Record<string, unknown>;
}

/** Una parte del consumo ya formateada. */
interface BreakdownView {
  key: string;
  label: string;
  amount: string;
  isEstimated: boolean;
}

/** Un presupuesto del mes con todo lo que pinta la tarjeta ya resuelto. */
export interface PlanCardView {
  id: number;
  name: string;
  kind: BudgetPlanKind;
  /** Nuevas compras con TC que también cuenta avances (métrica `newDebt`). */
  includesAdvances: boolean;
  /** Clave del texto de ayuda de la modalidad. */
  helpKey: string;
  /** Qué mira: categorías, cuentas o «todo». */
  scopeText: string;
  currency: string;
  recurrence: Copy;
  limit: string;
  consumption: string;
  remaining: string;
  remainingNegative: boolean;
  overrun: string | null;
  /**
   * Advertencia por estimación: si se confirman los intereses estimados el nivel empeora. No es exceso reconocido.
   * `overrun` es el exceso proyectado, si lo hay.
   */
  estimateWarning: { level: BudgetAlertLevel; overrun: string | null } | null;
  /** Porcentaje real con un decimal («112,5 %»); null sin límite. */
  percent: string | null;
  bar: number;
  level: BudgetAlertLevel;
  /** Con estimaciones: consumo y restante proyectados, marcados como estimados. */
  projected: { consumption: string; remaining: string; negative: boolean; estimated: string } | null;
  scheduled: string | null;
  /** Solo obligaciones: lo que falta pagar de los extractos del mes (no es consumo). */
  pendingPayment: string | null;
  /** Fase 07: alguna cuota tiene tasa desconocida y su interés no está en lo proyectado. */
  projectionIncomplete: boolean;
  breakdown: BreakdownView[];
  isLocked: boolean;
}

/** Una fila de la proyección: un mes de un presupuesto. */
interface ProjectionRowView {
  key: string;
  month: string;
  limit: string;
  projected: string;
  remaining: string;
  negative: boolean;
  /** El proyectado incluye intereses estimados. */
  estimated: boolean;
}

interface ProjectionPlanView {
  id: number;
  name: string;
  kindKey: string;
  rows: ProjectionRowView[];
}

/** Una alerta pendiente ya formateada. */
interface AlertView {
  key: string;
  alert: BudgetPlanAlert;
  copy: Copy;
}

type MonthState =
  | { status: 'loading' }
  | { status: 'ready'; month: BudgetPlanMonth }
  | { status: 'error'; message: string };

type ProjectionState =
  | { status: 'closed' }
  | { status: 'loading' }
  | { status: 'ready'; plans: ProjectionPlanView[] }
  | { status: 'error'; message: string };

/**
 * «Mis presupuestos»: los presupuestos multidimensionales que rigen en el mes visible (global, por categoría,
 * grupo, por cuenta, nuevas compras con TC y obligaciones), sus alertas pendientes y la proyección de los
 * próximos meses. Lee el mes de `BudgetWorkspace` y se recarga cuando el panel guarda o elimina.
 */
@Component({
  selector: 'app-budget-plans-section',
  imports: [RouterLink, TranslocoDirective, InfoTooltipComponent, LucideLock, LucidePlus, LucideRepeat, LucideTriangleAlert, LucideX],
  templateUrl: './budget-plans-section.component.html',
  host: { class: 'block' },
})
export class BudgetPlansSectionComponent {
  private readonly getMonth = inject(GetBudgetPlanMonthUseCase);
  private readonly getProjection = inject(GetBudgetPlanProjectionUseCase);
  private readonly listAlerts = inject(ListBudgetPlanAlertsUseCase);
  private readonly acknowledgeAlert = inject(AcknowledgeBudgetPlanAlertUseCase);
  private readonly workspace = inject(BudgetWorkspace);
  private readonly transloco = inject(TranslocoService);

  /** Mes y moneda de la URL, para que el panel los conserve. */
  readonly monthQuery = input<Record<string, string>>({});

  protected readonly theme = inject(ThemeService).theme;
  protected readonly locale = inject(LanguageService).language;
  protected readonly selectedPlanId = this.workspace.selectedPlanId;
  protected readonly projectionMonths = BUDGET_PLAN_PROJECTION_MONTHS;

  protected readonly state = signal<MonthState>({ status: 'loading' });
  protected readonly alerts = signal<BudgetPlanAlert[]>([]);
  /** Alerta que se está descartando, para deshabilitar su botón. */
  protected readonly acknowledging = signal<number | null>(null);
  protected readonly projection = signal<ProjectionState>({ status: 'closed' });

  /** Espera a que el scope `budgets` cargue para armar textos con `translate()`. */
  private readonly lang = toSignal(
    this.transloco.langChanges$.pipe(
      switchMap((lang) => this.transloco.selectTranslation(`budgets/${lang}`).pipe(map(() => lang))),
    ),
  );

  /** En un mes cerrado no se crean presupuestos que empiecen en él. */
  protected readonly canCreate = computed(() => {
    const state = this.state();

    return state.status === 'ready' && !state.month.isClosed;
  });

  protected readonly cards = computed<PlanCardView[]>(() => {
    const state = this.state();
    this.lang();

    return state.status === 'ready' ? state.month.plans.map((status) => this.toCard(status)) : [];
  });

  protected readonly alertViews = computed<AlertView[]>(() => {
    this.lang();
    const locale = this.locale();

    return this.alerts().map((alert) => {
      const money = (amount: number) => formatMoney(amount, alert.currency, locale);
      const params = {
        name: alert.name,
        threshold: alert.threshold,
        percent: percentText(alert.usagePercentage, locale) ?? '—',
        consumption: money(alert.consumption),
        limit: money(alert.limit),
        overrun: money(alert.overrun),
      };

      return {
        key: `${alert.planId}-${alert.threshold}`,
        alert,
        copy: { key: alert.level === 'exceeded' && alert.overrun > 0 ? 'budgets.plans.alerts.exceeded' : 'budgets.plans.alerts.reached', params },
      };
    });
  });

  private request: Subscription | null = null;
  private projectionRequest: Subscription | null = null;

  constructor() {
    // El mes visible lo decide la página; al cambiar se vuelve a pedir todo.
    effect(() => {
      const month = this.workspace.month();
      untracked(() => this.load(month, false));
    });

    this.workspace.changed$.pipe(takeUntilDestroyed()).subscribe(() => this.load(this.workspace.month(), true));
    injectPeriodChanges()
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.load(this.workspace.month(), true));
  }

  protected retry(): void {
    this.load(this.workspace.month(), false);
  }

  /** Descarta la alerta: el backend la reconoce para no volver a mostrar ese umbral del mes. */
  protected dismissAlert(alert: BudgetPlanAlert): void {
    this.acknowledging.set(alert.planId);
    this.acknowledgeAlert.execute(alert).subscribe({
      next: () => {
        this.acknowledging.set(null);
        this.alerts.update((items) => items.filter((item) => item.planId !== alert.planId));
      },
      // Si no se pudo reconocer, la alerta sigue visible para intentarlo de nuevo.
      error: () => this.acknowledging.set(null),
    });
  }

  protected toggleProjection(): void {
    if (this.projection().status === 'closed') {
      this.loadProjection();
    } else {
      this.projectionRequest?.unsubscribe();
      this.projection.set({ status: 'closed' });
    }
  }

  protected retryProjection(): void {
    this.loadProjection();
  }

  /** Nombre accesible de un ícono de ayuda: «Qué significa {nombre}». */
  protected tooltipLabel(name: string): string {
    return this.transloco.translate('budgets.tooltips.open', { name });
  }

  private load(month: BudgetMonth, keep: boolean): void {
    if (!keep) {
      this.state.set({ status: 'loading' });
    }

    this.request?.unsubscribe();

    if (this.projection().status !== 'closed') {
      this.loadProjection();
    }

    this.request = this.getMonth.execute(month).subscribe({
      next: (result) => this.state.set({ status: 'ready', month: result }),
      error: (error: unknown) => this.state.set({ status: 'error', message: this.messageOf(error) }),
    });

    // Las alertas son un aviso adicional: si fallan, no se muestra nada.
    this.listAlerts
      .execute(month)
      .pipe(catchError(() => of<BudgetPlanAlert[]>([])))
      .subscribe((alerts) => this.alerts.set(alerts));
  }

  private loadProjection(): void {
    this.projection.set({ status: 'loading' });
    this.projectionRequest?.unsubscribe();
    this.projectionRequest = this.getProjection.execute(this.workspace.month(), this.projectionMonths).subscribe({
      next: ({ months }) => this.projection.set({ status: 'ready', plans: this.toProjection(months) }),
      error: (error: unknown) => this.projection.set({ status: 'error', message: this.messageOf(error) }),
    });
  }

  /** Agrupa la proyección por presupuesto: una tabla con un mes por fila. */
  private toProjection(months: BudgetPlanMonth[]): ProjectionPlanView[] {
    const locale = this.locale();
    const byPlan = new Map<number, ProjectionPlanView>();

    for (const month of months) {
      for (const status of month.plans) {
        const money = (amount: number) => formatMoney(amount, status.plan.currency, locale);
        let view = byPlan.get(status.plan.id);

        if (!view) {
          view = { id: status.plan.id, name: status.plan.name, kindKey: kindKeyOf(status.plan), rows: [] };
          byPlan.set(status.plan.id, view);
        }

        view.rows.push({
          key: formatMonthKey(month),
          month: monthLabel(month, locale),
          limit: money(status.limit),
          projected: money(status.projectedConsumption),
          remaining: money(status.projectedRemaining),
          negative: status.projectedRemaining < 0,
          estimated: status.hasEstimates,
        });
      }
    }

    return [...byPlan.values()];
  }

  private toCard(status: BudgetPlanStatus): PlanCardView {
    const locale = this.locale();
    const { plan } = status;
    const money = (amount: number) => formatMoney(amount, plan.currency, locale);
    const kind = kindOf(plan);

    return {
      id: plan.id,
      name: plan.name,
      kind,
      includesAdvances: plan.metric === 'newDebt',
      helpKey: plan.metric === 'newDebt' ? 'budgets.plans.help.newDebt' : `budgets.plans.help.${kind}`,
      scopeText: this.scopeText(plan),
      currency: plan.currency,
      recurrence: this.recurrence(plan),
      limit: money(status.limit),
      consumption: money(status.consumption),
      remaining: money(status.remaining),
      remainingNegative: status.remaining < 0,
      overrun: status.overrun > 0 ? money(status.overrun) : null,
      percent: percentText(status.usagePercentage, locale),
      bar: barWidth(status.usagePercentage),
      level: status.alertLevel,
      estimateWarning: hasEstimateWarning(status)
        ? {
            level: status.projectedAlertLevel,
            overrun: status.projectedOverrun > status.overrun ? money(status.projectedOverrun) : null,
          }
        : null,
      projected: status.hasEstimates
        ? {
            consumption: money(status.projectedConsumption),
            remaining: money(status.projectedRemaining),
            negative: status.projectedRemaining < 0,
            estimated: money(status.estimatedAmount),
          }
        : null,
      scheduled: status.scheduledAmount > 0 ? money(status.scheduledAmount) : null,
      projectionIncomplete: status.projectionIncomplete,
      pendingPayment:
        plan.metric === 'debtObligations' && status.pendingPayment !== null ? money(status.pendingPayment) : null,
      breakdown: status.breakdown.map((item, index) => ({
        key: `${item.component}-${index}`,
        label: this.transloco.translate(`budgets.plans.breakdown.${item.component}`),
        amount: money(item.amount),
        isEstimated: item.isEstimated,
      })),
      isLocked: plan.isLocked,
    };
  }

  /** «Alimentación, Arriendo», «Nu, Bancolombia», «Todo el gasto del mes» o «Todas tus tarjetas en COP». */
  private scopeText(plan: BudgetPlan): string {
    if (plan.scope === 'categories') {
      return plan.categories.map((item) => item.name).join(', ');
    }

    if (plan.scope === 'accounts') {
      return plan.accounts.map((item) => item.name).join(', ');
    }

    return isCardMetric(plan.metric)
      ? this.transloco.translate('budgets.plans.scope.allCards', { currency: plan.currency })
      : this.transloco.translate('budgets.plans.scope.allSpending');
  }

  private recurrence(plan: BudgetPlan): Copy {
    const locale = this.locale();

    if (!plan.isRecurring) {
      return { key: 'budgets.plans.recurrence.once', params: { month: monthInSentence(plan.start, locale) } };
    }

    return plan.end
      ? { key: 'budgets.plans.recurrence.until', params: { month: monthInSentence(plan.end, locale) } }
      : { key: 'budgets.plans.recurrence.every' };
  }

  private messageOf(error: unknown): string {
    return error instanceof BudgetError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}

/** Clave del nombre de la modalidad; nuevas compras con avances tiene su propio nombre. */
export function kindKeyOf(plan: Pick<BudgetPlan, 'scope' | 'metric' | 'categories'>): string {
  return plan.metric === 'newDebt' ? 'budgets.plans.kind.newDebt' : `budgets.plans.kind.${kindOf(plan)}`;
}

/** «112,5 %» con un decimal como máximo; null sin porcentaje. */
function percentText(value: number | null, locale: string): string | null {
  return value === null ? null : `${formatNumber(value, locale, '1.0-1')} %`;
}
