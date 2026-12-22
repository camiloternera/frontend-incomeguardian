import { BudgetMonth, compareMonths } from './budget';

/**
 * Presupuestos multidimensionales (fase 05.1). Conviven con los topes por categoría del modelo mensual
 * (`budget.ts`): un presupuesto se define por su alcance (qué movimientos mira) y su métrica (qué suma).
 */

/** Qué movimientos mira: todos, los de unas categorías o los de unas cuentas. */
export const BUDGET_PLAN_SCOPES = ['global', 'categories', 'accounts'] as const;
export type BudgetPlanScope = (typeof BUDGET_PLAN_SCOPES)[number];

/**
 * Qué suma:
 * - `monthlyExpenses`: gasto mensual reconocido (las compras a cuotas cuentan por la cuota del mes).
 * - `cardPurchases`: valor total de las compras nuevas con tarjeta en el mes.
 * - `newDebt`: compras nuevas con tarjeta más avances en efectivo.
 * - `debtObligations`: cuotas y costos financieros que vencen en el mes.
 */
export const BUDGET_PLAN_METRICS = ['monthlyExpenses', 'cardPurchases', 'newDebt', 'debtObligations'] as const;
export type BudgetPlanMetric = (typeof BUDGET_PLAN_METRICS)[number];

/** Nivel de alerta sobre el consumo (confirmado + programado) frente a los umbrales del presupuesto. */
export const BUDGET_ALERT_LEVELS = ['none', 'warning', 'critical', 'exceeded'] as const;
export type BudgetAlertLevel = (typeof BUDGET_ALERT_LEVELS)[number];

/** Componentes del desglose del consumo; `other` agrupa los que la app aún no conoce. */
export const BUDGET_BREAKDOWN_COMPONENTS = [
  'directExpenses',
  'installments',
  'interest',
  'fees',
  'taxes',
  'estimatedInterest',
  'purchases',
  'cashAdvances',
  'previousInstallments',
  'newInstallments',
  'advanceInstallments',
  'other',
] as const;
export type BudgetBreakdownComponent = (typeof BUDGET_BREAKDOWN_COMPONENTS)[number];

/**
 * Modalidad que ve la persona. Cada una equivale a un par (alcance, métrica):
 * - `global`: global × gasto mensual.
 * - `category`: categorías × gasto mensual, con una categoría.
 * - `categoryGroup`: categorías × gasto mensual, con dos o más.
 * - `account`: cuentas × gasto mensual.
 * - `cardPurchases`: global (todas las tarjetas) o cuentas (tarjetas elegidas) × compras con TC (o nueva deuda con avances).
 * - `debtObligations`: global o cuentas × obligaciones financieras.
 */
export const BUDGET_PLAN_KINDS = ['global', 'category', 'categoryGroup', 'account', 'cardPurchases', 'debtObligations'] as const;
export type BudgetPlanKind = (typeof BUDGET_PLAN_KINDS)[number];

/** Límites del formulario, iguales a los del backend. */
export const BUDGET_PLAN_NAME_MAX_LENGTH = 80;
export const BUDGET_PLAN_DEFAULT_WARNING = 70;
export const BUDGET_PLAN_DEFAULT_CRITICAL = 90;
export const BUDGET_PLAN_WARNING_MIN = 1;
export const BUDGET_PLAN_WARNING_MAX = 99;
/** Meses de la proyección de presupuestos. */
export const BUDGET_PLAN_PROJECTION_MONTHS = 6;

export interface BudgetPlanCategoryRef {
  id: number;
  name: string;
}

export interface BudgetPlanAccountRef {
  id: number;
  name: string;
  isCreditCard: boolean;
}

/** Definición de un presupuesto. */
export interface BudgetPlan {
  id: number;
  name: string;
  scope: BudgetPlanScope;
  metric: BudgetPlanMetric;
  currencyId: number;
  /** Código ISO 4217. */
  currency: string;
  amount: number;
  /** true: rige cada mes desde el inicio (hasta el final si lo hay); false: solo el mes inicial. */
  isRecurring: boolean;
  start: BudgetMonth;
  /** Último mes en que rige; null sin final. */
  end: BudgetMonth | null;
  categories: BudgetPlanCategoryRef[];
  accounts: BudgetPlanAccountRef[];
  alertsEnabled: boolean;
  warningPercent: number;
  criticalPercent: number;
  /** Cubre meses cerrados: solo se pueden cambiar el nombre, las alertas y el mes final. */
  isLocked: boolean;
  createdAt: string;
  updatedAt: string | null;
}

/** Una parte del consumo de un presupuesto en el mes. */
export interface BudgetBreakdownItem {
  component: BudgetBreakdownComponent;
  amount: number;
  /** Estimado (por ejemplo, intereses de extractos que aún no cortan): no está en el consumo. */
  isEstimated: boolean;
}

/** Cómo va un presupuesto en un mes. */
export interface BudgetPlanStatus {
  plan: BudgetPlan;
  year: number;
  month: number;
  limit: number;
  /** Confirmado + programado, sin estimaciones. */
  consumption: number;
  /** Límite menos consumo; negativo si se excedió. */
  remaining: number;
  /** MAX(0, consumo − límite). */
  overrun: number;
  /** Consumo sobre límite × 100, con un decimal; puede pasar de 100. */
  usagePercentage: number | null;
  /** Consumo más lo estimado. */
  projectedConsumption: number;
  projectedRemaining: number;
  projectedUsagePercentage: number | null;
  confirmedAmount: number;
  /** Cuotas que vencen en el mes cuyo extracto aún no corta. */
  scheduledAmount: number;
  /** Intereses estimados, no confirmados. */
  estimatedAmount: number;
  hasEstimates: boolean;
  /** Nivel sobre lo reconocido (consumo confirmado + programado). */
  alertLevel: BudgetAlertLevel;
  /** Nivel sobre el consumo más los intereses estimados (fase 06). */
  projectedAlertLevel: BudgetAlertLevel;
  /** Exceso si se confirman los intereses estimados: MAX(0, proyectado − límite). */
  projectedOverrun: number;
  /** Fase 07: hay cuotas con tasa desconocida; lo proyectado no incluye su interés. */
  projectionIncomplete: boolean;
  /** Solo obligaciones: saldo de extractos con fecha límite en el mes aún sin pagar. */
  pendingPayment: number | null;
  breakdown: BudgetBreakdownItem[];
}

/** Presupuestos que rigen en un mes. */
export interface BudgetPlanMonth {
  year: number;
  month: number;
  isClosed: boolean;
  isFuture: boolean;
  plans: BudgetPlanStatus[];
}

/** Proyección mes a mes: solo gasto mensual y obligaciones. */
export interface BudgetPlanProjection {
  months: BudgetPlanMonth[];
}

/** Umbral más alto alcanzado y aún no reconocido de un presupuesto en el mes. */
export interface BudgetPlanAlert {
  planId: number;
  name: string;
  metric: BudgetPlanMetric;
  currency: string;
  year: number;
  month: number;
  /** Porcentaje del umbral (por ejemplo 70, 90 o 100). */
  threshold: number;
  level: BudgetAlertLevel;
  usagePercentage: number | null;
  consumption: number;
  limit: number;
  overrun: number;
}

/** Lo que se envía al crear o editar un presupuesto. */
export interface BudgetPlanInput {
  name: string;
  scope: BudgetPlanScope;
  metric: BudgetPlanMetric;
  currencyId: number;
  amount: number;
  isRecurring: boolean;
  start: BudgetMonth;
  end: BudgetMonth | null;
  categoryIds: number[];
  accountIds: number[];
  alertsEnabled: boolean;
  warningPercent: number;
  criticalPercent: number;
}

/** Cuenta del usuario que se puede elegir en un presupuesto por cuenta o de tarjetas. */
export interface BudgetAccountOption {
  id: number;
  name: string;
  currency: string;
  isCreditCard: boolean;
  isActive: boolean;
}

/** Modalidad de un presupuesto según su alcance, métrica y cantidad de categorías. */
export function kindOf(plan: Pick<BudgetPlan, 'scope' | 'metric' | 'categories'>): BudgetPlanKind {
  switch (plan.metric) {
    case 'cardPurchases':
    case 'newDebt':
      return 'cardPurchases';
    case 'debtObligations':
      return 'debtObligations';
    default:
      if (plan.scope === 'categories') {
        return plan.categories.length > 1 ? 'categoryGroup' : 'category';
      }

      return plan.scope === 'accounts' ? 'account' : 'global';
  }
}

/**
 * Alcance y métrica de una modalidad. En las de tarjetas, sin tarjetas elegidas el presupuesto mira todas las
 * tarjetas de la moneda (alcance global).
 */
export function shapeOf(
  kind: BudgetPlanKind,
  options: { includeAdvances: boolean; accountCount: number },
): { scope: BudgetPlanScope; metric: BudgetPlanMetric } {
  switch (kind) {
    case 'global':
      return { scope: 'global', metric: 'monthlyExpenses' };
    case 'category':
    case 'categoryGroup':
      return { scope: 'categories', metric: 'monthlyExpenses' };
    case 'account':
      return { scope: 'accounts', metric: 'monthlyExpenses' };
    case 'cardPurchases':
      return { scope: options.accountCount > 0 ? 'accounts' : 'global', metric: options.includeAdvances ? 'newDebt' : 'cardPurchases' };
    case 'debtObligations':
      return { scope: options.accountCount > 0 ? 'accounts' : 'global', metric: 'debtObligations' };
  }
}

/** Las métricas que solo miran tarjetas de crédito. */
export function isCardMetric(metric: BudgetPlanMetric): boolean {
  return metric !== 'monthlyExpenses';
}

/** Combinación de alcance y métrica que acepta el backend. */
export function isValidShape(scope: BudgetPlanScope, metric: BudgetPlanMetric): boolean {
  return metric === 'monthlyExpenses' || scope !== 'categories';
}

/** Métricas que entran en la proyección mes a mes. */
export function isProjectedMetric(metric: BudgetPlanMetric): boolean {
  return metric === 'monthlyExpenses' || metric === 'debtObligations';
}

/** Umbrales válidos: advertencia entre 1 y 99, y crítico mayor que la advertencia y menor que 100. */
export function alertThresholdsValid(warning: number, critical: number): boolean {
  return (
    Number.isInteger(warning) &&
    Number.isInteger(critical) &&
    warning >= BUDGET_PLAN_WARNING_MIN &&
    warning <= BUDGET_PLAN_WARNING_MAX &&
    critical > warning &&
    critical < 100
  );
}

/** El mes final, si lo hay, no puede ser anterior al inicial. */
export function periodValid(start: BudgetMonth, end: BudgetMonth | null): boolean {
  return end === null || compareMonths(end, start) >= 0;
}

/** Ancho de la barra (0 a 100): el porcentaje real puede pasar de 100, la barra no. */
export function barWidth(percentage: number | null): number {
  return percentage === null || !Number.isFinite(percentage) ? 0 : Math.min(100, Math.max(0, percentage));
}

/** Nivel de alerta más grave primero, para ordenar avisos. */
export function alertSeverity(level: BudgetAlertLevel): number {
  return BUDGET_ALERT_LEVELS.indexOf(level);
}

/**
 * Indica si las estimaciones empeoran el nivel: la advertencia por estimación se muestra aparte del exceso
 * reconocido, porque depende de intereses que el banco aún no confirma.
 */
export function hasEstimateWarning(status: Pick<BudgetPlanStatus, 'alertLevel' | 'projectedAlertLevel'>): boolean {
  return alertSeverity(status.projectedAlertLevel) > alertSeverity(status.alertLevel);
}
