import { Observable, of, throwError } from 'rxjs';
import { Reconciliation, ReconciliationDraft } from '../domain/reconciliation';
import { ReconciliationRepository } from '../domain/reconciliation.repository';

/** Conciliación abierta de Nu: real 1.050.000 contra 1.000.000 calculado, diferencia de 50.000. */
export function sampleReconciliation(overrides: Partial<Reconciliation> = {}): Reconciliation {
  return {
    id: 31,
    accountId: 12,
    accountName: 'Nu',
    currency: 'COP',
    referenceDate: '2026-12-20',
    isHistorical: true,
    observedBalance: 1_050_000,
    calculatedBalance: 1_000_000,
    difference: 50_000,
    hasDifference: true,
    currentCalculatedBalance: 1_000_000,
    currentDifference: 50_000,
    status: 'open',
    note: null,
    resolvedCalculatedBalance: null,
    resolutionNote: null,
    createdAt: '2026-12-21T15:00:00Z',
    resolvedAt: null,
    intervalStart: '2026-11-01',
    intervalEnd: '2026-12-20',
    accountBalance: 1_020_000,
    canComplete: false,
    noLongerMatches: false,
    ...overrides,
  };
}

/** Repositorio en memoria; `failWith` hace fallar la siguiente llamada y `calls` registra lo pedido. */
export class FakeReconciliationRepository extends ReconciliationRepository {
  items: Reconciliation[] = [];
  /** Lo que devuelve el siguiente `get` (el recálculo); por defecto, la misma. */
  next: Reconciliation | null = null;
  failWith: unknown = null;
  readonly calls: { action: string; args: unknown }[] = [];

  list(accountId: number): Observable<Reconciliation[]> {
    return this.respond('list', accountId, () =>
      this.items.filter((item) => item.accountId === accountId),
    );
  }

  get(id: number): Observable<Reconciliation> {
    return this.respond(
      'get',
      id,
      () => this.next ?? this.items.find((item) => item.id === id) ?? sampleReconciliation({ id }),
    );
  }

  create(draft: ReconciliationDraft): Observable<Reconciliation> {
    return this.respond('create', draft, () => {
      const created = sampleReconciliation({
        id: 40 + this.items.length,
        accountId: draft.accountId,
        observedBalance: draft.observedBalance,
        referenceDate: draft.referenceDate ?? '2026-12-22',
        note: draft.note,
      });
      this.items = [created, ...this.items];

      return created;
    });
  }

  complete(id: number, note: string | null): Observable<Reconciliation> {
    return this.respond('complete', { id, note }, () => this.resolve(id, 'completed', note));
  }

  discard(id: number, note: string | null): Observable<Reconciliation> {
    return this.respond('discard', { id, note }, () => this.resolve(id, 'discarded', note));
  }

  private resolve(
    id: number,
    status: 'completed' | 'discarded',
    note: string | null,
  ): Reconciliation {
    const current = this.items.find((item) => item.id === id) ?? sampleReconciliation({ id });
    const updated = { ...current, status, resolutionNote: note, canComplete: false };
    this.items = this.items.map((item) => (item.id === id ? updated : item));

    return updated;
  }

  private respond<T>(action: string, args: unknown, value: () => T): Observable<T> {
    this.calls.push({ action, args });
    const error = this.failWith;
    this.failWith = null;

    return error ? throwError(() => error) : of(value());
  }
}
