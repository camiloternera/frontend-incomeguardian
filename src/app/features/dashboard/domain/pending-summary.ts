/**
 * Resumen compacto de la bandeja de pendientes para el Resumen (fase 10). Lo calcula el backend; vive en este dominio
 * porque un dominio no importa de otro (la bandeja completa está en `pending-items`).
 */

export type PendingSummaryKind =
  | 'recurringOverdue'
  | 'recurringUpcoming'
  | 'draft'
  | 'uncategorized'
  | 'cardInterest'
  | 'gmf'
  | 'reconciliation';

export const PENDING_SUMMARY_KINDS: readonly PendingSummaryKind[] = [
  'recurringOverdue',
  'recurringUpcoming',
  'draft',
  'uncategorized',
  'cardInterest',
  'gmf',
  'reconciliation',
];

export type PendingSummaryTarget =
  'occurrence' | 'draft' | 'transaction' | 'cardStatement' | 'gmf' | 'reconciliation';

export const PENDING_SUMMARY_TARGETS: readonly PendingSummaryTarget[] = [
  'occurrence',
  'draft',
  'transaction',
  'cardStatement',
  'gmf',
  'reconciliation',
];

export interface PendingSummaryItem {
  kind: PendingSummaryKind;
  key: string;
  priority: 'high' | 'medium' | 'low';
  date: string | null;
  title: string;
  amount: number | null;
  currency: string | null;
  accountId: number | null;
  accountName: string | null;
  targetType: PendingSummaryTarget;
  targetId: number;
  daysUntil: number | null;
  optional: boolean;
}

export interface PendingSummary {
  /** Pendientes que requieren acción (sin los opcionales). */
  total: number;
  /** De prioridad alta. */
  high: number;
  /** Los primeros por prioridad y fecha (máximo 3). */
  top: PendingSummaryItem[];
}
