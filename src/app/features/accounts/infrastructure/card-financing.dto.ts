/** Formas exactas de `/api/v1/accounts/{id}/...` de la financiación (fase 07). Nunca salen de esta capa. */

export interface CardInterestRateDto {
  id: number;
  annualRate: number;
  monthlyRate: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
  isCurrent: boolean;
}

export interface CardRatesHistoryDto {
  accountId: number;
  currentRate: CardInterestRateDto | null;
  defaultAmortizationMethod: string;
  rates: CardInterestRateDto[] | null;
}

/** Cuerpo de `POST /accounts/{id}/interest-rates`. */
export interface CardInterestRateRequestDto {
  annualRate: number;
  effectiveFrom: string;
  effectiveTo?: string;
}

/** Cuerpo de `PUT /accounts/{id}/financing/settings`. */
export interface CardFinancingSettingsRequestDto {
  defaultAmortizationMethod: string;
}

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

export interface FinancingInstallmentDto {
  number: number;
  year: number;
  month: number;
  statementDate: string;
  principal: number;
  interest: number;
  amount: number;
  annualRate?: number | null;
  rateUnknown?: boolean | null;
}

export interface OpeningBalanceDto {
  openingDebt: number;
  detailedPrincipal: number;
  detailedBilledInterest: number;
  residual: number;
  isReconciled: boolean;
}

export interface NextInstallmentDto {
  number: number;
  statementDate: string;
  dueDate: string;
  principal: number;
  interest: number;
  amount: number;
}

export interface FinancedPurchaseDto {
  transactionId: number;
  description: string | null;
  categoryId: number | null;
  date: string;
  kind: string;
  amount: number;
  installmentCount: number;
  remainingInstallments: number;
  pendingPrincipal: number;
  projectedInterest: number;
  confirmedInterest: number;
  pendingConfirmationInterest: number;
  nextInstallment: NextInstallmentDto | null;
  financing: FinancingDto | null;
  projectionIncomplete: boolean;
  prepayments: number;
  canPrepay: boolean;
}

/** Respuesta de `GET /accounts/{id}/financing`. */
export interface CardFinancingDto {
  accountId: number;
  currency: string;
  currentReferenceRate: CardInterestRateDto | null;
  defaultAmortizationMethod: string;
  openingBalance: OpeningBalanceDto;
  totals: {
    pendingPrincipal: number;
    projectedInterest: number;
    confirmedInterest: number;
    pendingConfirmationInterest: number;
    remainingInstallments: number;
    incompleteProjections: number;
  };
  purchases: FinancedPurchaseDto[] | null;
}

/** Cuerpo de `POST /accounts/{id}/preexisting-debts` (y su vista previa): lo opcional no se envía. */
export interface PreexistingDebtRequestDto {
  description?: string;
  categoryId?: number;
  originalPurchaseDate?: string;
  originalAmount?: number;
  pendingPrincipal: number;
  originalInstallments?: number;
  paidInstallments?: number;
  pendingInstallments: number;
  nextDueDate: string;
  rateKind: string;
  annualInterestRate?: number;
  amortizationMethod?: string;
  pendingBilledInterest?: number;
  includedInOpeningBalance: boolean;
}

export interface PreexistingDebtDto {
  transactionId: number | null;
  pendingPrincipal: number;
  projectedInterest: number;
  projectionIncomplete: boolean;
  financing: FinancingDto | null;
  schedule: FinancingInstallmentDto[] | null;
  openingBalance: OpeningBalanceDto;
}

/** Cuerpo de `POST .../prepayments` (y su vista previa). Va exactamente uno de `paymentTransactionId` y `fromAccountId`. */
export interface PrepaymentRequestDto {
  kind: string;
  amount?: number;
  installments?: number;
  strategy?: string;
  paymentTransactionId?: number;
  fromAccountId?: number;
}

export interface ScheduleSummaryDto {
  principal: number;
  installments: number;
  projectedInterest: number;
  nextInstallmentAmount: number | null;
  lastStatementDate: string | null;
}

export interface PrepaymentDto {
  transactionId: number;
  kind: string;
  strategy: string | null;
  amount: number;
  prepaidInstallments: number | null;
  before: ScheduleSummaryDto;
  after: ScheduleSummaryDto;
  interestSaved: number;
  projectionIncomplete: boolean;
  scheduleStatus: string;
  beforeSchedule: FinancingInstallmentDto[] | null;
  afterSchedule: FinancingInstallmentDto[] | null;
  prepaymentId?: number | null;
  paymentTransactionId?: number | null;
}

export interface PrepaymentRecordDto {
  id: number;
  paymentTransactionId: number;
  kind: string;
  strategy: string | null;
  amount: number;
  prepaidInstallments: number | null;
  principalBefore: number;
  principalAfter: number;
  installmentsBefore: number;
  installmentsAfter: number;
  projectedInterestBefore: number;
  projectedInterestAfter: number;
  appliedOn: string;
  createdAt: string;
}

export interface ScheduleRevisionDto {
  id: number;
  reason: string;
  prepaymentId: number | null;
  /** Cuotas en JSON. */
  previousSchedule: string;
  newSchedule: string;
  createdAt: string;
}

export interface ScheduleHistoryDto {
  transactionId: number;
  scheduleStatus: string;
  prepayments: PrepaymentRecordDto[] | null;
  revisions: ScheduleRevisionDto[] | null;
}

/** Cuerpo de `POST .../schedule/confirm`. */
export interface ScheduleConfirmationRequestDto {
  installments: number;
}
