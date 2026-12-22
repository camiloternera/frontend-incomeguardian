import { FinancialParameterDto } from './financial-product.dto';

/** Formas exactas en que las envía el backend (fase 09). Nunca salen de esta capa. */
export interface TaxHolderDto {
  id: number;
  name: string;
  kind: string;
  isSelf: boolean;
  allExemptAccountsRegistered?: boolean | null;
}

export interface TaxHolderRequestDto {
  name: string;
  kind: string;
  isSelf: boolean;
  allExemptAccountsRegistered: boolean | null;
}

export interface TaxTreatmentPeriodDto {
  id: number;
  treatment: string;
  holderId?: number | null;
  holderName?: string | null;
  soleHolder: boolean;
  markingStatus: string;
  operatingMode: string;
  thresholdMode: string;
  bankInconsistency: boolean;
  effectiveFrom: string;
  effectiveTo?: string | null;
  note?: string | null;
}

export interface AccountTaxTreatmentsDto {
  accountId: number;
  accountName: string;
  product?: string | null;
  institutionId?: number | null;
  current?: TaxTreatmentPeriodDto | null;
  history?: TaxTreatmentPeriodDto[] | null;
  eligibility?: { generalExemption: boolean; lowAmountSpecialExemption: boolean; notApplicable: boolean } | null;
  warnings?: string[] | null;
}

export interface TaxTreatmentRequestDto {
  treatment: string;
  holderId: number | null;
  soleHolder: boolean;
  markingStatus: string;
  operatingMode: string;
  thresholdMode: string;
  bankInconsistency: boolean;
  effectiveFrom?: string;
  note?: string;
}

export interface GmfParametersDto {
  rate?: number | null;
  uvt?: number | null;
  generalLimitUvt?: number | null;
  generalLimit?: number | null;
  specialLimitUvt?: number | null;
  specialLimit?: number | null;
  available: boolean;
  missing?: string[] | null;
  sources?: FinancialParameterDto[] | null;
}

export interface GmfBucketDto {
  kind: string;
  holderId: number;
  holderName?: string | null;
  institutionId?: number | null;
  institutionName?: string | null;
  limitUvt?: number | null;
  limit?: number | null;
  baselineAmount: number;
  baselineReferenceDate?: string | null;
  recordedEligible: number;
  accumulated: number;
  exemptionUsed: number;
  remaining?: number | null;
  taxableAmount: number;
  estimatedGmf: number;
  isComplete: boolean;
  incompleteReasons?: string[] | null;
  accountIds?: number[] | null;
}

export interface GmfConfirmationDto {
  chargeId?: number | null;
  status: string;
  amount?: number | null;
  estimatedAtConfirmation?: number | null;
  difference?: number | null;
  chargeTransactionId?: number | null;
  refundsReceived?: number | null;
  refundsExpected?: number | null;
}

export interface GmfMovementDto {
  transactionId: number;
  date: string;
  accountId: number;
  accountName?: string | null;
  description?: string | null;
  operationAmount: number;
  status: string;
  operation: string;
  exemption?: string | null;
  remainingBefore?: number | null;
  coveredByExemption?: number | null;
  taxableAmount?: number | null;
  rate?: number | null;
  estimatedGmf?: number | null;
  remainingAfter?: number | null;
  upperBound?: number | null;
  thresholdMode?: string | null;
  reasons?: string[] | null;
  confirmation?: GmfConfirmationDto | null;
  declaredExemption?: string | null;
}

export interface GmfRefundDto {
  id: number;
  gmfChargeId?: number | null;
  accountId: number;
  accountName?: string | null;
  status: string;
  amount: number;
  date: string;
  incomeTransactionId?: number | null;
  note?: string | null;
}

export interface GmfChargeDto {
  id: number;
  sourceTransactionId?: number | null;
  accountId: number;
  accountName?: string | null;
  date: string;
  status: string;
  amount?: number | null;
  estimatedAmount?: number | null;
  difference?: number | null;
  chargeTransactionId?: number | null;
  note?: string | null;
  refunds?: GmfRefundDto[] | null;
}

export interface GmfTotalsDto {
  estimatedGmf: number;
  pendingEstimatedGmf: number;
  pendingCount: number;
  unknownCount: number;
  confirmedGmf: number;
  refundsReceived: number;
  refundsExpected: number;
  netTaxCost: number;
  confirmedDifference: number;
}

export interface GmfAccountDto {
  accountId: number;
  name: string;
  currency: string;
  product?: string | null;
  institutionId?: number | null;
  treatment: string;
  estimatedGmf: number;
  confirmedGmf: number;
  refundsReceived: number;
  pendingCount: number;
  unknownCount: number;
}

export interface GmfMonthDto {
  year: number;
  month: number;
  parameters: GmfParametersDto;
  totals: GmfTotalsDto;
  holders?: TaxHolderDto[] | null;
  buckets?: GmfBucketDto[] | null;
  accounts?: GmfAccountDto[] | null;
  movements?: GmfMovementDto[] | null;
  charges?: GmfChargeDto[] | null;
  refunds?: GmfRefundDto[] | null;
  isComplete: boolean;
  alerts?: { code: string; message?: string | null }[] | null;
}

export interface GmfPendingDto {
  items?: GmfMovementDto[] | null;
  pendingEstimatedGmf: number;
  unknownCount: number;
}

export interface GmfBaselineRequestDto {
  holderId: number;
  kind: string;
  institutionId: number | null;
  amount: number;
  referenceDate: string;
  note?: string;
}

export interface GmfConfirmationRequestDto {
  status: string;
  amount?: number;
  note?: string;
}

export interface GmfStandaloneChargeRequestDto {
  accountId: number;
  amount: number;
  date: string;
  note?: string;
}

export interface GmfRefundRequestDto {
  gmfChargeId: number | null;
  accountId: number;
  amount: number;
  date: string;
  status: string;
  note?: string;
}

export interface GmfOperationExemptionRequestDto {
  kind: string | null;
  legalReference?: string;
}
