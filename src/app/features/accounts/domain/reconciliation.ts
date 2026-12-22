/**
 * Conciliación manual de una cuenta (fase 10): la persona registra el saldo real que ve en su banco y el backend lo
 * compara con el calculado a esa fecha. Diferencia = real − calculado. Nunca se ajusta sola: se resuelve registrando o
 * corrigiendo movimientos, y solo se completa cuando ya no hay diferencia. Descartar no es completar. El saldo observado
 * original se conserva siempre. Las tarjetas de crédito no se concilian así.
 */

export type ReconciliationStatus = 'open' | 'completed' | 'discarded';
export const RECONCILIATION_STATUSES: readonly ReconciliationStatus[] = [
  'open',
  'completed',
  'discarded',
];

/** Límite del backend para las notas. */
export const RECONCILIATION_NOTE_MAX_LENGTH = 500;

export interface Reconciliation {
  id: number;
  accountId: number;
  accountName: string;
  currency: string;
  /** Día del saldo observado (`YYYY-MM-DD`). */
  referenceDate: string;
  /** La fecha de referencia es anterior a hoy: el saldo es el de ese día, no el actual. */
  isHistorical: boolean;
  /** Lo que informó la persona; nunca cambia. */
  observedBalance: number;
  /** Saldo calculado a la fecha cuando se registró. */
  calculatedBalance: number;
  /** Real − calculado al registrarla. */
  difference: number;
  hasDifference: boolean;
  /** Saldo calculado hoy para la misma fecha (incluye lo registrado o corregido después). */
  currentCalculatedBalance: number;
  /** Real − calculado vigente. */
  currentDifference: number;
  status: ReconciliationStatus;
  note: string | null;
  resolvedCalculatedBalance: number | null;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  /** Intervalo cuyos movimientos explican la diferencia. */
  intervalStart: string;
  intervalEnd: string;
  /** Saldo actual de la cuenta en la app (con todos sus movimientos). */
  accountBalance: number;
  /** Abierta y ya sin diferencia: se puede completar. */
  canComplete: boolean;
  /** Fase 10.1: completada, pero movimientos posteriores cambiaron el saldo de esa fecha y ya no coincide. */
  noLongerMatches: boolean;
}

export interface ReconciliationDraft {
  accountId: number;
  /** null = hoy. */
  referenceDate: string | null;
  observedBalance: number;
  note: string | null;
}
