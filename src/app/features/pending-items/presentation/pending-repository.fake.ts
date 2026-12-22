import { Provider } from '@angular/core';
import { Routes } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import {
  PendingAccountOption,
  PendingInbox,
  PendingItem,
  PendingQuery,
} from '../domain/pending-item';
import { PendingAccountOptionsRepository, PendingRepository } from '../domain/pending.repository';
import { providePendingItems } from '../pending-items.providers';
import { pendingItemsRoutes } from '../pending-items.routes';

export function samplePendingItem(overrides: Partial<PendingItem> = {}): PendingItem {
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
    secondaryAccountName: null,
    targetType: 'occurrence',
    targetId: 101,
    daysUntil: -2,
    optional: false,
    ...overrides,
  };
}

/** Un ingreso atrasado, un borrador y un movimiento sin categoría (opcional). */
export function sampleInbox(): PendingInbox {
  return {
    items: [
      samplePendingItem(),
      samplePendingItem({
        kind: 'draft',
        key: 'draft:5',
        priority: 'medium',
        date: '2026-12-21',
        title: 'Mercado',
        amount: 120_000,
        targetType: 'draft',
        targetId: 5,
        daysUntil: -1,
      }),
      samplePendingItem({
        kind: 'uncategorized',
        key: 'transaction:44',
        priority: 'low',
        date: '2026-12-18',
        title: 'Transferencia',
        amount: 80_000,
        targetType: 'transaction',
        targetId: 44,
        daysUntil: -4,
        optional: true,
      }),
    ],
    counts: [
      { kind: 'recurringOverdue', count: 1 },
      { kind: 'recurringUpcoming', count: 0 },
      { kind: 'draft', count: 1 },
      { kind: 'uncategorized', count: 1 },
      { kind: 'cardInterest', count: 0 },
      { kind: 'gmf', count: 0 },
      { kind: 'reconciliation', count: 0 },
    ],
    uncategorizedTotal: 12,
  };
}

export class FakePendingRepository extends PendingRepository {
  result: PendingInbox = sampleInbox();
  failWith: unknown = null;
  readonly queries: PendingQuery[] = [];

  inbox(query: PendingQuery): Observable<PendingInbox> {
    this.queries.push(query);
    const error = this.failWith;
    this.failWith = null;

    return error ? throwError(() => error) : of(this.result);
  }
}

export class FakePendingAccountOptionsRepository extends PendingAccountOptionsRepository {
  items: PendingAccountOption[] = [
    { id: 2, name: 'Nu', isActive: true },
    { id: 1, name: 'Bancolombia', isActive: true },
    { id: 3, name: 'Vieja', isActive: false },
  ];

  list(): Observable<PendingAccountOption[]> {
    return of(this.items);
  }
}

export function provideFakePendingItems(fake: FakePendingRepository): Provider[] {
  return [
    ...providePendingItems(),
    { provide: PendingRepository, useValue: fake },
    {
      provide: PendingAccountOptionsRepository,
      useValue: new FakePendingAccountOptionsRepository(),
    },
  ];
}

/** La ruta real de `/pending` con los repositorios falsos y destinos vacíos para seguir los enlaces. */
export function fakePendingRoutes(fake: FakePendingRepository): Routes {
  const [root] = pendingItemsRoutes;

  return [
    {
      path: 'pending',
      children: [
        { ...root, providers: [...(root.providers ?? []), ...provideFakePendingItems(fake)] },
      ],
    },
  ];
}
