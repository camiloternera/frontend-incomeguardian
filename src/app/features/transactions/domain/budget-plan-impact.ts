/**
 * Aviso informativo del impacto de un movimiento en los presupuestos del usuario (fase 05.1). Vive en este
 * dominio porque un dominio no importa de otro: consulta `POST /budget-plans/impact`. Nunca bloquea el guardado.
 */

/** Qué suma el presupuesto afectado. */
export const BUDGET_PLAN_IMPACT_METRICS = ['monthlyExpenses', 'cardPurchases', 'newDebt', 'debtObligations'] as const;
export type BudgetPlanImpactMetric = (typeof BUDGET_PLAN_IMPACT_METRICS)[number];

/** Nivel de alerta del presupuesto antes y después del movimiento. */
export const BUDGET_PLAN_IMPACT_LEVELS = ['none', 'warning', 'critical', 'exceeded'] as const;
export type BudgetPlanImpactLevel = (typeof BUDGET_PLAN_IMPACT_LEVELS)[number];

/** El movimiento que se está escribiendo: un gasto (o compra con tarjeta) o un avance. */
export interface BudgetPlanImpactRequest {
  type: 'expense' | 'transfer';
  fromAccountId: number;
  toAccountId: number | null;
  categoryId: number | null;
  amount: number;
  /** ISO 8601 en UTC; null = ahora. */
  date: string | null;
  installments: number | null;
  annualInterestRate: number | null;
  /** Al editar: el consumo actual no incluye ese movimiento. */
  excludeTransactionId: number | null;
}

/** Lo que el movimiento suma a un presupuesto en un mes. */
export interface BudgetPlanImpactItem {
  planId: number;
  name: string;
  metric: BudgetPlanImpactMetric;
  currency: string;
  year: number;
  month: number;
  /** Fecha límite de la cuota (`YYYY-MM-DD`); null fuera de una compra a cuotas. */
  dueDate: string | null;
  limit: number;
  currentConsumption: number;
  added: number;
  projectedConsumption: number;
  /** Límite menos consumo proyectado; negativo si se excede. */
  remaining: number;
  usagePercentage: number | null;
  overrun: number;
  /** Exceso que causa este movimiento (0 si no lo excede o ya estaba excedido). */
  exceedsBy: number;
  alertLevelBefore: BudgetPlanImpactLevel;
  alertLevelAfter: BudgetPlanImpactLevel;
  /** Lo sumado incluye intereses estimados. */
  isEstimated: boolean;
}
