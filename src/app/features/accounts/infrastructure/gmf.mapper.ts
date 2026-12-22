import { knownCode } from '../domain/financial-product';
import {
  AccountTaxTreatments,
  GMF_BUCKET_KINDS,
  GMF_CONFIRMATION_STATUSES,
  GMF_ESTIMATE_STATUSES,
  GMF_MARKING_STATUSES,
  GMF_OPERATING_MODES,
  GMF_OPERATION_EXEMPTIONS,
  GMF_REFUND_STATUSES,
  GMF_THRESHOLD_MODES,
  GMF_TREATMENTS,
  GmfBaselineDraft,
  GmfBucket,
  GmfCharge,
  GmfConfirmation,
  GmfConfirmationDraft,
  GmfMonth,
  GmfMovement,
  GmfOperationExemptionDraft,
  GmfParameters,
  GmfPending,
  GmfRefund,
  GmfRefundDraft,
  GmfStandaloneChargeDraft,
  TAX_HOLDER_KINDS,
  TaxHolder,
  TaxHolderDraft,
  TaxTreatmentDraft,
  TaxTreatmentPeriod,
} from '../domain/gmf';
import { toParameter } from './financial-product.mapper';
import {
  AccountTaxTreatmentsDto,
  GmfBaselineRequestDto,
  GmfBucketDto,
  GmfChargeDto,
  GmfConfirmationDto,
  GmfConfirmationRequestDto,
  GmfMonthDto,
  GmfMovementDto,
  GmfOperationExemptionRequestDto,
  GmfParametersDto,
  GmfPendingDto,
  GmfRefundDto,
  GmfRefundRequestDto,
  GmfStandaloneChargeRequestDto,
  TaxHolderDto,
  TaxHolderRequestDto,
  TaxTreatmentPeriodDto,
  TaxTreatmentRequestDto,
} from './gmf.dto';

export function toTaxHolder(dto: TaxHolderDto): TaxHolder {
  return {
    id: dto.id,
    name: dto.name,
    kind: knownCode(TAX_HOLDER_KINDS, dto.kind) ?? 'naturalPerson',
    isSelf: dto.isSelf,
    allExemptAccountsRegistered: dto.allExemptAccountsRegistered ?? null,
  };
}

export function toTaxHolderRequest(draft: TaxHolderDraft): TaxHolderRequestDto {
  return {
    name: draft.name,
    kind: draft.kind,
    isSelf: draft.isSelf,
    allExemptAccountsRegistered: draft.allExemptAccountsRegistered,
  };
}

function toPeriod(dto: TaxTreatmentPeriodDto): TaxTreatmentPeriod {
  return {
    id: dto.id,
    // Un tratamiento que la app no conoce se lee como desconocido: nunca como exento.
    treatment: knownCode(GMF_TREATMENTS, dto.treatment) ?? 'unknown',
    holderId: dto.holderId ?? null,
    holderName: dto.holderName ?? null,
    soleHolder: dto.soleHolder,
    markingStatus: knownCode(GMF_MARKING_STATUSES, dto.markingStatus) ?? 'unknown',
    operatingMode: knownCode(GMF_OPERATING_MODES, dto.operatingMode) ?? 'unknown',
    thresholdMode: knownCode(GMF_THRESHOLD_MODES, dto.thresholdMode) ?? 'excessOnly',
    bankInconsistency: dto.bankInconsistency,
    effectiveFrom: dto.effectiveFrom,
    effectiveTo: dto.effectiveTo ?? null,
    note: dto.note ?? null,
  };
}

export function toAccountTaxTreatments(dto: AccountTaxTreatmentsDto): AccountTaxTreatments {
  return {
    accountId: dto.accountId,
    accountName: dto.accountName,
    product: dto.product ?? null,
    institutionId: dto.institutionId ?? null,
    current: dto.current ? toPeriod(dto.current) : null,
    history: (dto.history ?? []).map(toPeriod),
    eligibility: dto.eligibility ?? { generalExemption: false, lowAmountSpecialExemption: false, notApplicable: false },
    warnings: dto.warnings ?? [],
  };
}

/** Lo opcional vacío no se envía: sin fecha el backend usa la apertura (primero) o corrige el vigente. */
export function toTaxTreatmentRequest(draft: TaxTreatmentDraft): TaxTreatmentRequestDto {
  const body: TaxTreatmentRequestDto = {
    treatment: draft.treatment,
    holderId: draft.holderId,
    soleHolder: draft.soleHolder,
    markingStatus: draft.markingStatus,
    operatingMode: draft.operatingMode,
    thresholdMode: draft.thresholdMode,
    bankInconsistency: draft.bankInconsistency,
  };

  if (draft.effectiveFrom) {
    body.effectiveFrom = draft.effectiveFrom;
  }
  if (draft.note) {
    body.note = draft.note;
  }

  return body;
}

function toParameters(dto: GmfParametersDto): GmfParameters {
  return {
    rate: dto.rate ?? null,
    uvt: dto.uvt ?? null,
    generalLimitUvt: dto.generalLimitUvt ?? null,
    generalLimit: dto.generalLimit ?? null,
    specialLimitUvt: dto.specialLimitUvt ?? null,
    specialLimit: dto.specialLimit ?? null,
    available: dto.available,
    missing: dto.missing ?? [],
    sources: (dto.sources ?? []).map(toParameter),
  };
}

function toBucket(dto: GmfBucketDto): GmfBucket | null {
  const kind = knownCode(GMF_BUCKET_KINDS, dto.kind);

  return kind
    ? {
        kind,
        holderId: dto.holderId,
        holderName: dto.holderName ?? null,
        institutionId: dto.institutionId ?? null,
        institutionName: dto.institutionName ?? null,
        limitUvt: dto.limitUvt ?? null,
        limit: dto.limit ?? null,
        baselineAmount: dto.baselineAmount,
        baselineReferenceDate: dto.baselineReferenceDate ?? null,
        recordedEligible: dto.recordedEligible,
        accumulated: dto.accumulated,
        exemptionUsed: dto.exemptionUsed,
        remaining: dto.remaining ?? null,
        taxableAmount: dto.taxableAmount,
        estimatedGmf: dto.estimatedGmf,
        isComplete: dto.isComplete,
        incompleteReasons: dto.incompleteReasons ?? [],
        accountIds: dto.accountIds ?? [],
      }
    : null;
}

export function toConfirmation(dto: GmfConfirmationDto | null | undefined): GmfConfirmation {
  return {
    chargeId: dto?.chargeId ?? null,
    status: knownCode(GMF_CONFIRMATION_STATUSES, dto?.status) ?? 'pending',
    amount: dto?.amount ?? null,
    estimatedAtConfirmation: dto?.estimatedAtConfirmation ?? null,
    difference: dto?.difference ?? null,
    chargeTransactionId: dto?.chargeTransactionId ?? null,
    refundsReceived: dto?.refundsReceived ?? 0,
    refundsExpected: dto?.refundsExpected ?? 0,
  };
}

export function toMovement(dto: GmfMovementDto): GmfMovement {
  const status = knownCode(GMF_ESTIMATE_STATUSES, dto.status) ?? 'unknown';
  const known = status !== 'unknown';

  return {
    transactionId: dto.transactionId,
    date: dto.date,
    accountId: dto.accountId,
    accountName: dto.accountName ?? null,
    description: dto.description ?? null,
    operationAmount: dto.operationAmount,
    status,
    operation: dto.operation,
    exemption: dto.exemption ?? null,
    remainingBefore: dto.remainingBefore ?? null,
    coveredByExemption: dto.coveredByExemption ?? 0,
    // Desconocido nunca se convierte en cero.
    taxableAmount: known ? (dto.taxableAmount ?? null) : null,
    rate: dto.rate ?? null,
    estimatedGmf: known ? (dto.estimatedGmf ?? null) : null,
    remainingAfter: dto.remainingAfter ?? null,
    upperBound: dto.upperBound ?? null,
    thresholdMode: dto.thresholdMode ?? null,
    reasons: dto.reasons ?? [],
    confirmation: toConfirmation(dto.confirmation),
    declaredExemption: knownCode(GMF_OPERATION_EXEMPTIONS, dto.declaredExemption),
  };
}

export function toRefund(dto: GmfRefundDto): GmfRefund {
  return {
    id: dto.id,
    gmfChargeId: dto.gmfChargeId ?? null,
    accountId: dto.accountId,
    accountName: dto.accountName ?? null,
    status: knownCode(GMF_REFUND_STATUSES, dto.status) ?? 'expected',
    amount: dto.amount,
    date: dto.date,
    incomeTransactionId: dto.incomeTransactionId ?? null,
    note: dto.note ?? null,
  };
}

export function toCharge(dto: GmfChargeDto): GmfCharge {
  return {
    id: dto.id,
    sourceTransactionId: dto.sourceTransactionId ?? null,
    accountId: dto.accountId,
    accountName: dto.accountName ?? null,
    date: dto.date,
    status: knownCode(GMF_CONFIRMATION_STATUSES, dto.status) ?? 'pending',
    amount: dto.amount ?? null,
    estimatedAmount: dto.estimatedAmount ?? null,
    difference: dto.difference ?? null,
    chargeTransactionId: dto.chargeTransactionId ?? null,
    note: dto.note ?? null,
    refunds: (dto.refunds ?? []).map(toRefund),
  };
}

export function toGmfMonth(dto: GmfMonthDto): GmfMonth {
  return {
    year: dto.year,
    month: dto.month,
    parameters: toParameters(dto.parameters),
    totals: { ...dto.totals },
    holders: (dto.holders ?? []).map(toTaxHolder),
    buckets: (dto.buckets ?? []).flatMap((bucket) => toBucket(bucket) ?? []),
    accounts: (dto.accounts ?? []).map((account) => ({
      accountId: account.accountId,
      name: account.name,
      currency: account.currency,
      product: account.product ?? null,
      institutionId: account.institutionId ?? null,
      treatment: knownCode(GMF_TREATMENTS, account.treatment) ?? 'unknown',
      estimatedGmf: account.estimatedGmf,
      confirmedGmf: account.confirmedGmf,
      refundsReceived: account.refundsReceived,
      pendingCount: account.pendingCount,
      unknownCount: account.unknownCount,
    })),
    movements: (dto.movements ?? []).map(toMovement),
    charges: (dto.charges ?? []).map(toCharge),
    refunds: (dto.refunds ?? []).map(toRefund),
    isComplete: dto.isComplete,
    alerts: (dto.alerts ?? []).map((alert) => ({ code: alert.code, message: alert.message ?? '' })),
  };
}

export function toGmfPending(dto: GmfPendingDto): GmfPending {
  return {
    items: (dto.items ?? []).map(toMovement),
    pendingEstimatedGmf: dto.pendingEstimatedGmf,
    unknownCount: dto.unknownCount,
  };
}

export function toBaselineRequest(draft: GmfBaselineDraft): GmfBaselineRequestDto {
  const body: GmfBaselineRequestDto = {
    holderId: draft.holderId,
    kind: draft.kind,
    institutionId: draft.institutionId,
    amount: draft.amount,
    referenceDate: draft.referenceDate,
  };

  if (draft.note) {
    body.note = draft.note;
  }

  return body;
}

/** El importe solo viaja en `confirmed`. */
export function toConfirmationRequest(draft: GmfConfirmationDraft): GmfConfirmationRequestDto {
  const body: GmfConfirmationRequestDto = { status: draft.status };

  if (draft.status === 'confirmed' && draft.amount !== null) {
    body.amount = draft.amount;
  }
  if (draft.note) {
    body.note = draft.note;
  }

  return body;
}

export function toStandaloneChargeRequest(draft: GmfStandaloneChargeDraft): GmfStandaloneChargeRequestDto {
  const body: GmfStandaloneChargeRequestDto = { accountId: draft.accountId, amount: draft.amount, date: draft.date };

  if (draft.note) {
    body.note = draft.note;
  }

  return body;
}

export function toRefundRequest(draft: GmfRefundDraft): GmfRefundRequestDto {
  const body: GmfRefundRequestDto = {
    gmfChargeId: draft.gmfChargeId,
    accountId: draft.accountId,
    amount: draft.amount,
    date: draft.date,
    status: draft.status,
  };

  if (draft.note) {
    body.note = draft.note;
  }

  return body;
}

export function toOperationExemptionRequest(draft: GmfOperationExemptionDraft): GmfOperationExemptionRequestDto {
  return draft.kind === null
    ? { kind: null }
    : { kind: draft.kind, ...(draft.legalReference ? { legalReference: draft.legalReference } : {}) };
}
