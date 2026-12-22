import { FinancialParameter } from './financial-product';

/**
 * Fase 09: GMF (gravamen a los movimientos financieros, 4×1000), exenciones y conciliación. Todo lo calcula el backend
 * (tarifa, UVT de la fecha, límites de 350 y 65 UVT, acumulados, base gravable y redondeo): Angular solo lo muestra.
 * Un valor desconocido llega como null y nunca se muestra como cero.
 */

/** El GMF se estima y registra en pesos colombianos. */
export const GMF_CURRENCY = 'COP';

/** Tratamiento del GMF de una cuenta desde una fecha efectiva. */
export const GMF_TREATMENTS = [
  'unknown',
  'taxed',
  'generalExemption',
  'lowAmountSpecialExemption',
  'lowAmountSpecialAndGeneral',
  'notApplicable',
] as const;
export type GmfTreatment = (typeof GMF_TREATMENTS)[number];

/** Tratamientos que reclaman la exención general de 350 UVT (exigen marcación o consolidado). */
export const GENERAL_TREATMENTS: readonly GmfTreatment[] = ['generalExemption', 'lowAmountSpecialAndGeneral'];
/** Tratamientos que reclaman la exención especial de 65 UVT (depósitos de bajo monto, por entidad). */
export const SPECIAL_TREATMENTS: readonly GmfTreatment[] = ['lowAmountSpecialExemption', 'lowAmountSpecialAndGeneral'];

export const GMF_MARKING_STATUSES = ['unknown', 'marked', 'notMarked'] as const;
export type GmfMarkingStatus = (typeof GMF_MARKING_STATUSES)[number];

export const GMF_OPERATING_MODES = ['unknown', 'singleMarkedAccount', 'consolidatedByHolder'] as const;
export type GmfOperatingMode = (typeof GMF_OPERATING_MODES)[number];

/** `excessOnly` es la regla normativa (solo el excedente se grava); `wholeOperation` replica un banco que grava todo. */
export const GMF_THRESHOLD_MODES = ['excessOnly', 'wholeOperation'] as const;
export type GmfThresholdMode = (typeof GMF_THRESHOLD_MODES)[number];

export const TAX_HOLDER_KINDS = ['naturalPerson', 'legalEntity'] as const;
export type TaxHolderKind = (typeof TAX_HOLDER_KINDS)[number];

/** Bolsas de exención: general (350 UVT por titular) y especial (65 UVT por titular y entidad). */
export const GMF_BUCKET_KINDS = ['general', 'lowAmountSpecial'] as const;
export type GmfBucketKind = (typeof GMF_BUCKET_KINDS)[number];

/** Estados de la estimación de un movimiento. */
export const GMF_ESTIMATE_STATUSES = ['estimated', 'exempt', 'notApplicable', 'unknown', 'includedInBaseline'] as const;
export type GmfEstimateStatus = (typeof GMF_ESTIMATE_STATUSES)[number];

/** Estados de la confirmación del cobro real. */
export const GMF_CONFIRMATION_STATUSES = ['pending', 'confirmed', 'notCharged'] as const;
export type GmfConfirmationStatus = (typeof GMF_CONFIRMATION_STATUSES)[number];

export const GMF_REFUND_STATUSES = ['expected', 'received'] as const;
export type GmfRefundStatus = (typeof GMF_REFUND_STATUSES)[number];

/** Exenciones por operación que exigen una referencia legal verificada. */
export const GMF_OPERATION_EXEMPTIONS = ['managerCheck', 'severance', 'otherLegal'] as const;
export type GmfOperationExemption = (typeof GMF_OPERATION_EXEMPTIONS)[number];

export const TAX_HOLDER_NAME_MAX_LENGTH = 80;
export const GMF_NOTE_MAX_LENGTH = 200;
export const GMF_LEGAL_REFERENCE_MAX_LENGTH = 200;

/** Avisos del mes con texto propio en la app (`accounts.gmf.alerts.<CODIGO>`); otro usa el texto del backend. */
export const GMF_ALERT_CODES = [
  'GMF_PARAMETERS_MISSING',
  'GMF_TREATMENT_UNKNOWN',
  'GMF_OTHER_ENTITIES_UNKNOWN',
  'GMF_PRIOR_WITHDRAWALS_UNKNOWN',
  'GMF_FOREIGN_CURRENCY',
  'GMF_ACCOUNT_NOT_MARKED',
  'GMF_PRODUCT_NOT_ELIGIBLE',
  'GMF_PENDING_CONFIRMATIONS',
  'GMF_MARKED_ACCOUNT_INCONSISTENCY',
] as const;

/** Un titular tributario (sin documentos de identidad). */
export interface TaxHolder {
  id: number;
  name: string;
  kind: TaxHolderKind;
  isSelf: boolean;
  /** Todas sus cuentas exentas están registradas; null = no se sabe (el consolidado puede estar incompleto). */
  allExemptAccountsRegistered: boolean | null;
}

export interface TaxHolderDraft {
  name: string;
  kind: TaxHolderKind;
  isSelf: boolean;
  allExemptAccountsRegistered: boolean | null;
}

/** Un período del tratamiento del GMF de una cuenta. */
export interface TaxTreatmentPeriod {
  id: number;
  treatment: GmfTreatment;
  holderId: number | null;
  holderName: string | null;
  soleHolder: boolean;
  markingStatus: GmfMarkingStatus;
  operatingMode: GmfOperatingMode;
  thresholdMode: GmfThresholdMode;
  bankInconsistency: boolean;
  /** `YYYY-MM-DD`. */
  effectiveFrom: string;
  effectiveTo: string | null;
  note: string | null;
}

/** Qué tratamientos admite el producto vigente de la cuenta. */
export interface TaxEligibility {
  generalExemption: boolean;
  lowAmountSpecialExemption: boolean;
  notApplicable: boolean;
}

/** El tratamiento del GMF de una cuenta con su historial. */
export interface AccountTaxTreatments {
  accountId: number;
  accountName: string;
  product: string | null;
  institutionId: number | null;
  /** null = sin tratamiento registrado (desconocido, no exento). */
  current: TaxTreatmentPeriod | null;
  history: TaxTreatmentPeriod[];
  eligibility: TaxEligibility;
  warnings: string[];
}

/** Nuevo tratamiento desde una fecha efectiva. */
export interface TaxTreatmentDraft {
  treatment: GmfTreatment;
  holderId: number | null;
  soleHolder: boolean;
  markingStatus: GmfMarkingStatus;
  operatingMode: GmfOperatingMode;
  thresholdMode: GmfThresholdMode;
  bankInconsistency: boolean;
  /** `YYYY-MM-DD`; null = desde la apertura (si es el primero) o corrige el vigente. */
  effectiveFrom: string | null;
  note: string | null;
}

/** Si el tratamiento admite elegir el titular, la marcación y el modo (reclama la exención general). */
export function claimsGeneral(treatment: GmfTreatment): boolean {
  return GENERAL_TREATMENTS.includes(treatment);
}

/** Si un tratamiento lo permite el producto vigente de la cuenta (la regla vive en el backend; esto solo filtra). */
export function treatmentAllowed(treatment: GmfTreatment, eligibility: TaxEligibility): boolean {
  switch (treatment) {
    case 'generalExemption':
      return eligibility.generalExemption;
    case 'lowAmountSpecialExemption':
      return eligibility.lowAmountSpecialExemption;
    case 'lowAmountSpecialAndGeneral':
      return eligibility.generalExemption && eligibility.lowAmountSpecialExemption;
    case 'notApplicable':
      return eligibility.notApplicable;
    default:
      return true;
  }
}

/** Parámetros aplicados en el mes, con su fuente. */
export interface GmfParameters {
  rate: number | null;
  uvt: number | null;
  generalLimitUvt: number | null;
  generalLimit: number | null;
  specialLimitUvt: number | null;
  specialLimit: number | null;
  available: boolean;
  missing: string[];
  sources: FinancialParameter[];
}

/** Una bolsa de exención en el mes. */
export interface GmfBucket {
  kind: GmfBucketKind;
  holderId: number;
  holderName: string | null;
  institutionId: number | null;
  institutionName: string | null;
  limitUvt: number | null;
  /** null si falta un parámetro. */
  limit: number | null;
  baselineAmount: number;
  baselineReferenceDate: string | null;
  recordedEligible: number;
  accumulated: number;
  exemptionUsed: number;
  remaining: number | null;
  taxableAmount: number;
  estimatedGmf: number;
  isComplete: boolean;
  incompleteReasons: string[];
  accountIds: number[];
}

/** La confirmación del GMF de un movimiento. */
export interface GmfConfirmation {
  chargeId: number | null;
  status: GmfConfirmationStatus;
  amount: number | null;
  estimatedAtConfirmation: number | null;
  difference: number | null;
  chargeTransactionId: number | null;
  refundsReceived: number;
  refundsExpected: number;
}

/** La estimación y la confirmación del GMF de un movimiento. */
export interface GmfMovement {
  transactionId: number;
  /** `YYYY-MM-DD`. */
  date: string;
  accountId: number;
  accountName: string | null;
  description: string | null;
  operationAmount: number;
  status: GmfEstimateStatus;
  operation: string;
  exemption: string | null;
  remainingBefore: number | null;
  coveredByExemption: number;
  taxableAmount: number | null;
  rate: number | null;
  /** null si es desconocido: nunca cero. */
  estimatedGmf: number | null;
  remainingAfter: number | null;
  upperBound: number | null;
  thresholdMode: string | null;
  reasons: string[];
  confirmation: GmfConfirmation;
  declaredExemption: GmfOperationExemption | null;
}

/** Si el movimiento espera que se confirme el cobro real: hay GMF estimado o es desconocido, y no está confirmado. */
export function awaitsConfirmation(movement: Pick<GmfMovement, 'status' | 'estimatedGmf' | 'confirmation'>): boolean {
  return (
    movement.confirmation.status === 'pending' &&
    (movement.status === 'unknown' || (movement.status === 'estimated' && (movement.estimatedGmf ?? 0) > 0))
  );
}

export interface GmfRefund {
  id: number;
  gmfChargeId: number | null;
  accountId: number;
  accountName: string | null;
  status: GmfRefundStatus;
  amount: number;
  date: string;
  incomeTransactionId: number | null;
  note: string | null;
}

/** Una conciliación, con o sin movimiento original. */
export interface GmfCharge {
  id: number;
  sourceTransactionId: number | null;
  accountId: number;
  accountName: string | null;
  date: string;
  status: GmfConfirmationStatus;
  amount: number | null;
  estimatedAmount: number | null;
  difference: number | null;
  chargeTransactionId: number | null;
  note: string | null;
  refunds: GmfRefund[];
}

export interface GmfTotals {
  /** Estimado de todos los débitos del mes: se presenta aparte, no es gasto. */
  estimatedGmf: number;
  pendingEstimatedGmf: number;
  pendingCount: number;
  unknownCount: number;
  /** Gasto tributario confirmado. */
  confirmedGmf: number;
  refundsReceived: number;
  refundsExpected: number;
  /** Confirmado − reintegros recibidos. */
  netTaxCost: number;
  confirmedDifference: number;
}

export interface GmfAccountSummary {
  accountId: number;
  name: string;
  currency: string;
  product: string | null;
  institutionId: number | null;
  treatment: GmfTreatment;
  estimatedGmf: number;
  confirmedGmf: number;
  refundsReceived: number;
  pendingCount: number;
  unknownCount: number;
}

export interface GmfAlert {
  code: string;
  message: string;
}

/** El GMF de un mes (de todas las cuentas o de una). */
export interface GmfMonth {
  year: number;
  month: number;
  parameters: GmfParameters;
  totals: GmfTotals;
  holders: TaxHolder[];
  buckets: GmfBucket[];
  accounts: GmfAccountSummary[];
  movements: GmfMovement[];
  charges: GmfCharge[];
  refunds: GmfRefund[];
  isComplete: boolean;
  alerts: GmfAlert[];
}

export interface GmfPending {
  items: GmfMovement[];
  pendingEstimatedGmf: number;
  unknownCount: number;
}

export interface GmfBaselineDraft {
  holderId: number;
  kind: GmfBucketKind;
  institutionId: number | null;
  amount: number;
  /** `YYYY-MM-DD`: último día cubierto (define el mes). */
  referenceDate: string;
  note: string | null;
}

export interface GmfBaselineKey {
  holderId: number;
  kind: GmfBucketKind;
  institutionId: number | null;
  year: number;
  month: number;
}

export interface GmfConfirmationDraft {
  status: GmfConfirmationStatus;
  amount: number | null;
  note: string | null;
}

export interface GmfStandaloneChargeDraft {
  accountId: number;
  amount: number;
  /** ISO 8601 en UTC. */
  date: string;
  note: string | null;
}

export interface GmfRefundDraft {
  gmfChargeId: number | null;
  accountId: number;
  amount: number;
  /** ISO 8601 en UTC. */
  date: string;
  status: GmfRefundStatus;
  note: string | null;
}

export interface GmfOperationExemptionDraft {
  /** null la quita. */
  kind: GmfOperationExemption | null;
  legalReference: string | null;
}
