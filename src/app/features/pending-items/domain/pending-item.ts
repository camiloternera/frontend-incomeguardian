/**
 * Bandeja de pendientes (fase 10). No se guarda: el backend la deriva en cada consulta de los registros originales
 * (ocurrencias, borradores, movimientos sin categoría, intereses de tarjeta, GMF y conciliaciones), con su prioridad y
 * su orden. Cada pendiente se resuelve en la pantalla de su origen.
 */

export type PendingKind =
  | 'recurringOverdue'
  | 'recurringUpcoming'
  | 'draft'
  | 'uncategorized'
  | 'cardInterest'
  | 'gmf'
  | 'reconciliation';

/** En el orden en que el backend los cuenta. */
export const PENDING_KINDS: readonly PendingKind[] = [
  'recurringOverdue',
  'recurringUpcoming',
  'draft',
  'uncategorized',
  'cardInterest',
  'gmf',
  'reconciliation',
];

export type PendingPriority = 'high' | 'medium' | 'low';
export const PENDING_PRIORITIES: readonly PendingPriority[] = ['high', 'medium', 'low'];

export type PendingTargetType =
  'occurrence' | 'draft' | 'transaction' | 'cardStatement' | 'gmf' | 'reconciliation';
export const PENDING_TARGET_TYPES: readonly PendingTargetType[] = [
  'occurrence',
  'draft',
  'transaction',
  'cardStatement',
  'gmf',
  'reconciliation',
];

export type PendingSort = 'priority' | 'date';
export const PENDING_SORTS: readonly PendingSort[] = ['priority', 'date'];

export interface PendingItem {
  kind: PendingKind;
  /** Clave estable (tipo + id del registro original). */
  key: string;
  priority: PendingPriority;
  /** `YYYY-MM-DD`; null si no aplica (interés de tarjeta). */
  date: string | null;
  /** Nombre o descripción del registro original, sin traducir. */
  title: string;
  /** Importe relevante (esperado, del movimiento, interés o GMF estimado, diferencia); null si no se conoce. */
  amount: number | null;
  currency: string | null;
  accountId: number | null;
  accountName: string | null;
  secondaryAccountName: string | null;
  targetType: PendingTargetType;
  targetId: number;
  /** Días hasta la fecha (negativo si ya pasó); null si no aplica. */
  daysUntil: number | null;
  /** Su revisión es opcional (movimientos sin categoría: siguen siendo válidos). */
  optional: boolean;
}

export interface PendingCount {
  kind: PendingKind;
  count: number;
}

export interface PendingInbox {
  items: PendingItem[];
  /** Cantidad por tipo con el filtro de cuenta pero sin el de tipo. */
  counts: PendingCount[];
  /** Movimientos sin categoría en el período revisado (la lista muestra los más recientes). */
  uncategorizedTotal: number;
}

export interface PendingQuery {
  /** Vacío = todos los tipos. */
  types: readonly PendingKind[];
  accountId: number | null;
  sort: PendingSort;
}

/** Una cuenta para el filtro; vive aquí porque un dominio no importa de otro. */
export interface PendingAccountOption {
  id: number;
  name: string;
  isActive: boolean;
}

export function isPendingKind(value: unknown): value is PendingKind {
  return PENDING_KINDS.includes(value as PendingKind);
}

export function isPendingSort(value: unknown): value is PendingSort {
  return PENDING_SORTS.includes(value as PendingSort);
}
