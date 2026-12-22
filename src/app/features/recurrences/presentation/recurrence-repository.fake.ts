import { Provider } from '@angular/core';
import { Routes } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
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
} from '../domain/recurrence';
import {
  RecurrenceAccountOptionsRepository,
  RecurrenceCategoryOptionsRepository,
  RecurrenceLinkCandidatesRepository,
  RecurrenceRepository,
} from '../domain/recurrence.repository';
import { provideRecurrences } from '../recurrences.providers';
import { recurrencesRoutes } from '../recurrences.routes';

/** Ocurrencia pendiente de un arriendo de 1.500.000 desde Nu (gasto, obligación). */
export function sampleOccurrence(
  overrides: Partial<RecurringOccurrence> = {},
): RecurringOccurrence {
  return {
    id: 101,
    recurringMovementId: 7,
    name: 'Arriendo',
    type: 'expense',
    projectionRole: 'obligation',
    isObligation: true,
    scheduledDate: '2026-12-25',
    expectedDate: '2026-12-25',
    expectedAmount: 1_500_000,
    amountMode: 'fixed',
    currency: 'COP',
    fromAccountId: 1,
    fromAccountName: 'Nu',
    toAccountId: null,
    toAccountName: null,
    categoryId: 30,
    categoryName: 'Vivienda',
    status: 'pending',
    isOverdue: false,
    isDueToday: false,
    daysUntil: 3,
    remindFrom: '2026-12-22',
    snoozedUntil: null,
    isAdjusted: false,
    transactionId: null,
    actualAmount: null,
    actualDate: null,
    amountDifference: null,
    createdTransaction: false,
    confirmedAt: null,
    unlinkReason: null,
    note: null,
    ruleStatus: 'active',
    previousMovement: null,
    ...overrides,
  };
}

export function sampleRecurring(overrides: Partial<RecurringMovement> = {}): RecurringMovement {
  return {
    id: 7,
    name: 'Arriendo',
    description: 'Arriendo apartamento',
    type: 'expense',
    fromAccountId: 1,
    fromAccountName: 'Nu',
    toAccountId: null,
    toAccountName: null,
    categoryId: 30,
    categoryName: 'Vivienda',
    currencyId: 1,
    currency: 'COP',
    expectedAmount: 1_500_000,
    amountMode: 'fixed',
    frequency: 'monthly',
    expectedDay: 25,
    expectedMonth: null,
    startDate: '2026-01-01',
    endDate: null,
    reminderDaysBefore: 3,
    status: 'active',
    isObligation: true,
    drivesIncomeHorizon: false,
    projectionRole: 'obligation',
    nextDate: '2026-12-25',
    pendingCount: 1,
    overdueCount: 0,
    sourceTransactionId: null,
    createdAt: '2026-01-01T10:00:00Z',
    occurrences: [],
    ...overrides,
  };
}

export const FAKE_RECURRENCE_ACCOUNTS: RecurrenceAccountOption[] = [
  { id: 1, name: 'Nu', currency: 'COP', isActive: true, isCreditCard: false },
  { id: 2, name: 'Bancolombia', currency: 'COP', isActive: true, isCreditCard: false },
  { id: 9, name: 'Visa', currency: 'COP', isActive: true, isCreditCard: true },
];

export const FAKE_RECURRENCE_CATEGORIES: RecurrenceCategoryOption[] = [
  { id: 30, name: 'Vivienda', type: 'expense', isActive: true },
  { id: 31, name: 'Salario', type: 'income', isActive: true },
];

/** Una llamada registrada por el repositorio falso. */
export interface FakeRecurrenceCall {
  action: string;
  args: unknown;
}

/** Repositorio en memoria para los tests; `failWith` hace fallar la siguiente llamada. */
export class FakeRecurrenceRepository extends RecurrenceRepository {
  items: RecurringMovement[] = [sampleRecurring()];
  upcoming: RecurringOccurrence[] = [sampleOccurrence()];
  failWith: unknown = null;
  readonly calls: FakeRecurrenceCall[] = [];

  list(): Observable<RecurringMovement[]> {
    return this.respond('list', null, () => this.items);
  }

  get(id: number): Observable<RecurringMovement> {
    return this.respond(
      'get',
      id,
      () => this.items.find((item) => item.id === id) ?? sampleRecurring({ id }),
    );
  }

  create(draft: RecurringMovementDraft): Observable<RecurringMovement> {
    return this.respond('create', draft, () =>
      sampleRecurring({ ...draft, id: 50, currency: 'COP' }),
    );
  }

  update(id: number, draft: RecurringMovementDraft): Observable<RecurringMovement> {
    return this.respond('update', { id, draft }, () => sampleRecurring({ ...draft, id }));
  }

  pause(id: number): Observable<RecurringMovement> {
    return this.respond('pause', id, () => this.setRuleStatus(id, 'paused'));
  }

  resume(id: number): Observable<RecurringMovement> {
    return this.respond('resume', id, () => this.setRuleStatus(id, 'active'));
  }

  remove(id: number): Observable<void> {
    return this.respond('remove', id, () => {
      this.items = this.items.filter((item) => item.id !== id);
    });
  }

  fromTransaction(
    transactionId: number,
    draft: RecurringFromTransactionDraft,
  ): Observable<RecurringMovement> {
    return this.respond('fromTransaction', { transactionId, draft }, () =>
      sampleRecurring({ id: 60, sourceTransactionId: transactionId, frequency: draft.frequency }),
    );
  }

  occurrences(query: OccurrenceQuery): Observable<RecurringOccurrence[]> {
    return this.respond('occurrences', query, () => this.upcoming);
  }

  confirm(
    occurrenceId: number,
    draft: OccurrenceConfirmationDraft | null,
  ): Observable<OccurrenceConfirmation> {
    return this.respond('confirm', { occurrenceId, draft }, () => {
      const occurrence = this.resolve(occurrenceId, { status: 'confirmed', transactionId: 900 });

      return { occurrence, transactionId: 900, replayed: false };
    });
  }

  link(occurrenceId: number, transactionId: number): Observable<RecurringOccurrence> {
    return this.respond('link', { occurrenceId, transactionId }, () =>
      this.resolve(occurrenceId, { status: 'confirmed', transactionId }),
    );
  }

  setStatus(
    occurrenceId: number,
    status: ManualOccurrenceStatus,
    note: string | null,
  ): Observable<RecurringOccurrence> {
    return this.respond('setStatus', { occurrenceId, status, note }, () =>
      this.resolve(occurrenceId, { status }),
    );
  }

  adjust(occurrenceId: number, adjustment: OccurrenceAdjustment): Observable<RecurringOccurrence> {
    return this.respond('adjust', { occurrenceId, adjustment }, () =>
      this.resolve(occurrenceId, {
        isAdjusted: true,
        ...(adjustment.expectedDate ? { expectedDate: adjustment.expectedDate } : {}),
        ...(adjustment.expectedAmount !== null
          ? { expectedAmount: adjustment.expectedAmount }
          : {}),
      }),
    );
  }

  snooze(occurrenceId: number, until: string | null): Observable<RecurringOccurrence> {
    return this.respond('snooze', { occurrenceId, until }, () =>
      this.resolve(occurrenceId, { snoozedUntil: until }),
    );
  }

  private resolve(id: number, changes: Partial<RecurringOccurrence>): RecurringOccurrence {
    const current = this.upcoming.find((item) => item.id === id) ?? sampleOccurrence({ id });

    return { ...current, ...changes };
  }

  private setRuleStatus(id: number, status: 'active' | 'paused'): RecurringMovement {
    const current = this.items.find((item) => item.id === id) ?? sampleRecurring({ id });
    const updated = { ...current, status };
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

export class FakeRecurrenceAccountOptionsRepository extends RecurrenceAccountOptionsRepository {
  list(): Observable<RecurrenceAccountOption[]> {
    return of(FAKE_RECURRENCE_ACCOUNTS);
  }
}

export class FakeRecurrenceCategoryOptionsRepository extends RecurrenceCategoryOptionsRepository {
  list(type?: RecurrenceType): Observable<RecurrenceCategoryOption[]> {
    return of(FAKE_RECURRENCE_CATEGORIES.filter((item) => !type || item.type === type));
  }
}

/** Movimientos registrados alrededor de la fecha: un gasto del 24 de diciembre y un ingreso que no aplica. */
export class FakeRecurrenceLinkCandidatesRepository extends RecurrenceLinkCandidatesRepository {
  readonly requests: { from: string; to: string; accountId: number | null }[] = [];
  items: LinkCandidate[] = [
    {
      id: 700,
      type: 'expense',
      amount: 1_480_000,
      date: '2026-12-24',
      description: 'Pago arriendo',
    },
    { id: 701, type: 'income', amount: 50_000, date: '2026-12-24', description: 'Reembolso' },
  ];

  list(from: string, to: string, accountId: number | null): Observable<LinkCandidate[]> {
    this.requests.push({ from, to, accountId });

    return of(this.items);
  }
}

/** Los proveedores reales del dominio, con los repositorios HTTP sustituidos por los falsos. */
export function provideFakeRecurrences(
  fake: FakeRecurrenceRepository,
  candidates: FakeRecurrenceLinkCandidatesRepository = new FakeRecurrenceLinkCandidatesRepository(),
): Provider[] {
  return [
    ...provideRecurrences(),
    { provide: RecurrenceRepository, useValue: fake },
    {
      provide: RecurrenceAccountOptionsRepository,
      useValue: new FakeRecurrenceAccountOptionsRepository(),
    },
    {
      provide: RecurrenceCategoryOptionsRepository,
      useValue: new FakeRecurrenceCategoryOptionsRepository(),
    },
    { provide: RecurrenceLinkCandidatesRepository, useValue: candidates },
  ];
}

/** Las rutas reales de `/recurrences` con los repositorios falsos, para los tests de página. */
export function fakeRecurrencesRoutes(
  fake: FakeRecurrenceRepository,
  candidates: FakeRecurrenceLinkCandidatesRepository = new FakeRecurrenceLinkCandidatesRepository(),
): Routes {
  const [root] = recurrencesRoutes;

  return [
    {
      path: 'recurrences',
      children: [
        {
          ...root,
          providers: [...(root.providers ?? []), ...provideFakeRecurrences(fake, candidates)],
        },
      ],
    },
    { path: 'transactions/:id', children: [] },
  ];
}
