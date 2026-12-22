import { Observable, of, throwError } from 'rxjs';
import { PendingSummary, PendingSummaryItem } from '../domain/pending-summary';
import { PendingSummaryRepository } from '../domain/pending-summary.repository';

export function pendingSummaryItem(changes: Partial<PendingSummaryItem> = {}): PendingSummaryItem {
  return {
    kind: 'recurringOverdue',
    key: 'occurrence:101',
    priority: 'high',
    date: '2026-12-20',
    title: 'Salario',
    amount: 4_500_000,
    currency: 'COP',
    accountId: 1,
    accountName: 'Nu',
    targetType: 'occurrence',
    targetId: 101,
    daysUntil: -2,
    optional: false,
    ...changes,
  };
}

/** Sin pendientes salvo que el test los defina. */
export class FakePendingSummaryRepository extends PendingSummaryRepository {
  current: PendingSummary = { total: 0, high: 0, top: [] };
  error: unknown = null;
  calls = 0;

  summary(): Observable<PendingSummary> {
    this.calls++;

    return this.error ? throwError(() => this.error) : of(this.current);
  }
}
