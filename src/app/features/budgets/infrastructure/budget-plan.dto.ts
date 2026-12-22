/** Formas exactas en que el backend envía y recibe los presupuestos de `/api/v1/budget-plans`. Nunca salen de esta capa. */

export interface BudgetPlanCategoryDto {
  id: number;
  name: string;
}

export interface BudgetPlanAccountDto {
  id: number;
  name: string;
  isCreditCard?: boolean | null;
}

export interface BudgetPlanDto {
  id: number;
  name: string;
  /** `global`, `categories` o `accounts`. */
  scope: string;
  /** `monthlyExpenses`, `cardPurchases`, `newDebt` o `debtObligations`. */
  metric: string;
  currencyId: number;
  currency: string;
  amount: number;
  isRecurring: boolean;
  startYear: number;
  startMonth: number;
  endYear?: number | null;
  endMonth?: number | null;
  categories?: BudgetPlanCategoryDto[] | null;
  accounts?: BudgetPlanAccountDto[] | null;
  alertsEnabled?: boolean | null;
  warningPercent?: number | null;
  criticalPercent?: number | null;
  isLocked?: boolean | null;
  createdAt: string;
  updatedAt?: string | null;
}

export interface BudgetBreakdownItemDto {
  component: string;
  amount: number;
  isEstimated?: boolean | null;
}

export interface BudgetPlanStatusDto {
  plan: BudgetPlanDto;
  year: number;
  month: number;
  limit: number;
  consumption: number;
  remaining: number;
  overrun?: number | null;
  usagePercentage: number | null;
  projectedConsumption?: number | null;
  projectedRemaining?: number | null;
  projectedUsagePercentage?: number | null;
  confirmedAmount?: number | null;
  scheduledAmount?: number | null;
  estimatedAmount?: number | null;
  hasEstimates?: boolean | null;
  /** `none`, `warning`, `critical` o `exceeded`. */
  alertLevel?: string | null;
  /** Fase 06: nivel sobre consumo + intereses estimados. */
  projectedAlertLevel?: string | null;
  /** Fase 06: exceso si se confirman las estimaciones. */
  projectedOverrun?: number | null;
  /** Fase 07: hay cuotas con tasa desconocida. */
  projectionIncomplete?: boolean | null;
  pendingPayment?: number | null;
  breakdown?: BudgetBreakdownItemDto[] | null;
}

/** Respuesta de `GET /budget-plans?year=&month=` y cada mes de la proyección. */
export interface BudgetPlanMonthDto {
  year: number;
  month: number;
  isClosed?: boolean | null;
  isFuture?: boolean | null;
  plans?: BudgetPlanStatusDto[] | null;
}

/** Respuesta de `GET /budget-plans/projection`. */
export interface BudgetPlanProjectionDto {
  months?: BudgetPlanMonthDto[] | null;
}

/** Un elemento de `GET /budget-plans/alerts`. */
export interface BudgetPlanAlertDto {
  planId: number;
  name: string;
  metric: string;
  currency: string;
  year: number;
  month: number;
  threshold: number;
  level: string;
  usagePercentage: number | null;
  consumption: number;
  limit: number;
  overrun?: number | null;
}

/** Cuerpo de `POST /budget-plans` y `PUT /budget-plans/{id}`. */
export interface BudgetPlanRequestDto {
  name: string;
  scope: string;
  metric: string;
  currencyId: number;
  amount: number;
  isRecurring: boolean;
  startYear: number;
  startMonth: number;
  endYear: number | null;
  endMonth: number | null;
  categoryIds: number[];
  accountIds: number[];
  alertsEnabled: boolean;
  warningPercent: number;
  criticalPercent: number;
}

/** Cuerpo de `POST /budget-plans/{id}/alerts/acknowledge`. */
export interface BudgetPlanAckRequestDto {
  year: number;
  month: number;
  threshold: number;
}

/** Lo que este dominio lee de `GET /api/v1/accounts` para elegir cuentas en un presupuesto. */
export interface BudgetPlanAccountOptionDto {
  id: number;
  name: string;
  currency: string;
  /** `standard` o `credit_card`. */
  kind?: string | null;
  isActive?: boolean | null;
}
