import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { BudgetError, BudgetErrorCode } from '../domain/budget-error';
import { BudgetMovement, BudgetProjection, BudgetSummary } from '../domain/budget';
import {
  BudgetCategoryOptionsHttpRepository,
  BudgetHttpRepository,
  BudgetMovementsHttpRepository,
} from './budget-http.repository';

const URL = `${environment.apiUrl}/api/v1/budgets`;
const CATEGORIES_URL = `${environment.apiUrl}/api/v1/categories`;
const TRANSACTIONS_URL = `${environment.apiUrl}/api/v1/transactions`;
const ACCOUNTS_URL = `${environment.apiUrl}/api/v1/accounts`;
const NOVEMBER = { year: 2026, month: 11 };

const ROW_DTO = {
  categoryId: 1,
  categoryName: 'Alimentación',
  categoryTypeId: 2,
  currency: 'COP',
  currencyId: 1,
  budgetAmount: 850000,
  spentAmount: 30000,
  availableAmount: 820000,
  percentUsed: 3.5,
  recurringAmount: 800000,
  source: 'month',
};

function ok(data: unknown) {
  return { data, isSuccess: true, message: 'BUDGET_SAVED', errors: [] };
}

function failure(code: string, message = 'Backend message') {
  return { data: null, isSuccess: false, message: '', errors: [{ code, message }] };
}

describe('BudgetHttpRepository', () => {
  let repository: BudgetHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), BudgetHttpRepository],
    });
    repository = TestBed.inject(BudgetHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('asks the summary of a month and maps rows and totals', () => {
    let result: unknown;
    repository.summary(NOVEMBER).subscribe((value) => (result = value));

    const request = http.expectOne((req) => req.url === `${URL}/summary`);
    expect(request.request.params.get('year')).toBe('2026');
    expect(request.request.params.get('month')).toBe('11');
    request.flush(
      ok({
        year: 2026,
        month: 11,
        isClosed: false,
        rows: [ROW_DTO, { ...ROW_DTO, categoryId: 9, categoryTypeId: 3, source: 'none', percentUsed: null, recurringAmount: null }],
        totals: [{ currency: 'COP', budget: 850000, spent: 30000, available: 820000 }],
      }),
    );

    expect(result).toEqual({
      year: 2026,
      month: 11,
      isClosed: false,
      isFuture: false,
      rows: [
        {
          categoryId: 1,
          categoryName: 'Alimentación',
          categoryType: 'expense',
          currency: 'COP',
          currencyId: 1,
          budgetAmount: 850000,
          spentAmount: 30000,
          availableAmount: 820000,
          percentUsed: 3.5,
          recurringAmount: 800000,
          source: 'month',
          // Sin los campos nuevos (backend anterior) se derivan de límite y consumo.
          monthAmount: null,
          overrunAmount: 0,
          installmentsSpent: 0,
          scheduledAmount: 0,
          recognizedAmount: 30000,
          estimatedInterest: 0,
          projectedSpent: 30000,
          projectedAvailable: 820000,
          installments: [],
        },
        expect.objectContaining({ categoryId: 9, categoryType: 'transfer', source: 'none', percentUsed: null, overrunAmount: 0 }),
      ],
      totals: [
        {
          currency: 'COP',
          budget: 850000,
          spent: 30000,
          available: 820000,
          installmentsSpent: 0,
          overrun: 0,
          projectedSpent: 30000,
          projectedAvailable: 820000,
          uncategorizedSpent: 0,
        },
      ],
    });
  });

  it('maps limit, consumption, overrun and the scheduled and projected parts (case 2)', () => {
    let result: BudgetSummary | undefined;
    repository.summary(NOVEMBER).subscribe((value) => (result = value));

    http.expectOne((req) => req.url === `${URL}/summary`).flush(
      ok({
        year: 2026,
        month: 11,
        isClosed: false,
        isFuture: true,
        rows: [
          {
            ...ROW_DTO,
            budgetAmount: 400000,
            spentAmount: 450000,
            availableAmount: -50000,
            percentUsed: 112.5,
            monthAmount: 400000,
            overrunAmount: 50000,
            installmentsSpent: 200000,
            scheduledAmount: 200000,
            recognizedAmount: 250000,
            estimatedInterest: 8000,
            projectedSpent: 458000,
            projectedAvailable: -58000,
            installments: [
              {
                transactionId: 41,
                description: null,
                number: 2,
                installments: 6,
                accountId: 9,
                accountName: 'Visa',
                // Un instante se lleva al día en hora de Colombia.
                purchaseDate: '2026-10-01T03:00:00Z',
                dueDate: '2026-11-05',
                amount: 200000,
                isScheduled: true,
              },
            ],
          },
        ],
        totals: [
          {
            currencyId: 1,
            currency: 'COP',
            budget: 400000,
            spent: 450000,
            available: -50000,
            installmentsSpent: 200000,
            overrun: 50000,
            projectedSpent: 458000,
            projectedAvailable: -58000,
            uncategorizedSpent: 12000,
          },
        ],
      }),
    );

    expect(result?.isFuture).toBe(true);
    expect(result?.rows[0]).toMatchObject({
      budgetAmount: 400000,
      spentAmount: 450000,
      availableAmount: -50000,
      percentUsed: 112.5,
      overrunAmount: 50000,
      installmentsSpent: 200000,
      scheduledAmount: 200000,
      recognizedAmount: 250000,
      estimatedInterest: 8000,
      projectedSpent: 458000,
      projectedAvailable: -58000,
    });
    expect(result?.rows[0]).not.toHaveProperty('installmentsRaise');
    expect(result?.rows[0].installments).toEqual([
      {
        transactionId: 41,
        description: null,
        number: 2,
        installments: 6,
        accountId: 9,
        accountName: 'Visa',
        purchaseDate: '2026-09-30',
        dueDate: '2026-11-05',
        amount: 200000,
        isScheduled: true,
      },
    ]);
    expect(result?.totals[0]).toEqual({
      currency: 'COP',
      budget: 400000,
      spent: 450000,
      available: -50000,
      installmentsSpent: 200000,
      overrun: 50000,
      projectedSpent: 458000,
      projectedAvailable: -58000,
      uncategorizedSpent: 12000,
    });
  });

  it('asks the projection from a month and maps each month (case 7)', () => {
    let result: BudgetProjection | undefined;
    repository.projection(NOVEMBER, 6).subscribe((value) => (result = value));

    const request = http.expectOne((req) => req.url === `${URL}/projection`);
    expect(request.request.params.get('year')).toBe('2026');
    expect(request.request.params.get('month')).toBe('11');
    expect(request.request.params.get('months')).toBe('6');
    const months = Array.from({ length: 6 }, (_, index) => ({
      year: index < 2 ? 2026 : 2027,
      month: index < 2 ? 11 + index : index - 1,
      isClosed: false,
      isFuture: index > 0,
      rows: [
        {
          ...ROW_DTO,
          source: 'recurring',
          budgetAmount: 500000,
          spentAmount: 250000,
          availableAmount: 250000,
          percentUsed: 50,
          recurringAmount: 500000,
          installmentsSpent: 250000,
          scheduledAmount: 250000,
          recognizedAmount: 0,
          estimatedInterest: 0,
          projectedSpent: 250000,
          projectedAvailable: 250000,
        },
      ],
      totals: [],
    }));
    request.flush(ok({ months }));

    expect(result?.months).toHaveLength(6);
    for (const month of result!.months) {
      expect(month.rows[0]).toMatchObject({ budgetAmount: 500000, projectedSpent: 250000, projectedAvailable: 250000 });
    }
    expect(result?.months.map((month) => month.isFuture)).toEqual([false, true, true, true, true, true]);
  });

  it('asks the projection from the current month when no month is given', () => {
    repository.projection(null, 3).subscribe();

    const request = http.expectOne((req) => req.url === `${URL}/projection`);
    expect(request.request.params.has('year')).toBe(false);
    expect(request.request.params.has('month')).toBe(false);
    expect(request.request.params.get('months')).toBe('3');
    request.flush(ok({ months: [] }));
  });

  it('translates BUDGET_PROJECTION_MONTHS_INVALID', () => {
    let error: unknown;
    repository.projection(NOVEMBER, 13).subscribe({ error: (value) => (error = value) });

    http
      .expectOne((req) => req.url === `${URL}/projection`)
      .flush(failure(BudgetErrorCode.ProjectionMonthsInvalid), { status: 400, statusText: 'Bad Request' });

    expect(error).toBeInstanceOf(BudgetError);
    expect((error as BudgetError).code).toBe(BudgetErrorCode.ProjectionMonthsInvalid);
    expect((error as BudgetError).message).toBe('The projection must cover 1 to 12 months.');
  });

  it('rejects a source the app does not know', () => {
    let error: unknown;
    repository.summary(NOVEMBER).subscribe({ error: (value) => (error = value) });

    http
      .expectOne((req) => req.url === `${URL}/summary`)
      .flush(ok({ year: 2026, month: 11, isClosed: false, rows: [{ ...ROW_DTO, source: 'weekly' }], totals: [] }));

    expect(error).toBeInstanceOf(BudgetError);
    expect((error as BudgetError).code).toBeNull();
  });

  it('sets the recurring limit from a month on', () => {
    repository.saveRecurring({ categoryId: 1, currencyId: 1 }, 900000, NOVEMBER).subscribe();

    const request = http.expectOne(`${URL}/recurring`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ categoryId: 1, currencyId: 1, amount: 900000, fromYear: 2026, fromMonth: 11 });
    request.flush(ok({}));
  });

  it('removes the recurring limit from a month on', () => {
    let done = false;
    repository.removeRecurring({ categoryId: 1, currency: 'USD', currencyId: 2 }, NOVEMBER).subscribe(() => (done = true));

    const request = http.expectOne((req) => req.url === `${URL}/recurring/1`);
    expect(request.request.method).toBe('DELETE');
    expect(request.request.params.get('currencyId')).toBe('2');
    expect(request.request.params.get('fromYear')).toBe('2026');
    expect(request.request.params.get('fromMonth')).toBe('11');
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(done).toBe(true);
  });

  it('saves and removes the limit of a single month', () => {
    repository.saveMonth(NOVEMBER, { categoryId: 6, currencyId: 1 }, 0).subscribe();
    const save = http.expectOne(`${URL}/2026/11`);
    expect(save.request.method).toBe('PUT');
    expect(save.request.body).toEqual({ categoryId: 6, currencyId: 1, amount: 0 });
    save.flush(ok({}));

    repository.removeMonth(NOVEMBER, { categoryId: 6, currency: 'COP', currencyId: 1 }).subscribe();
    const remove = http.expectOne((req) => req.url === `${URL}/2026/11/6`);
    expect(remove.request.method).toBe('DELETE');
    expect(remove.request.params.get('currencyId')).toBe('1');
    remove.flush(ok(null));
  });

  it('keeps a known backend code with its translated copy', () => {
    let error: unknown;
    repository
      .saveMonth(NOVEMBER, { categoryId: 6, currencyId: 1 }, 10)
      .subscribe({ error: (value) => (error = value) });

    http.expectOne(`${URL}/2026/11`).flush(failure(BudgetErrorCode.PeriodClosed), { status: 409, statusText: 'Conflict' });

    expect(error).toBeInstanceOf(BudgetError);
    expect((error as BudgetError).code).toBe(BudgetErrorCode.PeriodClosed);
    expect((error as BudgetError).message).toContain('This month is closed');
  });
});

describe('BudgetCategoryOptionsHttpRepository', () => {
  it('reads every category and keeps only expense and transfer types', () => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), BudgetCategoryOptionsHttpRepository],
    });
    const http = TestBed.inject(HttpTestingController);
    let result: unknown;
    TestBed.inject(BudgetCategoryOptionsHttpRepository)
      .list()
      .subscribe((value) => (result = value));

    const request = http.expectOne((req) => req.url === CATEGORIES_URL);
    expect(request.request.params.get('status')).toBe('all');
    request.flush(
      ok([
        { id: 1, name: 'Mercado', isActive: true, transactionTypeId: 2 },
        { id: 2, name: 'Ahorro', isActive: false, transactionTypeId: 3 },
        { id: 3, name: 'Salario', isActive: true, transactionTypeId: 1 },
      ]),
    );

    expect(result).toEqual([
      { id: 1, name: 'Mercado', type: 'expense', isActive: true },
      { id: 2, name: 'Ahorro', type: 'transfer', isActive: false },
      { id: 3, name: 'Salario', type: null, isActive: true },
    ]);
    http.verify();
  });
});

describe('BudgetMovementsHttpRepository', () => {
  let http: HttpTestingController;
  let repository: BudgetMovementsHttpRepository;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), BudgetMovementsHttpRepository],
    });
    http = TestBed.inject(HttpTestingController);
    repository = TestBed.inject(BudgetMovementsHttpRepository);
  });

  afterEach(() => http.verify());

  it('asks the month of the category and keeps only standard accounts in that currency', () => {
    let result: unknown;
    repository.list(NOVEMBER, { categoryId: 4, currency: 'COP', currencyId: 1 }, 'expense').subscribe((value) => (result = value));

    const transactions = http.expectOne((req) => req.url === TRANSACTIONS_URL);
    expect(transactions.request.params.get('categoryId')).toBe('4');
    expect(transactions.request.params.get('type')).toBe('expense');
    expect(transactions.request.params.get('fromDate')).toBe('2026-11-01T05:00:00.000Z');
    expect(transactions.request.params.get('toDate')).toBe('2026-12-01T04:59:59.999Z');
    expect(transactions.request.params.get('page')).toBe('1');
    transactions.flush(
      ok({
        items: [
          { id: 1, amount: 30000, date: '2026-11-03T15:00:00Z', fromAccountId: 2, description: 'Mercado' },
          { id: 2, amount: 90000, date: '2026-11-04T15:00:00Z', fromAccountId: 9, description: 'Con tarjeta' },
          { id: 3, amount: 20, date: '2026-11-05T15:00:00Z', fromAccountId: 8, description: 'En dólares' },
          { id: 4, amount: 5000, date: '2026-11-06T15:00:00Z', fromAccountId: null, description: null },
          { id: 5, amount: 7000, date: '2026-11-07T15:00:00Z', fromAccountId: 3, description: null },
        ],
      }),
    );
    http.expectOne(ACCOUNTS_URL).flush(
      ok([
        { id: 2, name: 'Bancolombia', currency: 'COP', kind: 'standard' },
        { id: 9, name: 'Visa', currency: 'COP', kind: 'credit_card' },
        { id: 8, name: 'Wise', currency: 'USD', kind: 'standard' },
        // Sin `kind` (backend anterior) la cuenta es normal.
        { id: 3, name: 'Nequi', currency: 'COP' },
      ]),
    );

    expect(result).toEqual([
      { transactionId: 1, description: 'Mercado', accountName: 'Bancolombia', date: '2026-11-03T15:00:00Z', amount: 30000 },
      { transactionId: 5, description: null, accountName: 'Nequi', date: '2026-11-07T15:00:00Z', amount: 7000 },
    ]);
  });

  it('translates a backend failure', () => {
    let error: unknown;
    repository.list(NOVEMBER, { categoryId: 4, currency: 'COP', currencyId: 1 }, 'expense').subscribe({ error: (value) => (error = value) });

    http.expectOne((req) => req.url === TRANSACTIONS_URL).flush(failure('SOMETHING_ELSE'), { status: 500, statusText: 'Error' });
    // forkJoin cancela la otra petición al fallar la primera.
    http.match(ACCOUNTS_URL);

    expect(error).toBeInstanceOf(BudgetError);
  });

  it('does not silently truncate category movements after 2,000 results', () => {
    let result: BudgetMovement[] | undefined;
    repository.list(NOVEMBER, { categoryId: 4, currency: 'COP', currencyId: 1 }, 'expense').subscribe((value) => (result = value));

    const flushPage = (request: TestRequest, page: number) => {
      const start = (page - 1) * 50;
      const count = Math.min(50, 2001 - start);
      request.flush(
        ok({
          totalItems: 2001,
          items: Array.from({ length: count }, (_, index) => ({
            id: start + index + 1,
            amount: 100,
            date: '2026-11-03T15:00:00Z',
            fromAccountId: 2,
            description: null,
          })),
        }),
      );
    };
    flushPage(http.expectOne((req) => req.url === TRANSACTIONS_URL && req.params.get('page') === '1'), 1);
    http.expectOne(ACCOUNTS_URL).flush(ok([{ id: 2, name: 'Cuenta', currency: 'COP', kind: 'standard' }]));
    for (let page = 2; page <= 41; page++) {
      const requests = http.match((req) => req.url === TRANSACTIONS_URL && req.params.get('page') === String(page));
      expect(requests, `expected page ${page} to be requested`).toHaveLength(1);
      flushPage(requests[0], page);
    }

    expect(result).toHaveLength(2001);
    expect(result?.at(-1)?.transactionId).toBe(2001);
  });
});
