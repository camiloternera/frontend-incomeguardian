/**
 * Vista previa informativa del GMF (4×1000) de un movimiento por registrar o editar (fase 09). Vive en este dominio porque
 * un dominio no importa de otro: consulta `POST /transactions/gmf-preview`. Todo lo calcula el backend (tarifa, UVT,
 * exención disponible, base gravable y redondeo); Angular solo lo muestra y nunca bloquea el guardado.
 */

/** El GMF solo se estima en pesos colombianos. */
export const GMF_PREVIEW_CURRENCY = 'COP';

/** Estados de la estimación: `unknown` nunca se muestra como cero. */
export const GMF_PREVIEW_STATUSES = ['estimated', 'exempt', 'notApplicable', 'unknown', 'includedInBaseline'] as const;
export type GmfPreviewStatus = (typeof GMF_PREVIEW_STATUSES)[number];

/**
 * Motivos con texto propio en la app (`transactions.gmfPreview.reasons.<motivo>`); uno desconocido se muestra con su
 * código tal cual, para no inventar una explicación.
 */
export const GMF_PREVIEW_REASONS = [
  'treatmentUnknown',
  'parametersMissing',
  'foreignCurrency',
  'bucketIncomplete',
  'notMarked',
  'productNotEligibleForGeneral',
  'productNotEligibleForSpecial',
  'holderUnknown',
  'institutionUnknown',
  'markingUnknown',
  'operatingModeUnknown',
  'notSoleHolder',
  'notNaturalPerson',
  'otherEntitiesUnknown',
  'priorWithdrawalsUnknown',
] as const;

/** Operaciones con texto propio (`transactions.gmfPreview.operations.<operación>`). */
export const GMF_PREVIEW_OPERATIONS = [
  'taxable',
  'gmfCharge',
  'noDebit',
  'creditCardSource',
  'cash',
  'notApplicableTreatment',
  'foreignCurrency',
  'declaredExemption',
  'sameEntityOwnTransfer',
  'treatmentUnknown',
  'unknownAccount',
] as const;

/** El movimiento que se está escribiendo, en el mismo formato en que se registraría. */
export interface GmfPreviewRequest {
  type: 'income' | 'expense' | 'transfer';
  fromAccountId: number | null;
  toAccountId: number | null;
  amount: number;
  /** ISO 8601 en UTC; null = ahora. */
  date: string | null;
  /** Al editar: el movimiento original, para no contarlo dos veces. */
  excludeTransactionId: number | null;
}

/** La estimación tal como la devuelve el backend. */
export interface GmfPreview {
  /** Si el movimiento es disposición de una cuenta sujeta al GMF. */
  applies: boolean;
  status: GmfPreviewStatus;
  operation: string;
  exemption: string | null;
  operationAmount: number;
  remainingBefore: number | null;
  coveredByExemption: number;
  taxableAmount: number | null;
  rate: number | null;
  /** null si es desconocido: nunca se muestra como cero. */
  estimatedGmf: number | null;
  /** Cota superior cuando el GMF es desconocido (operación × tarifa). */
  upperBound: number | null;
  remainingAfter: number | null;
  totalDebit: number | null;
  balanceBefore: number | null;
  balanceAfter: number | null;
  thresholdMode: string | null;
  reasons: string[];
  parametersAvailable: boolean;
}

/** Si la estimación invita a confirmar el cobro real con el banco: hay GMF estimado o es desconocido. */
export function gmfNeedsConfirmation(preview: Pick<GmfPreview, 'applies' | 'status' | 'estimatedGmf'>): boolean {
  return preview.applies && (preview.status === 'unknown' || (preview.status === 'estimated' && (preview.estimatedGmf ?? 0) > 0));
}
