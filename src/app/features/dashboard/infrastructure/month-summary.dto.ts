/** Un mes del historial de ingreso, gasto mensual y flujo de caja. */
export interface MonthFlowDto {
  year: number;
  month: number;
  income: number;
  spent: number;
  flowIncome?: number | null;
  outflow?: number | null;
  inflow?: number | null;
}

/** Gasto de una categoría en el mes. */
export interface CategorySpentDto {
  /** `null` en el grupo de gastos sin categoría. */
  categoryId: number | null;
  name: string;
  type: string;
  spent: number;
}

export interface ExpenseBreakdownDto {
  direct: number;
  installmentPrincipal: number;
  interest: number;
  fees: number;
  taxes: number;
  total: number;
  estimatedInterest: number;
}

export interface PendingObligationDto {
  source: string;
  accountId: number;
  accountName: string;
  statementYear: number;
  statementMonth: number;
  dueDate: string;
  amount: number;
  estimatedInterest: number;
  isOverdue: boolean;
}

export interface CashFlowDto {
  income: number;
  expenses: number;
  cardPayments: number;
  toCushion: number;
  fromCushion: number;
  cardAdvances: number;
  taxes?: number | null;
  taxRefunds?: number | null;
  outflow: number;
  net: number;
  inflow: number;
}

export interface HorizonDto {
  type: string;
  requestedType: string;
  startDate: string;
  endDate: string;
  isFallback: boolean;
  expectedIncomeDay?: number | null;
  nextIncomeDate?: string | null;
  /** Fase 10: `recurring` o `expectedIncomeDay`. */
  nextIncomeSource?: string | null;
  /** Fase 10.1: ingreso sin confirmar que detiene el horizonte y hasta dónde mira `dueAfterHorizon`. */
  awaitedIncomeDate?: string | null;
  lookAheadEndDate?: string | null;
  /** Fase 10: ingresos recurrentes del horizonte que siguen pendientes. */
  pendingIncomes?: PendingIncomeDto[] | null;
}

export interface PendingIncomeDto {
  occurrenceId: number;
  name: string;
  expectedDate: string;
  amount: number | null;
  currencyId: number;
  currency: string;
  isOverdue: boolean;
}

/** Fase 10: `DtoExitRecurringProjection`. */
export interface RecurringProjectionDto {
  expectedIncome: number;
  expectedIncomeCount: number;
  overdueIncome: number;
  overdueIncomeCount: number;
  knownObligations: number;
  knownObligationCount: number;
  expectedExpenses: number;
  expectedExpenseCount: number;
  unknownAmountCount: number;
  excludedCount: number;
  availableAfterObligations: number | null;
  availableAfterExpected: number | null;
}

/**
 * Cifras de una moneda en `GET /api/v1/dashboard/summary`. Por compatibilidad, `spent` es el gasto mensual,
 * `cash` el saldo operativo y `available` el disponible para gastar.
 */
export interface CurrencyMonthDto {
  currency: string;
  income: number;
  incomePayments: number;
  spent: number;
  committed: number;
  available?: number | null;
  cash?: number | null;
  balance?: number | null;
  economicExpenses?: number | null;
  economicResult?: number | null;
  cushionBalance?: number | null;
  totalDebt?: number | null;
  /** Fase 06: parte de la deuda que es interés estimado de extractos cortados. */
  totalDebtEstimated?: number | null;
  /** Fase 06: el disponible depende de intereses estimados. */
  availableIsEstimated?: boolean | null;
  /** Fase 07: compras con proyección incompleta (tasa desconocida). */
  incompleteProjections?: number | null;
  /** Fase 10.1: lo que vence después del horizonte detenido. */
  dueAfterHorizon?: number | null;
  voluntaryReserves?: number | null;
  committedEstimated?: number | null;
  expenseBreakdown?: ExpenseBreakdownDto | null;
  obligations?: PendingObligationDto[] | null;
  flow?: CashFlowDto | null;
  history?: MonthFlowDto[] | null;
  categories?: CategorySpentDto[] | null;
  /** Fase 10: proyección de recurrentes; nula si no hay ocurrencias. */
  recurring?: RecurringProjectionDto | null;
}

/** Respuesta de `GET /api/v1/dashboard/summary?year&month&horizon&horizonEnd`. */
export interface MonthSummaryDto {
  year: number;
  month: number;
  today?: string | null;
  horizon?: HorizonDto | null;
  currencies?: CurrencyMonthDto[] | null;
  /** Ingresos y gastos del mes sin categoría; ausente en backends anteriores a la fase 03. */
  uncategorized?: number | null;
}

export interface MonthlyExpenseItemDto {
  component: string;
  /** null en el interés de extracto confirmado sin distribuir entre compras. */
  transactionId: number | null;
  installmentNumber?: number | null;
  installmentCount: number;
  date: string;
  recognitionDate: string;
  description?: string | null;
  categoryId?: number | null;
  categoryName: string;
  accountName: string;
  amount: number;
  isEstimated: boolean;
}

/** Respuesta de `GET /api/v1/dashboard/monthly-expenses?year&month&currency`. */
export interface MonthlyExpensesDto {
  year: number;
  month: number;
  currencies?: { currencyId: number; currency: string; breakdown: ExpenseBreakdownDto; items?: MonthlyExpenseItemDto[] | null }[] | null;
}

/** Cuerpo y respuesta de `PUT /api/v1/User/preferences/financial`. */
export interface FinancialPreferencesDto {
  expectedIncomeDay: number | null;
  financialHorizon: string;
}
