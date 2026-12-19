import { TestBed } from '@angular/core/testing';
import { BudgetCategoryOptionsRepository, BudgetRepository } from '../domain/budget.repository';
import { FakeBudgetCategoryOptionsRepository, FakeBudgetRepository } from '../presentation/budget-repository.fake';
import { BUDGET_USE_CASES } from '../budgets.providers';
import { GetBudgetProjectionUseCase, ListBudgetCategoryOptionsUseCase, SaveBudgetUseCase } from './budget-use-cases';

describe('budget use cases', () => {
  let budgets: FakeBudgetRepository;

  beforeEach(() => {
    budgets = new FakeBudgetRepository();
    TestBed.configureTestingModule({
      providers: [
        { provide: BudgetRepository, useValue: budgets },
        { provide: BudgetCategoryOptionsRepository, useClass: FakeBudgetCategoryOptionsRepository },
        ...BUDGET_USE_CASES,
      ],
    });
  });

  it('saves a recurring limit from the month on, or a limit for that month only', () => {
    const save = TestBed.inject(SaveBudgetUseCase);
    const month = { year: 2026, month: 11 };

    save.execute({ categoryId: 4, currencyId: 1, amount: 1800000, month, scope: 'recurring' }).subscribe();
    save.execute({ categoryId: 6, currencyId: 2, amount: 0, month, scope: 'month' }).subscribe();

    expect(budgets.calls).toEqual([
      { action: 'saveRecurring', args: [{ categoryId: 4, currencyId: 1 }, 1800000, month] },
      { action: 'saveMonth', args: [month, { categoryId: 6, currencyId: 2 }, 0] },
    ]);
  });

  it('lists the categories by name ignoring accents', () => {
    let names: string[] = [];
    TestBed.inject(ListBudgetCategoryOptionsUseCase)
      .execute()
      .subscribe((items) => (names = items.map((item) => item.name)));

    expect(names.slice(0, 3)).toEqual(['Ahorro para viaje', 'Alimentación', 'Gimnasio']);
  });

  it('asks a six-month projection by default and never writes budgets', () => {
    const projection = TestBed.inject(GetBudgetProjectionUseCase);
    let count = 0;

    projection.execute({ year: 2026, month: 11 }).subscribe((value) => (count = value.months.length));
    projection.execute(null, 3).subscribe();

    expect(count).toBe(6);
    expect(budgets.projectionRequests).toEqual([
      { from: { year: 2026, month: 11 }, months: 6 },
      { from: null, months: 3 },
    ]);
    expect(budgets.calls).toEqual([]);
  });
});
