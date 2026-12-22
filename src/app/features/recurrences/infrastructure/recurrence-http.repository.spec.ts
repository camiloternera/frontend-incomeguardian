import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslocoService } from '@jsverse/transloco';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { RecurrenceError, RecurrenceErrorCode } from '../domain/recurrence-error';
import { RecurringMovementDraft } from '../domain/recurrence';
import {
  RecurrenceAccountOptionsHttpRepository,
  RecurrenceCategoryOptionsHttpRepository,
  RecurrenceHttpRepository,
  RecurrenceLinkCandidatesHttpRepository,
} from './recurrence-http.repository';
import { RecurringMovementDto, RecurringOccurrenceDto } from './recurrence.dto';

const API = `${environment.apiUrl}/api/v1`;

function ok<T>(data: T) {
  return { data, isSuccess: true, message: 'ok', errors: [] };
}

function failure(code: string, message = 'Backend message') {
  return { data: null, isSuccess: false, message: '', errors: [{ code, message }] };
}

function occurrenceDto(overrides: Partial<RecurringOccurrenceDto> = {}): RecurringOccurrenceDto {
  return {
    id: 101,
    recurringMovementId: 7,
    name: 'Arriendo',
    type: 'expense',
    projectionRole: 'obligation',
    isObligation: true,
    scheduledDate: '2026-12-25T00:00:00',
    expectedDate: '2026-12-25T00:00:00',
    expectedAmount: 1_500_000,
    amountMode: 'fixed',
    currencyId: 1,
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
    ...overrides,
  };
}

function movementDto(overrides: Partial<RecurringMovementDto> = {}): RecurringMovementDto {
  return {
    id: 7,
    name: 'Arriendo',
    description: null,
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
    occurrences: [occurrenceDto()],
    ...overrides,
  };
}

describe('RecurrenceHttpRepository', () => {
  let repository: RecurrenceHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        RecurrenceHttpRepository,
        RecurrenceAccountOptionsHttpRepository,
        RecurrenceCategoryOptionsHttpRepository,
        RecurrenceLinkCandidatesHttpRepository,
      ],
    });
    repository = TestBed.inject(RecurrenceHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists the rules and maps dates to days and the occurrence history', () => {
    let result: unknown;
    repository.list().subscribe((value) => (result = value));

    http.expectOne(`${API}/recurring-movements`).flush(ok([movementDto()]));

    expect(result).toEqual([
      expect.objectContaining({
        id: 7,
        frequency: 'monthly',
        nextDate: '2026-12-25',
        occurrences: [
          expect.objectContaining({
            id: 101,
            expectedDate: '2026-12-25',
            scheduledDate: '2026-12-25',
          }),
        ],
      }),
    ]);
  });

  it('creates a rule with the request body as the domain draft', () => {
    const draft: RecurringMovementDraft = {
      name: 'Arriendo',
      description: null,
      type: 'expense',
      fromAccountId: 1,
      toAccountId: null,
      categoryId: 30,
      expectedAmount: 1_500_000,
      amountMode: 'fixed',
      frequency: 'monthly',
      expectedDay: 25,
      expectedMonth: null,
      startDate: '2026-01-01',
      endDate: null,
      reminderDaysBefore: 3,
      isObligation: true,
      drivesIncomeHorizon: false,
    };
    repository.create(draft).subscribe();

    const request = http.expectOne(`${API}/recurring-movements`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(draft);
    request.flush(ok(movementDto()));
  });

  it('pauses and resumes with PATCH and deletes without data', () => {
    let deleted = false;
    repository.pause(7).subscribe();
    repository.resume(7).subscribe();
    repository.remove(7).subscribe(() => (deleted = true));

    const pause = http.expectOne(`${API}/recurring-movements/7/pause`);
    expect(pause.request.method).toBe('PATCH');
    pause.flush(ok(movementDto({ status: 'paused' })));
    const resume = http.expectOne(`${API}/recurring-movements/7/resume`);
    expect(resume.request.method).toBe('PATCH');
    resume.flush(ok(movementDto()));
    const remove = http.expectOne(`${API}/recurring-movements/7`);
    expect(remove.request.method).toBe('DELETE');
    remove.flush(ok(null));

    expect(deleted).toBe(true);
  });

  it('converts a movement into a recurring rule', () => {
    repository
      .fromTransaction(55, {
        name: null,
        frequency: 'monthly',
        amountMode: 'estimated',
        expectedDay: null,
        reminderDaysBefore: 0,
        isObligation: false,
        drivesIncomeHorizon: true,
        endDate: null,
      })
      .subscribe();

    const request = http.expectOne(`${API}/transactions/55/recurring`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(
      expect.objectContaining({
        frequency: 'monthly',
        expectedDay: null,
        drivesIncomeHorizon: true,
      }),
    );
    request.flush(ok(movementDto({ sourceTransactionId: 55 })));
  });

  it('asks for the pending occurrences of the next days with only the given filters', () => {
    repository.occurrences({ status: 'pending', days: 30, accountId: 2 }).subscribe();

    const request = http.expectOne((req) => req.url === `${API}/recurring-occurrences`);
    expect(request.request.params.get('status')).toBe('pending');
    expect(request.request.params.get('days')).toBe('30');
    expect(request.request.params.get('accountId')).toBe('2');
    request.flush(ok([occurrenceDto()]));
  });

  it('confirms with one tap sending an empty body and reads the created movement', () => {
    let result: unknown;
    repository.confirm(101, null).subscribe((value) => (result = value));

    const request = http.expectOne(`${API}/recurring-occurrences/101/confirm`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBeNull();
    request.flush(
      ok({
        occurrence: occurrenceDto({ status: 'confirmed', transactionId: 900 }),
        transaction: { id: 900 },
        replayed: true,
      }),
    );

    expect(result).toEqual(expect.objectContaining({ transactionId: 900, replayed: true }));
  });

  it('confirms sending only the changed values and lets withoutCategory win over a category', () => {
    repository
      .confirm(101, {
        amount: 1_480_000,
        date: '2026-12-24',
        fromAccountId: null,
        toAccountId: null,
        categoryId: 30,
        description: null,
        withoutCategory: true,
      })
      .subscribe();

    const request = http.expectOne(`${API}/recurring-occurrences/101/confirm`);
    expect(Object.keys(request.request.body).sort()).toEqual(['amount', 'date', 'withoutCategory']);
    expect(request.request.body.amount).toBe(1_480_000);
    expect(request.request.body.withoutCategory).toBe(true);
    request.flush(
      ok({
        occurrence: occurrenceDto({ status: 'confirmed' }),
        transaction: { id: 901 },
        replayed: false,
      }),
    );
  });

  it('maps the kept movement of a reopened occurrence and asks for another one only when chosen', () => {
    let result: unknown;
    repository.setStatus(101, 'pending', null).subscribe((value) => (result = value));
    http.expectOne(`${API}/recurring-occurrences/101/status`).flush(
      ok(
        occurrenceDto({
          previousMovement: { transactionId: 55, amount: 1_480_000, date: '2026-12-20' },
        }),
      ),
    );
    expect(result).toMatchObject({
      previousMovement: { transactionId: 55, amount: 1_480_000, date: '2026-12-20' },
    });

    repository
      .confirm(101, {
        amount: null,
        date: null,
        fromAccountId: null,
        toAccountId: null,
        categoryId: null,
        description: null,
        withoutCategory: false,
        createAnother: true,
      })
      .subscribe();
    const request = http.expectOne(`${API}/recurring-occurrences/101/confirm`);
    expect(request.request.body).toEqual({ createAnother: true });
    request.flush(
      ok({ occurrence: occurrenceDto(), transaction: { id: 902 }, replayed: false }),
    );
  });

  it('links, changes the status, adjusts and snoozes an occurrence', () => {
    repository.link(101, 700).subscribe();
    repository.setStatus(101, 'skipped', 'Vacaciones').subscribe();
    repository
      .adjust(101, { expectedDate: '2026-12-26', expectedAmount: null, note: null })
      .subscribe();
    repository.snooze(101, '2026-12-24').subscribe();

    const link = http.expectOne(`${API}/recurring-occurrences/101/link`);
    expect(link.request.body).toEqual({ transactionId: 700 });
    link.flush(ok(occurrenceDto({ status: 'confirmed', transactionId: 700 })));
    const status = http.expectOne(`${API}/recurring-occurrences/101/status`);
    expect(status.request.method).toBe('PUT');
    expect(status.request.body).toEqual({ status: 'skipped', note: 'Vacaciones' });
    status.flush(ok(occurrenceDto({ status: 'skipped' })));
    const adjust = http.expectOne(`${API}/recurring-occurrences/101`);
    expect(adjust.request.method).toBe('PUT');
    expect(adjust.request.body).toEqual({
      expectedDate: '2026-12-26',
      expectedAmount: null,
      note: null,
    });
    adjust.flush(ok(occurrenceDto({ isAdjusted: true })));
    const snooze = http.expectOne(`${API}/recurring-occurrences/101/snooze`);
    expect(snooze.request.body).toEqual({ until: '2026-12-24' });
    snooze.flush(ok(occurrenceDto({ snoozedUntil: '2026-12-24' })));
  });

  it('translates a known code and keeps it', () => {
    let error: unknown;
    repository.remove(7).subscribe({ error: (value) => (error = value) });

    http
      .expectOne(`${API}/recurring-movements/7`)
      .flush(failure(RecurrenceErrorCode.HasHistory), { status: 409, statusText: 'Conflict' });

    expect(error).toBeInstanceOf(RecurrenceError);
    expect((error as RecurrenceError).code).toBe(RecurrenceErrorCode.HasHistory);
    expect((error as RecurrenceError).message).toBe(
      'This recurring movement has history. Pause it or set an end date to keep it.',
    );
  });

  it('translates in the active language', () => {
    TestBed.inject(TranslocoService).setActiveLang('es-CO');
    let error: unknown;
    repository.snooze(101, '2027-03-01').subscribe({ error: (value) => (error = value) });

    http
      .expectOne(`${API}/recurring-occurrences/101/snooze`)
      .flush(failure(RecurrenceErrorCode.SnoozeInvalid), {
        status: 400,
        statusText: 'Bad Request',
      });

    expect((error as RecurrenceError).message).toContain('La nueva fecha del recordatorio');
  });

  it('treats an unknown value from the API as an invalid response', () => {
    let error: unknown;
    repository.list().subscribe({ error: (value) => (error = value) });

    http.expectOne(`${API}/recurring-movements`).flush(ok([movementDto({ frequency: 'daily' })]));

    expect(error).toBeInstanceOf(RecurrenceError);
    expect((error as RecurrenceError).code).toBeNull();
  });

  it('reads the account options and marks the credit cards', () => {
    let result: unknown;
    TestBed.inject(RecurrenceAccountOptionsHttpRepository)
      .list()
      .subscribe((value) => (result = value));

    http.expectOne(`${API}/accounts`).flush(
      ok([
        { id: 1, name: 'Nu', currency: 'COP', isActive: true, kind: 'savings' },
        { id: 9, name: 'Visa', currency: 'COP', isActive: true, kind: 'credit_card' },
      ]),
    );

    expect(result).toEqual([
      { id: 1, name: 'Nu', currency: 'COP', isActive: true, isCreditCard: false },
      { id: 9, name: 'Visa', currency: 'COP', isActive: true, isCreditCard: true },
    ]);
  });

  it('asks the movements of a window as Colombian days in UTC', () => {
    TestBed.inject(RecurrenceLinkCandidatesHttpRepository)
      .list('2026-12-10', '2027-01-09', 1)
      .subscribe();

    const request = http.expectOne((req) => req.url === `${API}/transactions`);
    expect(request.request.params.get('fromDate')).toBe('2026-12-10T05:00:00.000Z');
    expect(request.request.params.get('toDate')).toBe('2027-01-10T04:59:59.999Z');
    expect(request.request.params.get('accountId')).toBe('1');
    request.flush(ok({ items: [] }));
  });
});
