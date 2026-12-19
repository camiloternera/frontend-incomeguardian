import { TestBed } from '@angular/core/testing';
import { BudgetCategoryOptionsRepository, BudgetRepository } from '../domain/budget.repository';
import { BudgetAccountOptionsRepository, BudgetPlanRepository } from '../domain/budget-plan.repository';
import { BudgetPlanInput } from '../domain/budget-plan';
import {
  FakeBudgetAccountOptionsRepository,
  FakeBudgetCategoryOptionsRepository,
  FakeBudgetPlanRepository,
  FakeBudgetRepository,
  budgetPlan,
  planStatus,
} from '../presentation/budget-repository.fake';
import { BUDGET_USE_CASES } from '../budgets.providers';
import {
  AcknowledgeBudgetPlanAlertUseCase,
  GetBudgetPlanProjectionUseCase,
  ListBudgetAccountOptionsUseCase,
  ListBudgetPlanAlertsUseCase,
  RemoveBudgetPlanUseCase,
  SaveBudgetPlanUseCase,
} from './budget-plan-use-cases';

const NOVEMBER = { year: 2026, month: 11 };

const INPUT: BudgetPlanInput = {
  name: '  Hogar ',
  scope: 'categories',
  metric: 'monthlyExpenses',
  currencyId: 1,
  amount: 1500000,
  isRecurring: true,
  start: NOVEMBER,
  end: null,
  categoryIds: [1, 4],
  accountIds: [],
  alertsEnabled: true,
  warningPercent: 70,
  criticalPercent: 90,
};

describe('budget plan use cases', () => {
  let plans: FakeBudgetPlanRepository;

  beforeEach(() => {
    plans = new FakeBudgetPlanRepository();
    TestBed.configureTestingModule({
      providers: [
        { provide: BudgetRepository, useClass: FakeBudgetRepository },
        { provide: BudgetCategoryOptionsRepository, useClass: FakeBudgetCategoryOptionsRepository },
        { provide: BudgetPlanRepository, useValue: plans },
        { provide: BudgetAccountOptionsRepository, useClass: FakeBudgetAccountOptionsRepository },
        ...BUDGET_USE_CASES,
      ],
    });
  });

  it('creates a new plan and updates an existing one, with the name trimmed', () => {
    const save = TestBed.inject(SaveBudgetPlanUseCase);

    save.execute(INPUT).subscribe();
    save.execute({ ...INPUT, amount: 2000000 }, 7).subscribe();

    expect(plans.calls.map((call) => call.action)).toEqual(['create', 'update']);
    expect((plans.calls[0].args[0] as BudgetPlanInput).name).toBe('Hogar');
    expect(plans.calls[1].args[0]).toBe(7);
  });

  it('removes a plan by id', () => {
    TestBed.inject(RemoveBudgetPlanUseCase).execute(7).subscribe();

    expect(plans.calls).toEqual([{ action: 'remove', args: [7] }]);
  });

  it('keeps only monthly spending and obligations in the projection', () => {
    const global = budgetPlan({ id: 1, name: 'Global' });
    const cards = budgetPlan({ id: 2, name: 'TC Nu', metric: 'cardPurchases' });
    const debt = budgetPlan({ id: 3, name: 'Deuda', metric: 'debtObligations' });
    plans.months['2026-11'] = { ...NOVEMBER, isClosed: false, isFuture: false, plans: [global, cards, debt].map((plan) => planStatus(plan, NOVEMBER)) };
    let names: string[] = [];

    TestBed.inject(GetBudgetPlanProjectionUseCase)
      .execute(NOVEMBER)
      .subscribe((value) => (names = value.months[0].plans.map((status) => status.plan.name)));

    expect(names).toEqual(['Global', 'Deuda']);
    expect(plans.projectionRequests).toEqual([{ from: NOVEMBER, months: 6 }]);
  });

  it('lists the alerts with the most severe first and acknowledges a threshold', () => {
    const alert = { name: 'X', metric: 'monthlyExpenses' as const, currency: 'COP', ...NOVEMBER, usagePercentage: 75, consumption: 75, limit: 100, overrun: 0 };
    plans.alertsByMonth['2026-11'] = [
      { ...alert, planId: 1, threshold: 70, level: 'warning' },
      { ...alert, planId: 2, threshold: 100, level: 'exceeded' },
      { ...alert, planId: 3, threshold: 90, level: 'critical' },
    ];
    let order: number[] = [];

    TestBed.inject(ListBudgetPlanAlertsUseCase)
      .execute(NOVEMBER)
      .subscribe((items) => (order = items.map((item) => item.planId)));
    TestBed.inject(AcknowledgeBudgetPlanAlertUseCase).execute({ planId: 1, ...NOVEMBER, threshold: 70 }).subscribe();

    expect(order).toEqual([2, 3, 1]);
    expect(plans.calls).toEqual([{ action: 'acknowledge', args: [1, { year: 2026, month: 11, threshold: 70 }] }]);
    expect(plans.alertsByMonth['2026-11'].map((item) => item.planId)).toEqual([2, 3]);
  });

  it('lists only active accounts, by name', () => {
    let names: string[] = [];
    TestBed.inject(ListBudgetAccountOptionsUseCase)
      .execute()
      .subscribe((items) => (names = items.map((item) => item.name)));

    expect(names).toEqual(['Bancolombia', 'Cuenta USD', 'Nequi', 'TC Nu', 'TC Visa']);
  });
});
