import { Observable } from 'rxjs';
import {
  LinkCandidate,
  ManualOccurrenceStatus,
  OccurrenceAdjustment,
  OccurrenceConfirmation,
  OccurrenceConfirmationDraft,
  OccurrenceQuery,
  RecurrenceAccountOption,
  RecurrenceCategoryOption,
  RecurrenceType,
  RecurringFromTransactionDraft,
  RecurringMovement,
  RecurringMovementDraft,
  RecurringOccurrence,
} from './recurrence';

/**
 * Puerto: reglas recurrentes y sus ocurrencias (fase 10). Se implementa en infrastructure y todo fallo llega como
 * `RecurrenceError`. Nada de esto cambia saldos salvo `confirm`, que registra el movimiento real.
 */
export abstract class RecurrenceRepository {
  abstract list(): Observable<RecurringMovement[]>;
  /** La regla con su historial de ocurrencias. */
  abstract get(id: number): Observable<RecurringMovement>;
  abstract create(draft: RecurringMovementDraft): Observable<RecurringMovement>;
  abstract update(id: number, draft: RecurringMovementDraft): Observable<RecurringMovement>;
  abstract pause(id: number): Observable<RecurringMovement>;
  abstract resume(id: number): Observable<RecurringMovement>;
  /** Falla con `RECURRING_HAS_HISTORY` si ya tiene historial. */
  abstract remove(id: number): Observable<void>;
  /** El movimiento queda como la primera ocurrencia confirmada. */
  abstract fromTransaction(
    transactionId: number,
    draft: RecurringFromTransactionDraft,
  ): Observable<RecurringMovement>;

  abstract occurrences(query: OccurrenceQuery): Observable<RecurringOccurrence[]>;
  abstract confirm(
    occurrenceId: number,
    draft: OccurrenceConfirmationDraft | null,
  ): Observable<OccurrenceConfirmation>;
  abstract link(occurrenceId: number, transactionId: number): Observable<RecurringOccurrence>;
  abstract setStatus(
    occurrenceId: number,
    status: ManualOccurrenceStatus,
    note: string | null,
  ): Observable<RecurringOccurrence>;
  abstract adjust(
    occurrenceId: number,
    adjustment: OccurrenceAdjustment,
  ): Observable<RecurringOccurrence>;
  /** `until` null quita el aplazamiento. */
  abstract snooze(occurrenceId: number, until: string | null): Observable<RecurringOccurrence>;
}

/** Puerto: las cuentas que se pueden elegir; su adaptador consulta el mismo backend que `accounts`. */
export abstract class RecurrenceAccountOptionsRepository {
  abstract list(): Observable<RecurrenceAccountOption[]>;
}

/**
 * Puerto: movimientos registrados entre dos días (`YYYY-MM-DD`), opcionalmente de una cuenta, para elegir cuál vincular
 * a una ocurrencia. Su adaptador consulta el mismo backend que `transactions`.
 */
export abstract class RecurrenceLinkCandidatesRepository {
  abstract list(from: string, to: string, accountId: number | null): Observable<LinkCandidate[]>;
}

/** Puerto: las categorías del usuario, filtradas por tipo si se indica. */
export abstract class RecurrenceCategoryOptionsRepository {
  abstract list(type?: RecurrenceType): Observable<RecurrenceCategoryOption[]>;
}
