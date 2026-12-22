/** Formas exactas en que el backend envía los productos financieros (fase 08). Nunca salen de esta capa. */

/** Una entidad de `GET /api/v1/financial-institutions`. */
export interface FinancialInstitutionDto {
  id: number;
  name: string;
  kind: string;
  isGlobal: boolean;
  isActive: boolean;
}

/** Cuerpo de `POST /api/v1/financial-institutions`. */
export interface FinancialInstitutionRequestDto {
  name: string;
  kind?: string;
}

/** Un producto de `GET /api/v1/financial-products`. */
export interface FinancialProductDto {
  code: string;
  forCreditCards: boolean;
  hasLowAmountLimits: boolean;
}

/** Un parámetro de `GET /api/v1/financial-parameters`. */
export interface FinancialParameterDto {
  id: number;
  countryCode: string;
  code: string;
  value: number;
  unit: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  sourceReference: string;
  sourceUrl?: string | null;
}

export interface AccountProductPeriodDto {
  id: number;
  product: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  isCurrent: boolean;
}

/** Respuesta de `GET /accounts/{id}/products` y `POST /accounts/{id}/product-changes`. */
export interface AccountProductsDto {
  accountId: number;
  currentProduct?: string | null;
  periods?: AccountProductPeriodDto[] | null;
}

/** Cuerpo de `POST /accounts/{id}/product-changes`. */
export interface ProductChangeRequestDto {
  product: string;
  effectiveFrom: string;
}

export interface LimitUsageDto {
  limit: number;
  used: number;
  remaining: number;
  excess: number;
  usedPercent: number;
  level: string;
}

export interface AppliedParameterDto {
  code: string;
  value: number;
  unit: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  sourceReference: string;
  sourceUrl?: string | null;
}

export interface LowAmountWindowDto {
  from: string;
  to: string;
}

export interface LowAmountAlertDto {
  code: string;
  limit?: string | null;
  level?: string | null;
  message?: string | null;
}

export interface LowAmountBalanceDto {
  referenceDate: string;
  currentBalance: number;
  exemptBalance: number;
  eligibleBalance: number;
  peakEligibleBalance: number;
  peakDate?: string | null;
  maximumBalance?: number | null;
  usage?: LimitUsageDto | null;
  exceededDuringMonth: boolean;
}

export interface DebitBreakdownDto {
  expenses: number;
  transfers: number;
  cardPayments: number;
  charges: number;
  taxes?: number | null;
}

/** Fase 09: bloque `gmf` del estado de bajo monto. */
export interface LowAmountGmfDto {
  treatment: string;
  operationalDebits?: number | null;
  taxEligibleDebits?: number | null;
  gmfCharged: number;
  estimatedGmf: number;
  specialExemptionLimit?: number | null;
  specialExemptionRemaining?: number | null;
  operationalRemaining?: number | null;
  isComplete: boolean;
}

export interface LowAmountDebitsDto {
  recorded: number;
  baseline: number;
  baselineReferenceDate?: string | null;
  exempt: number;
  total: number;
  maximumMonthlyDebits?: number | null;
  usage?: LimitUsageDto | null;
  breakdown?: DebitBreakdownDto | null;
}

export interface LowAmountMovementDto {
  transactionId: number;
  date: string;
  direction: string;
  kind: string;
  description?: string | null;
  amount: number;
  countsForDebits: boolean;
  exclusionReason?: string | null;
  exemption?: string | null;
}

export interface DebitBaselineDto {
  id: number;
  year: number;
  month: number;
  amount: number;
  referenceDate: string;
  note?: string | null;
}

/** Respuesta de `GET /accounts/{id}/low-amount` y de las acciones sobre el acumulado y las excepciones. */
export interface LowAmountStatusDto {
  accountId: number;
  accountName: string;
  currency: string;
  year: number;
  month: number;
  product?: string | null;
  applies: boolean;
  windows?: LowAmountWindowDto[] | null;
  informationFrom: string;
  informationStatus: string;
  parametersAvailable: boolean;
  missingParameters?: string[] | null;
  isEstimated: boolean;
  estimateReasons?: string[] | null;
  parameters?: AppliedParameterDto[] | null;
  balance?: LowAmountBalanceDto | null;
  debits?: LowAmountDebitsDto | null;
  movements?: LowAmountMovementDto[] | null;
  baseline?: DebitBaselineDto | null;
  alerts?: LowAmountAlertDto[] | null;
  gmf?: LowAmountGmfDto | null;
}

/** `lowAmount` de una cuenta en `GET /accounts`. */
export interface LowAmountSummaryDto {
  year: number;
  month: number;
  balance?: LimitUsageDto | null;
  debits?: LimitUsageDto | null;
  informationStatus: string;
  parametersAvailable: boolean;
  isEstimated: boolean;
  alerts?: LowAmountAlertDto[] | null;
}

/** Cuerpo de `PUT /accounts/{id}/low-amount/baseline`. */
export interface DebitBaselineRequestDto {
  amount: number;
  referenceDate: string;
  note?: string;
}

/** Cuerpo de `PUT /accounts/{id}/low-amount/movements/{transactionId}/exemption`. */
export interface MovementExemptionRequestDto {
  kind: string | null;
}
