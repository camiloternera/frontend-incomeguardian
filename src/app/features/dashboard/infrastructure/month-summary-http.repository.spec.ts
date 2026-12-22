import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslocoService } from '@jsverse/transloco';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { DashboardError, DashboardErrorCode } from '../domain/dashboard-error';
import { MonthSummary } from '../domain/month-summary';
import { MonthSummaryHttpRepository } from './month-summary-http.repository';
import { MonthSummaryDto } from './month-summary.dto';

const URL = `${environment.apiUrl}/api/v1/dashboard/summary`;

function ok<T>(data: T) {
  return { data, isSuccess: true, message: 'ok', errors: [] };
}

function failure(code: string, message = 'Backend message') {
  return { data: null, isSuccess: false, message: '', errors: [{ code, message }] };
}

describe('MonthSummaryHttpRepository', () => {
  let repository: MonthSummaryHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), MonthSummaryHttpRepository],
    });
    repository = TestBed.inject(MonthSummaryHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('R3 subtracts voluntary reserves when available is missing', () => {
    let available: number | undefined;
    repository.summary({ year: 2026, month: 11 }).subscribe((summary) => {
      available = summary.currencies[0].availableToSpend;
    });
    const dto: MonthSummaryDto = {
      year: 2026,
      month: 11,
      currencies: [{ currency: 'COP', income: 0, incomePayments: 0, spent: 0, cash: 1000, committed: 200, voluntaryReserves: 300, available: null }],
    };
    http.expectOne((req) => req.url === URL).flush(ok(dto));

    expect(available).toBe(500);
  });

  it('asks for the year and month without a horizon and maps every figure of the contract', () => {
    let result: unknown;
    repository.summary({ year: 2026, month: 11 }).subscribe((value) => (result = value));

    const request = http.expectOne((req) => req.url === URL);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('year')).toBe('2026');
    expect(request.request.params.get('month')).toBe('11');
    expect(request.request.params.has('horizon')).toBe(false);

    const categories = [
      { categoryId: 1, name: 'Vivienda', type: 'expense', spent: 1_150_000 },
      // Gastos sin categoría: llegan con categoryId nulo y se conservan así.
      { categoryId: null, name: 'Sin categorizar', type: 'expense', spent: 550_000 },
    ];
    const dto: MonthSummaryDto = {
      year: 2026,
      month: 11,
      today: '2026-11-08',
      horizon: {
        type: 'EndOfMonth',
        requestedType: 'NextIncome',
        startDate: '2026-11-08',
        endDate: '2026-11-30',
        isFallback: true,
        expectedIncomeDay: null,
        nextIncomeDate: null,
      },
      currencies: [
        {
          currency: 'COP',
          income: 4_500_000,
          incomePayments: 2,
          spent: 1_700_000,
          committed: 200_000,
          available: 3_800_000,
          cash: 4_000_000,
          balance: 2_800_000,
          economicExpenses: 3_900_000,
          economicResult: 600_000,
          cushionBalance: 3_000_000,
          totalDebt: 2_400_000,
          voluntaryReserves: 0,
          committedEstimated: 0,
          expenseBreakdown: {
            direct: 1_500_000,
            installmentPrincipal: 200_000,
            interest: 0,
            fees: 0,
            taxes: 0,
            total: 1_700_000,
            estimatedInterest: 0,
          },
          obligations: [
            {
              source: 'card_statement',
              accountId: 9,
              accountName: 'Visa',
              statementYear: 2026,
              statementMonth: 11,
              dueDate: '2026-11-25',
              amount: 200_000,
              estimatedInterest: 0,
              isOverdue: false,
            },
          ],
          flow: {
            income: 4_500_000,
            expenses: 1_500_000,
            cardPayments: 0,
            toCushion: 0,
            fromCushion: 0,
            cardAdvances: 0,
            taxes: 2_676,
            outflow: 1_500_000,
            net: 3_000_000,
            inflow: 4_500_000,
          },
          history: [{ year: 2026, month: 11, income: 4_500_000, spent: 1_700_000, flowIncome: 4_500_000, outflow: 1_500_000, inflow: 4_500_000 }],
          categories,
        },
      ],
    };
    request.flush(ok(dto));

    expect(result).toEqual({
      year: 2026,
      month: 11,
      today: '2026-11-08',
      horizon: {
        type: 'EndOfMonth',
        requestedType: 'NextIncome',
        startDate: '2026-11-08',
        endDate: '2026-11-30',
        isFallback: true,
        expectedIncomeDay: null,
        nextIncomeDate: null,
        nextIncomeSource: null,
        awaitedIncomeDate: null,
        lookAheadEndDate: null,
        pendingIncomes: [],
      },
      currencies: [
        {
          currency: 'COP',
          income: 4_500_000,
          incomePayments: 2,
          incompleteProjections: 0,
          dueAfterHorizon: null,
          spent: 1_700_000,
          balance: 2_800_000,
          economicExpenses: 3_900_000,
          economicResult: 600_000,
          operatingCash: 4_000_000,
          cushionBalance: 3_000_000,
          totalDebt: 2_400_000,
          // Backend anterior a la fase 06: sin interés estimado, nada es estimado.
          totalDebtEstimated: 0,
          committed: 200_000,
          committedEstimated: 0,
          voluntaryReserves: 0,
          availableToSpend: 3_800_000,
          availableIsEstimated: false,
          breakdown: {
            direct: 1_500_000,
            installmentPrincipal: 200_000,
            interest: 0,
            fees: 0,
            taxes: 0,
            total: 1_700_000,
            estimatedInterest: 0,
          },
          obligations: [
            {
              accountId: 9,
              accountName: 'Visa',
              statementYear: 2026,
              statementMonth: 11,
              dueDate: '2026-11-25',
              amount: 200_000,
              estimatedInterest: 0,
              isOverdue: false,
            },
          ],
          flow: {
            income: 4_500_000,
            expenses: 1_500_000,
            cardPayments: 0,
            toCushion: 0,
            fromCushion: 0,
            cardAdvances: 0,
            taxes: 2_676,
            taxRefunds: 0,
            inflow: 4_500_000,
            outflow: 1_500_000,
            net: 3_000_000,
          },
          history: [{ year: 2026, month: 11, income: 4_500_000, spent: 1_700_000, inflow: 4_500_000, outflow: 1_500_000 }],
          categories,
          recurring: null,
        },
      ],
      uncategorized: 0,
    });
  });

  it('sends the horizon, and the end date only for a custom date', () => {
    repository.summary({ year: 2026, month: 12 }, { type: 'Next30Days' }).subscribe();
    const rolling = http.expectOne((req) => req.url === URL);
    expect(rolling.request.params.get('horizon')).toBe('Next30Days');
    expect(rolling.request.params.has('horizonEnd')).toBe(false);
    rolling.flush(ok({ year: 2026, month: 12, currencies: [] }));

    repository.summary({ year: 2026, month: 12 }, { type: 'CustomDate', endDate: '2027-01-15' }).subscribe();
    const custom = http.expectOne((req) => req.url === URL);
    expect(custom.request.params.get('horizon')).toBe('CustomDate');
    expect(custom.request.params.get('horizonEnd')).toBe('2027-01-15');
    custom.flush(ok({ year: 2026, month: 12, currencies: [] }));
  });

  it('keeps a negative available as it comes and never recomputes it', () => {
    let result: { currencies: { availableToSpend: number }[] } | undefined;
    repository.summary({ year: 2026, month: 12 }).subscribe((value) => (result = value));

    http.expectOne((req) => req.url === URL).flush(
      ok({
        year: 2026,
        month: 12,
        currencies: [{ currency: 'COP', income: 0, incomePayments: 0, spent: 0, committed: 2_530_000, available: -530_000, cash: 2_000_000 }],
      }),
    );

    expect(result!.currencies[0].availableToSpend).toBe(-530_000);
  });

  it('maps the estimated part of the debt and whether the available depends on estimated interest (phase 06)', () => {
    let result: { currencies: { totalDebtEstimated: number; availableIsEstimated: boolean; committedEstimated: number }[] } | undefined;
    repository.summary({ year: 2026, month: 12 }).subscribe((value) => (result = value));

    http.expectOne((req) => req.url === URL).flush(
      ok({
        year: 2026,
        month: 12,
        currencies: [
          {
            currency: 'COP',
            income: 0,
            incomePayments: 0,
            spent: 0,
            committed: 342_500,
            committedEstimated: 42_500,
            totalDebt: 900_000,
            totalDebtEstimated: 42_500,
            available: 157_500,
            availableIsEstimated: true,
            cash: 500_000,
          },
          // Sin el campo, el disponible es estimado si el comprometido tiene interés estimado.
          { currency: 'USD', income: 0, incomePayments: 0, spent: 0, committed: 100, committedEstimated: 5, available: 0, cash: 100 },
        ],
      }),
    );

    expect(result!.currencies[0]).toMatchObject({ totalDebtEstimated: 42_500, availableIsEstimated: true, committedEstimated: 42_500 });
    expect(result!.currencies[1]).toMatchObject({ totalDebtEstimated: 0, availableIsEstimated: true });
  });

  it('maps how many financed purchases have an incomplete projection (phase 07), 0 without the field', () => {
    let result: { currencies: { incompleteProjections: number }[] } | undefined;
    repository.summary({ year: 2026, month: 12 }).subscribe((value) => (result = value));

    http.expectOne((req) => req.url === URL).flush(
      ok({
        year: 2026,
        month: 12,
        currencies: [
          { currency: 'COP', income: 0, incomePayments: 0, spent: 0, committed: 0, available: 0, cash: 0, incompleteProjections: 2 },
          { currency: 'USD', income: 0, incomePayments: 0, spent: 0, committed: 0, available: 0, cash: 0 },
        ],
      }),
    );

    expect(result!.currencies[0].incompleteProjections).toBe(2);
    expect(result!.currencies[1].incompleteProjections).toBe(0);
  });

  it('keeps the confirmed statement interest without a purchase (transactionId null)', () => {
    let result: { items: { transactionId: number | null; description: string | null }[] } | undefined;
    repository.monthlyExpenses({ year: 2026, month: 12 }, 'COP').subscribe((value) => (result = value));

    const breakdown = { direct: 0, installmentPrincipal: 0, interest: 40_000, fees: 0, taxes: 0, total: 40_000, estimatedInterest: 0 };
    http.expectOne((req) => req.url === `${environment.apiUrl}/api/v1/dashboard/monthly-expenses`).flush(
      ok({
        year: 2026,
        month: 12,
        currencies: [
          {
            currencyId: 1,
            currency: 'COP',
            breakdown,
            items: [
              {
                component: 'interest',
                transactionId: null,
                installmentCount: 1,
                date: '2026-12-15T05:00:00Z',
                recognitionDate: '2026-12-15',
                description: 'Interés del extracto sin distribuir',
                categoryName: 'Comisiones bancarias',
                accountName: 'Visa',
                amount: 40_000,
                isEstimated: false,
              },
            ],
          },
        ],
      }),
    );

    expect(result!.items).toEqual([expect.objectContaining({ transactionId: null, description: 'Interés del extracto sin distribuir' })]);
  });

  it('reads the monthly spending detail of one currency', () => {
    let result: unknown;
    repository.monthlyExpenses({ year: 2027, month: 1 }, 'COP').subscribe((value) => (result = value));

    const request = http.expectOne((req) => req.url === `${environment.apiUrl}/api/v1/dashboard/monthly-expenses`);
    expect(request.request.params.get('year')).toBe('2027');
    expect(request.request.params.get('month')).toBe('1');
    expect(request.request.params.get('currency')).toBe('COP');
    const breakdown = { direct: 0, installmentPrincipal: 200_000, interest: 0, fees: 0, taxes: 0, total: 200_000, estimatedInterest: 0 };
    request.flush(
      ok({
        year: 2027,
        month: 1,
        currencies: [
          {
            currencyId: 1,
            currency: 'COP',
            breakdown,
            items: [
              {
                component: 'installmentPrincipal',
                transactionId: 5,
                installmentNumber: 1,
                installmentCount: 6,
                date: '2026-12-17T15:00:00Z',
                recognitionDate: '2027-01-10',
                description: 'Nevera',
                categoryId: null,
                categoryName: 'Sin categorizar',
                accountName: 'Visa',
                amount: 200_000,
                isEstimated: false,
              },
              // Un componente desconocido no se inventa: se descarta.
              { ...{ component: 'gmf', transactionId: 6, installmentCount: 1, date: '', recognitionDate: '', categoryName: '', accountName: '', amount: 1, isEstimated: false } },
            ],
          },
        ],
      }),
    );

    expect(result).toEqual({
      currency: 'COP',
      breakdown,
      items: [
        {
          component: 'installmentPrincipal',
          transactionId: 5,
          installmentNumber: 1,
          installmentCount: 6,
          date: '2026-12-17T15:00:00Z',
          recognitionDate: '2027-01-10',
          description: 'Nevera',
          categoryId: null,
          categoryName: 'Sin categorizar',
          accountName: 'Visa',
          amount: 200_000,
          isEstimated: false,
        },
      ],
    });
  });

  it('saves the financial preferences', () => {
    let result: unknown;
    repository.saveFinancialPreferences({ expectedIncomeDay: 25, financialHorizon: 'NextIncome' }).subscribe((value) => (result = value));

    const request = http.expectOne(`${environment.apiUrl}/api/v1/User/preferences/financial`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ expectedIncomeDay: 25, financialHorizon: 'NextIncome' });
    request.flush(ok({ theme: 'forest', language: 'es-CO', cushionGoalMonths: 6, expectedIncomeDay: 25, financialHorizon: 'NextIncome' }));

    expect(result).toEqual({ expectedIncomeDay: 25, financialHorizon: 'NextIncome' });
  });

  it('keeps the horizon error codes and translates them', () => {
    let error: unknown;
    repository.summary({ year: 2026, month: 12 }, { type: 'CustomDate', endDate: '2026-01-01' }).subscribe({ error: (value) => (error = value) });

    http
      .expectOne((req) => req.url === URL)
      .flush(failure(DashboardErrorCode.HorizonEndInvalid), { status: 400, statusText: 'Bad Request' });

    expect((error as DashboardError).code).toBe(DashboardErrorCode.HorizonEndInvalid);
    expect((error as DashboardError).message).toBe('The end date must be today or later.');
  });

  it('treats a missing history or categories as empty lists', () => {
    let result: unknown;
    repository.summary({ year: 2026, month: 11 }).subscribe((value) => (result = value));

    http.expectOne(`${URL}?year=2026&month=11`).flush(
      ok({
        year: 2026,
        month: 11,
        currencies: [
          { currency: 'COP', income: 0, incomePayments: 0, spent: 0, committed: 20_000, history: null, categories: null },
          { currency: 'USD', income: 0, incomePayments: 0, spent: 0, committed: 20 },
        ],
      }),
    );

    expect(result).toEqual(
      expect.objectContaining({
        currencies: [
          expect.objectContaining({ currency: 'COP', history: [], categories: [] }),
          expect.objectContaining({ currency: 'USD', history: [], categories: [] }),
        ],
      }),
    );
  });

  it('drops categories with an unknown type', () => {
    let result: { currencies: { categories: unknown[] }[] } | undefined;
    repository.summary({ year: 2026, month: 11 }).subscribe((value) => (result = value));

    http.expectOne(`${URL}?year=2026&month=11`).flush(
      ok({
        year: 2026,
        month: 11,
        currencies: [
          {
            currency: 'COP',
            income: 6_200_000,
            incomePayments: 3,
            spent: 1_270_000,
            committed: 0,
            history: [{ year: 2026, month: 11, income: 6_200_000, spent: 1_270_000 }],
            categories: [
              { categoryId: 1, name: 'Vivienda', type: 'expense', spent: 1_150_000 },
              { categoryId: 10, name: 'Salario', type: 'income', spent: 50_000 },
              { categoryId: 11, name: 'Rara', type: 'something-new', spent: 10_000 },
              { categoryId: 6, name: 'Ahorro', type: 'transfer', spent: 120_000 },
            ],
          },
        ],
      }),
    );

    expect(result!.currencies[0].categories).toEqual([
      { categoryId: 1, name: 'Vivienda', type: 'expense', spent: 1_150_000 },
      { categoryId: 6, name: 'Ahorro', type: 'transfer', spent: 120_000 },
    ]);
  });

  it('treats missing currencies as an empty month', () => {
    let result: unknown;
    repository.summary({ year: 2026, month: 1 }).subscribe((value) => (result = value));

    http.expectOne(`${URL}?year=2026&month=1`).flush(ok({ year: 2026, month: 1, currencies: null }));

    expect(result).toEqual({ year: 2026, month: 1, today: null, horizon: null, currencies: [], uncategorized: 0 });
  });

  it('maps the recurring projection and the pending incomes of the horizon as the API returns them', () => {
    let result: MonthSummary | undefined;
    repository.summary({ year: 2026, month: 12 }).subscribe((value) => (result = value));

    const recurring = {
      expectedIncome: 4_500_000,
      expectedIncomeCount: 1,
      overdueIncome: 4_500_000,
      overdueIncomeCount: 1,
      knownObligations: 1_500_000,
      knownObligationCount: 1,
      expectedExpenses: 200_000,
      expectedExpenseCount: 2,
      unknownAmountCount: 1,
      excludedCount: 1,
      availableAfterObligations: 300_000,
      availableAfterExpected: 100_000,
    };
    http.expectOne((req) => req.url === URL).flush(
      ok({
        year: 2026,
        month: 12,
        currencies: [{ currency: 'COP', income: 0, incomePayments: 0, spent: 0, cash: 0, committed: 0, recurring }],
        horizon: {
          type: 'NextIncome',
          requestedType: 'NextIncome',
          startDate: '2026-12-22',
          endDate: '2026-12-30',
          isFallback: false,
          expectedIncomeDay: null,
          nextIncomeDate: '2026-12-30',
          nextIncomeSource: 'recurring',
          pendingIncomes: [
            { occurrenceId: 5, name: 'Salario', expectedDate: '2026-12-20T00:00:00', amount: 4_500_000, currencyId: 1, currency: 'COP', isOverdue: true },
            { occurrenceId: 6, name: 'Freelance', expectedDate: '2026-12-22', amount: null, currencyId: 1, currency: 'COP', isOverdue: false },
          ],
        },
      }),
    );

    expect(result?.currencies[0].recurring).toEqual(recurring);
    expect(result?.horizon?.nextIncomeSource).toBe('recurring');
    expect(result?.horizon?.pendingIncomes).toEqual([
      { occurrenceId: 5, name: 'Salario', expectedDate: '2026-12-20', amount: 4_500_000, currency: 'COP', isOverdue: true },
      { occurrenceId: 6, name: 'Freelance', expectedDate: '2026-12-22', amount: null, currency: 'COP', isOverdue: false },
    ]);
  });

  it('maps how many incomes and expenses of the month have no category', () => {
    let result: { uncategorized: number } | undefined;
    repository.summary({ year: 2026, month: 3 }).subscribe((value) => (result = value));

    http.expectOne(`${URL}?year=2026&month=3`).flush(ok({ year: 2026, month: 3, currencies: [], uncategorized: 4 }));

    expect(result?.uncategorized).toBe(4);
  });

  it('keeps the PERIOD_INVALID code and translates it', () => {
    let error: unknown;
    repository.summary({ year: 2026, month: 13 }).subscribe({ error: (value) => (error = value) });

    http
      .expectOne(`${URL}?year=2026&month=13`)
      .flush(failure(DashboardErrorCode.PeriodInvalid), { status: 400, statusText: 'Bad Request' });

    expect(error).toBeInstanceOf(DashboardError);
    expect((error as DashboardError).code).toBe(DashboardErrorCode.PeriodInvalid);
    expect((error as DashboardError).message).toBe('That month is not valid.');
  });

  it('translates the code in the active language', () => {
    TestBed.inject(TranslocoService).setActiveLang('es-CO');
    let error: unknown;
    repository.summary({ year: 2026, month: 13 }).subscribe({ error: (value) => (error = value) });

    http
      .expectOne(`${URL}?year=2026&month=13`)
      .flush(failure(DashboardErrorCode.PeriodInvalid), { status: 400, statusText: 'Bad Request' });

    expect((error as DashboardError).message).toBe('Ese mes no es válido.');
  });

  it('falls back to the backend message and a null code for unknown codes', () => {
    let error: unknown;
    repository.summary({ year: 2026, month: 11 }).subscribe({ error: (value) => (error = value) });

    http
      .expectOne(`${URL}?year=2026&month=11`)
      .flush(failure('HTTP_403', 'Forbidden here.'), { status: 403, statusText: 'Forbidden' });

    expect(error).toBeInstanceOf(DashboardError);
    expect((error as DashboardError).code).toBeNull();
    expect((error as DashboardError).message).toBe('Forbidden here.');
  });

  it('rejects a 2xx whose envelope reports a failure', () => {
    let error: unknown;
    repository.summary({ year: 2026, month: 11 }).subscribe({ error: (value) => (error = value) });

    http.expectOne(`${URL}?year=2026&month=11`).flush(failure(DashboardErrorCode.PeriodInvalid));

    expect(error).toBeInstanceOf(DashboardError);
    expect((error as DashboardError).code).toBe(DashboardErrorCode.PeriodInvalid);
  });
});
