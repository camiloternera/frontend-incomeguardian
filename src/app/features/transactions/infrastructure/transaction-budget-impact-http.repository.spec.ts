import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { environment } from '@env/environment';
import { GetBudgetPlanImpactUseCase } from '../application/transaction-use-cases';
import { BudgetPlanImpactItem, BudgetPlanImpactRequest } from '../domain/budget-plan-impact';
import { TransactionBudgetImpactRepository } from '../domain/transaction.repository';
import { TransactionBudgetImpactHttpRepository } from './transaction-budget-impact-http.repository';

const URL = `${environment.apiUrl}/api/v1/budget-plans/impact`;

const REQUEST: BudgetPlanImpactRequest = {
  type: 'expense',
  fromAccountId: 20,
  toAccountId: null,
  categoryId: 1,
  amount: 240000,
  date: '2026-11-10T17:00:00.000Z',
  installments: 12,
  annualInterestRate: 24,
  advanceFee: null,
  excludeTransactionId: 5,
};

const ITEM_DTO = {
  planId: 3,
  name: 'Nuevas compras TC Nu',
  scope: 'accounts',
  metric: 'cardPurchases',
  currency: 'COP',
  year: 2026,
  month: 11,
  dueDate: null,
  limit: 500000,
  currentConsumption: 230000,
  added: 240000,
  projectedConsumption: 470000,
  remaining: 30000,
  usagePercentage: 94,
  overrun: 0,
  exceedsBy: 0,
  alertLevelBefore: 'none',
  alertLevelAfter: 'critical',
  isEstimated: false,
};

describe('TransactionBudgetImpactHttpRepository', () => {
  let repository: TransactionBudgetImpactHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), TransactionBudgetImpactHttpRepository],
    });
    repository = TestBed.inject(TransactionBudgetImpactHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('posts the transaction being written and maps every field of the affected budgets', () => {
    let items: BudgetPlanImpactItem[] = [];
    repository.impact(REQUEST).subscribe((value) => (items = value));

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      transactionTypeId: 2,
      fromAccountId: 20,
      toAccountId: null,
      categoryId: 1,
      amount: 240000,
      date: '2026-11-10T17:00:00.000Z',
      installments: 12,
      annualInterestRate: 24,
      advanceFee: null,
      excludeTransactionId: 5,
    });
    request.flush({
      isSuccess: true,
      data: {
        items: [
          ITEM_DTO,
          { ...ITEM_DTO, planId: 4, metric: 'debtObligations', year: 2026, month: 12, dueDate: '2026-12-05', added: 21000, exceedsBy: 1000, overrun: 1000, alertLevelAfter: 'exceeded', isEstimated: true },
          // Desconocidos o sin aporte se descartan.
          { ...ITEM_DTO, planId: 5, metric: 'weekly' },
          { ...ITEM_DTO, planId: 6, added: 0 },
        ],
      },
    });

    expect(items).toEqual([
      {
        planId: 3,
        name: 'Nuevas compras TC Nu',
        metric: 'cardPurchases',
        currency: 'COP',
        year: 2026,
        month: 11,
        dueDate: null,
        limit: 500000,
        currentConsumption: 230000,
        added: 240000,
        // Sin los campos de la fase 06, todo lo sumado es reconocido.
        addedRecognized: 240000,
        addedEstimated: 0,
        projectedConsumption: 470000,
        remaining: 30000,
        usagePercentage: 94,
        overrun: 0,
        exceedsBy: 0,
        alertLevelBefore: 'none',
        alertLevelAfter: 'critical',
        recognizedAlertLevelBefore: 'none',
        recognizedAlertLevelAfter: 'critical',
        isEstimated: false,
      },
      expect.objectContaining({ planId: 4, metric: 'debtObligations', dueDate: '2026-12-05', exceedsBy: 1000, alertLevelAfter: 'exceeded', isEstimated: true }),
    ]);
  });

  it('sends the fee of a cash advance so the budgets that count it see it (phase 06)', () => {
    repository.impact({ ...REQUEST, type: 'transfer', toAccountId: 3, categoryId: null, advanceFee: 15000 }).subscribe();

    expect(http.expectOne(URL).request.body).toMatchObject({ transactionTypeId: 3, advanceFee: 15000 });
  });

  it('maps the recognized and the estimated part of what is added (phase 06)', () => {
    let items: BudgetPlanImpactItem[] = [];
    repository.impact(REQUEST).subscribe((value) => (items = value));

    http.expectOne(URL).flush({
      isSuccess: true,
      data: {
        items: [
          {
            ...ITEM_DTO,
            metric: 'debtObligations',
            added: 24500,
            addedRecognized: 20000,
            addedEstimated: 4500,
            isEstimated: true,
            recognizedAlertLevelBefore: 'none',
            recognizedAlertLevelAfter: 'warning',
          },
        ],
      },
    });

    expect(items[0]).toMatchObject({
      added: 24500,
      addedRecognized: 20000,
      addedEstimated: 4500,
      recognizedAlertLevelBefore: 'none',
      recognizedAlertLevelAfter: 'warning',
      alertLevelAfter: 'critical',
    });
  });

  it('sends a cash advance as a transfer', () => {
    repository.impact({ ...REQUEST, type: 'transfer', toAccountId: 3, categoryId: null }).subscribe();

    expect(http.expectOne(URL).request.body).toMatchObject({ transactionTypeId: 3, toAccountId: 3, categoryId: null });
  });

  it('fails when the envelope is not a success, so the notice can stay hidden', () => {
    let failed = false;
    repository.impact(REQUEST).subscribe({ error: () => (failed = true) });

    http.expectOne(URL).flush({ isSuccess: false, data: null, errors: [{ code: 'X' }] }, { status: 400, statusText: 'Bad Request' });

    expect(failed).toBe(true);
  });
});

describe('GetBudgetPlanImpactUseCase', () => {
  it('orders the affected budgets by month and then by name', () => {
    const base = { metric: 'monthlyExpenses' as const, currency: 'COP', dueDate: null, limit: 1, currentConsumption: 0, added: 1, projectedConsumption: 1, remaining: 0, usagePercentage: 100, overrun: 0, exceedsBy: 0, alertLevelBefore: 'none' as const, alertLevelAfter: 'exceeded' as const, isEstimated: false };
    TestBed.configureTestingModule({
      providers: [
        GetBudgetPlanImpactUseCase,
        {
          provide: TransactionBudgetImpactRepository,
          useValue: {
            impact: () =>
              of([
                { ...base, planId: 1, name: 'b', year: 2027, month: 1 },
                { ...base, planId: 2, name: 'Z', year: 2026, month: 12 },
                { ...base, planId: 3, name: 'a', year: 2026, month: 12 },
              ]),
          },
        },
      ],
    });
    let order: number[] = [];

    TestBed.inject(GetBudgetPlanImpactUseCase)
      .execute(REQUEST)
      .subscribe((items) => (order = items.map((item) => item.planId)));

    expect(order).toEqual([3, 2, 1]);
  });
});
