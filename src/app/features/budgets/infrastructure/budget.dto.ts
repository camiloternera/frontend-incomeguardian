/** Formas exactas en que las envía el backend. Nunca salen de esta capa. */

/** Una fila de `GET /api/v1/budgets/summary`. */
export interface BudgetRowDto {
  categoryId: number;
  categoryName: string;
  /** 2 Gasto (3 Transferencia solo en datos antiguos). */
  categoryTypeId: number;
  currency: string;
  /** Id de la moneda en el catálogo. */
  currencyId: number;
  budgetAmount: number;
  spentAmount: number;
  availableAmount: number;
  percentUsed: number | null;
  recurringAmount: number | null;
  source: string;
  /** Campos opcionales mientras el backend desplegado no los envíe. */
  monthAmount?: number | null;
  overrunAmount?: number | null;
  installmentsSpent?: number | null;
  scheduledAmount?: number | null;
  recognizedAmount?: number | null;
  estimatedInterest?: number | null;
  projectedSpent?: number | null;
  projectedAvailable?: number | null;
  installments?: BudgetInstallmentDto[] | null;
}

export interface BudgetInstallmentDto {
  transactionId: number;
  description: string | null;
  number: number;
  installments: number;
  accountId: number;
  accountName: string;
  purchaseDate: string;
  /** Fecha límite de pago, `YYYY-MM-DD`. */
  dueDate?: string | null;
  amount: number;
  isScheduled?: boolean | null;
}

export interface BudgetTotalDto {
  currencyId?: number | null;
  currency: string;
  budget: number;
  spent: number;
  available: number;
  installmentsSpent?: number | null;
  overrun?: number | null;
  projectedSpent?: number | null;
  projectedAvailable?: number | null;
  uncategorizedSpent?: number | null;
}

/** Respuesta de `GET /api/v1/budgets/summary?year=&month=`. */
export interface BudgetSummaryDto {
  year: number;
  month: number;
  isClosed: boolean;
  isFuture?: boolean | null;
  rows: BudgetRowDto[];
  totals: BudgetTotalDto[];
}

/** Respuesta de `GET /api/v1/budgets/projection?year=&month=&months=`. */
export interface BudgetProjectionDto {
  months: BudgetSummaryDto[];
}

/** Cuerpo de `PUT /api/v1/budgets/recurring`. */
export interface RecurringBudgetRequestDto {
  categoryId: number;
  currencyId: number;
  amount: number;
  fromYear: number;
  fromMonth: number;
}

/** Cuerpo de `PUT /api/v1/budgets/{year}/{month}`. */
export interface MonthBudgetRequestDto {
  categoryId: number;
  currencyId: number;
  amount: number;
}

/** Lo que este dominio lee de `GET /api/v1/categories`; ignora el resto de campos. */
export interface BudgetCategoryOptionDto {
  id: number;
  name: string;
  isActive: boolean;
  /** 1 Ingreso, 2 Gasto, 3 Transferencia. */
  transactionTypeId: number;
}

/** Lo que este dominio lee de `GET /api/v1/accounts`; ignora el resto de campos. */
export interface BudgetAccountDto {
  id: number;
  name: string;
  currency: string;
  kind?: string | null;
}

/** Lo que este dominio lee de un movimiento de `GET /api/v1/transactions`. */
export interface BudgetTransactionDto {
  id: number;
  amount: number;
  date: string;
  fromAccountId: number | null;
  description: string | null;
}

export interface BudgetTransactionPageDto {
  items: BudgetTransactionDto[];
  /** Total de movimientos que cumplen el filtro, en todas las páginas. */
  totalItems?: number | null;
}
