/** Formas exactas en que las envía el backend. Nunca salen de esta capa. */
export interface TransactionDto {
  id: number;
  type: string;
  amount: number;
  date: string;
  fromAccountId: number | null;
  toAccountId: number | null;
  categoryId: number | null;
  description: string | null;
  /** Campos de multimoneda: opcionales mientras el backend desplegado no los envíe. */
  fromCurrency?: string | null;
  toCurrency?: string | null;
  destinationAmount?: number | null;
  exchangeRate?: number | null;
  exchangeRateDate?: string | null;
  /** Campos de cuotas: opcionales mientras el backend desplegado no los envíe. */
  installments?: number | null;
  annualInterestRate?: number | null;
  installmentAmount?: number | null;
  schedule?: InstallmentScheduleItemDto[] | null;
  /** Si se puede editar o eliminar; opcional mientras el backend desplegado no lo envíe. */
  canModify?: boolean | null;
  /** Campos de avances: opcionales mientras el backend desplegado no los envíe. */
  isCardAdvance?: boolean | null;
  advanceFee?: number | null;
  feeTransactionId?: number | null;
  parentTransactionId?: number | null;
  /** Fase 07; opcionales mientras el backend desplegado no los envíe. */
  financing?: FinancingDto | null;
  isPreexistingDebt?: boolean | null;
  hasPrepayments?: boolean | null;
  /** Fase 09; opcionales mientras el backend desplegado no los envíe. */
  taxNature?: string | null;
  gmfChargeTransactionId?: number | null;
  gmfConfirmedAmount?: number | null;
}

/** Condiciones financieras (fase 07). */
export interface FinancingDto {
  rateKind: string | null;
  rateSource: string | null;
  rateType: string | null;
  amortizationMethod: string | null;
  promotion: string | null;
  promotionInstallments: number | null;
  promotionAnnualRate: number | null;
  projectionIncomplete: boolean;
  scheduleStatus: string;
}

/** Campos de la financiación que aceptan el registro, la edición, la vista previa y el impacto en presupuestos (fase 07). */
export interface FinancingRequestFieldsDto {
  rateKind?: string;
  rateSource?: string;
  rateType?: string;
  amortizationMethod?: string;
  promotion?: { kind: string; installments?: number; annualInterestRate?: number };
}

/** Respuesta de `GET /accounts/{id}/interest-rates/reference`. */
export interface CardReferenceRateDto {
  accountId: number;
  date: string;
  rate: { annualRate: number } | null;
  defaultAmortizationMethod: string;
}

export interface InstallmentScheduleItemDto {
  number: number;
  year: number;
  month: number;
  statementDate: string;
  principal: number;
  interest: number;
  amount: number;
  /** Fase 06, solo en el detalle del movimiento. */
  id?: number | null;
  billedInterest?: number | null;
  interestStatus?: string | null;
  paymentDay?: number | null;
  /** Fase 07. */
  annualRate?: number | null;
  rateUnknown?: boolean | null;
}

/** Cuerpo de `POST /api/v1/transactions/installments/preview`. */
export interface InstallmentPreviewRequestDto extends FinancingRequestFieldsDto {
  fromAccountId: number;
  amount: number;
  date: string;
  installments: number;
  annualInterestRate?: number;
  categoryId?: number;
  /** Solo al simular un avance; sin él, a 1 cuota el plan sale sin interés. */
  isAdvance?: boolean;
}

export interface BudgetImpactDto {
  year: number;
  month: number;
  dueDate: string;
  installmentNumber: number;
  categoryId: number;
  currencyId: number;
  currency: string;
  budgetAmount?: number | null;
  currentSpent: number;
  installmentAmount: number;
  projectedSpent: number;
  projectedAvailable?: number | null;
  percentUsed?: number | null;
  overrun?: number | null;
}

/** Respuesta de `POST /api/v1/transactions/installments/preview`. */
export interface InstallmentPreviewDto {
  installmentAmount: number;
  totalInterest: number;
  totalAmount: number;
  /** Fase 06; opcionales mientras el backend desplegado no los envíe. */
  principal?: number | null;
  estimatedInterest?: number | null;
  projectedTotal?: number | null;
  interestIsEstimated?: boolean | null;
  withoutInterest?: boolean | null;
  schedule: InstallmentScheduleItemDto[];
  budgetImpact?: BudgetImpactDto[] | null;
  /** Fase 07. */
  projectionIncomplete?: boolean | null;
  financing?: FinancingDto | null;
  referenceAnnualRate?: number | null;
}

export interface TransactionPageDto {
  items: TransactionDto[];
  page: number;
  pageSize: number;
  totalItems: number;
}

/** Una moneda de `GET /api/v1/transactions/summary`. */
export interface TransactionCurrencySummaryDto {
  currency: string;
  income: number;
  expense: number;
  transfersIn: number;
  transfersOut: number;
  net: number;
}

/** Respuesta de `GET /api/v1/transactions/summary`. */
export interface TransactionSummaryDto {
  totalItems: number;
  currencies: TransactionCurrencySummaryDto[];
}

/** Cuerpo de `POST /api/v1/transactions`: los campos ausentes no se envían. */
export interface TransactionRequestDto extends FinancingRequestFieldsDto {
  type: string;
  amount: number;
  date: string;
  fromAccountId?: number;
  toAccountId?: number;
  categoryId?: number;
  description?: string;
  /** Solo en gastos con tarjeta y avances a más de una cuota. */
  installments?: number;
  annualInterestRate?: number;
  /** Comisión de un avance; ausente (null) la quita. */
  advanceFee?: number;
  /** Fase 09: confirmación del GMF al guardar. */
  gmf?: { status: string; amount?: number };
  /** Fase 09: acción sobre el GMF confirmado al editar (`keep` o `remove`). */
  gmfChargeAction?: string;
}

/** Lo que este dominio lee de `GET /api/v1/accounts`; ignora el resto de campos. */
export interface TransactionAccountOptionDto {
  id: number;
  name: string;
  currency: string;
  initialBalance: number;
  currentBalance: number | null;
  isActive: boolean;
  kind?: string | null;
  availableCredit?: number | null;
  nextStatementDate?: string | null;
}

/** Lo que este dominio lee de `GET /api/v1/categories`; ignora el resto de campos. */
export interface TransactionCategoryOptionDto {
  id: number;
  name: string;
  isActive: boolean;
  /** 1 Ingreso, 2 Gasto, 3 Transferencia. */
  transactionTypeId: number;
  /** Código de una categoría de sistema; null en las del usuario. */
  code?: string | null;
}

/** Respuesta de `GET /api/v1/exchange-rates/trm`. */
export interface ExchangeRateDto {
  base: string;
  quote: string;
  rate: number;
  validFrom: string;
  validTo: string;
  source: string;
}

/** Respuesta de `POST /api/v1/transactions/categorize`. */
export interface BulkCategorizeDto {
  count: number;
  changed: number;
  categoryId: number | null;
  items: TransactionDto[];
}

/** Respuesta de `GET /api/v1/transactions/category-suggestion` (`data` nulo si no hay sugerencia). */
export interface CategorySuggestionDto {
  categoryId: number;
  categoryName: string;
  uses: number;
}

/** Respuesta de `GET /api/v1/transactions/last-accounts`. */
export interface LastAccountsDto {
  incomeAccountId: number | null;
  expenseAccountId: number | null;
  transferFromAccountId: number | null;
  transferToAccountId: number | null;
}

/** Borrador de `/api/v1/transactions/drafts` (cuerpo y respuesta). */
export interface StoredDraftRequestDto {
  type: string;
  amount: number | null;
  date: string | null;
  fromAccountId: number | null;
  toAccountId: number | null;
  categoryId: number | null;
  description: string | null;
  installments: number | null;
  annualInterestRate: number | null;
  advanceFee: number | null;
}

export interface StoredDraftDto extends StoredDraftRequestDto {
  id: number;
  createdAt: string;
  updatedAt: string | null;
  confirmedTransactionId: number | null;
}

/** Cuerpo de `POST /api/v1/budget-plans/impact`. */
export interface BudgetImpactRequestDto extends FinancingRequestFieldsDto {
  /** 2 gasto, 3 transferencia (avance si sale de una tarjeta hacia una cuenta normal). */
  transactionTypeId: number;
  fromAccountId: number | null;
  toAccountId: number | null;
  categoryId: number | null;
  amount: number;
  date: string | null;
  installments: number | null;
  annualInterestRate: number | null;
  /** Comisión del avance; el backend la suma al consumo de los presupuestos que la cuentan. */
  advanceFee: number | null;
  excludeTransactionId: number | null;
}

export interface BudgetImpactItemDto {
  planId: number;
  name: string;
  scope?: string | null;
  metric: string;
  currency: string;
  year: number;
  month: number;
  dueDate?: string | null;
  limit: number;
  currentConsumption: number;
  added: number;
  projectedConsumption: number;
  remaining: number;
  usagePercentage: number | null;
  overrun?: number | null;
  exceedsBy?: number | null;
  alertLevelBefore?: string | null;
  alertLevelAfter?: string | null;
  isEstimated?: boolean | null;
  /** Fase 06. */
  addedRecognized?: number | null;
  addedEstimated?: number | null;
  recognizedAlertLevelBefore?: string | null;
  recognizedAlertLevelAfter?: string | null;
}

/** Respuesta de `POST /api/v1/budget-plans/impact`. */
export interface BudgetImpactDto {
  items?: BudgetImpactItemDto[] | null;
}

/** Cuerpo de `POST /api/v1/transactions/low-amount-impact` (fase 08). */
export interface LowAmountImpactRequestDto {
  type: string;
  fromAccountId: number | null;
  toAccountId: number | null;
  amount: number;
  date?: string;
  excludeTransactionId?: number;
}

export interface LowAmountImpactUsageDto {
  limit: number;
  used: number;
  remaining: number;
  excess: number;
  usedPercent: number;
  level: string;
}

export interface LowAmountImpactWarningDto {
  code: string;
  limit?: string | null;
  level?: string | null;
  message?: string | null;
}

export interface LowAmountImpactItemDto {
  accountId: number;
  accountName: string;
  effect: string;
  year: number;
  month: number;
  parametersAvailable: boolean;
  debitsBefore: number;
  debitsAdded: number;
  debitsAfter: number;
  debitsUsage?: LowAmountImpactUsageDto | null;
  balanceBefore: number;
  balanceChange: number;
  balanceAfter: number;
  balanceUsage?: LowAmountImpactUsageDto | null;
  isEstimated: boolean;
  warnings?: LowAmountImpactWarningDto[] | null;
}

/** Respuesta de `POST /api/v1/transactions/low-amount-impact`. */
export interface LowAmountImpactDto {
  items?: LowAmountImpactItemDto[] | null;
}

/** Cuerpo de `POST /api/v1/transactions/gmf-preview` (fase 09). */
export interface GmfPreviewRequestDto {
  type: string;
  amount: number;
  date: string;
  fromAccountId: number | null;
  toAccountId: number | null;
  excludeTransactionId?: number;
}

/** Lo que este dominio lee de los parámetros de la estimación. */
export interface GmfPreviewParametersDto {
  available: boolean;
}

/** Respuesta de `POST /api/v1/transactions/gmf-preview` (fase 09). */
export interface GmfPreviewDto {
  applies: boolean;
  status: string;
  operation: string;
  exemption?: string | null;
  operationAmount: number;
  remainingBefore?: number | null;
  coveredByExemption: number;
  taxableAmount?: number | null;
  rate?: number | null;
  estimatedGmf?: number | null;
  upperBound?: number | null;
  remainingAfter?: number | null;
  totalDebit?: number | null;
  balanceBefore?: number | null;
  balanceAfter?: number | null;
  thresholdMode?: string | null;
  reasons?: string[] | null;
  parameters?: GmfPreviewParametersDto | null;
}
