import { Observable } from 'rxjs';
import { Reconciliation, ReconciliationDraft } from './reconciliation';

/**
 * Puerto: conciliación manual de una cuenta (fase 10). Todo fallo llega como `AccountError`. Ninguna operación cambia
 * saldos ni crea movimientos.
 */
export abstract class ReconciliationRepository {
  /** Historial de la cuenta, con el cálculo vigente de cada una. */
  abstract list(accountId: number): Observable<Reconciliation[]>;
  /** Una conciliación, recalculada con los movimientos registrados o corregidos después. */
  abstract get(id: number): Observable<Reconciliation>;
  abstract create(draft: ReconciliationDraft): Observable<Reconciliation>;
  /** Falla con `RECONCILIATION_DIFFERENCE_PENDING` si todavía hay diferencia. */
  abstract complete(id: number, note: string | null): Observable<Reconciliation>;
  abstract discard(id: number, note: string | null): Observable<Reconciliation>;
}
