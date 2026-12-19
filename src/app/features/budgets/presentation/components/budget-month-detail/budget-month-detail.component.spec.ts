import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { LanguageService } from '@core/i18n/language.service';
import { ListBudgetMovementsUseCase } from '../../../application/budget-use-cases';
import { BudgetInstallment, BudgetRow } from '../../../domain/budget';
import { BudgetError } from '../../../domain/budget-error';
import { BudgetMovementsRepository } from '../../../domain/budget.repository';
import { FakeBudgetMovementsRepository, budgetRow } from '../../budget-repository.fake';
import { BudgetMonthDetailComponent } from './budget-month-detail.component';

const NOVEMBER = { year: 2026, month: 11 };

function installment(overrides: Partial<BudgetInstallment> & Pick<BudgetInstallment, 'transactionId'>): BudgetInstallment {
  return {
    description: 'Televisor',
    number: 2,
    installments: 6,
    accountId: 9,
    accountName: 'Visa Oro',
    purchaseDate: '2026-10-20',
    dueDate: '2026-11-02',
    amount: 50000,
    isScheduled: false,
    ...overrides,
  };
}

describe('BudgetMonthDetailComponent', () => {
  let movements: FakeBudgetMovementsRepository;
  let fixture: ComponentFixture<BudgetMonthDetailComponent>;

  beforeEach(async () => {
    localStorage.clear();
    movements = new FakeBudgetMovementsRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting(), BudgetMonthDetailComponent],
      providers: [
        provideRouter([]),
        ListBudgetMovementsUseCase,
        { provide: BudgetMovementsRepository, useValue: movements },
      ],
    }).compileComponents();
  });

  async function render(row: BudgetRow, month = NOVEMBER): Promise<HTMLElement> {
    fixture = TestBed.createComponent(BudgetMonthDetailComponent);
    fixture.componentRef.setInput('row', row);
    fixture.componentRef.setInput('month', month);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    return fixture.nativeElement as HTMLElement;
  }

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function lines(element: HTMLElement): string[] {
    return [...element.querySelectorAll('[data-testid="budget-spent-lines"] li')].map((item) => text(item));
  }

  function value(element: HTMLElement, testId: string): string {
    return text(element.querySelector(`[data-testid="${testId}"]`));
  }

  it('Case 1: an installment consumes the budget without changing the limit', async () => {
    // Límite 400.000; una cuota de 200.000 vence este mes.
    const element = await render(
      budgetRow({
        categoryId: 1,
        categoryName: 'Hogar',
        budgetAmount: 400000,
        recurringAmount: 400000,
        spentAmount: 200000,
        installmentsSpent: 200000,
        installments: [installment({ transactionId: 41, amount: 200000 })],
      }),
    );

    expect(text(element.querySelector('#budget-breakdown-title'))).toContain('How November 2026 is going');
    expect(value(element, 'breakdown-limit')).toBe('COP 400,000');
    expect(value(element, 'breakdown-spent')).toBe('COP 200,000');
    expect(value(element, 'breakdown-installments')).toBe('COP 200,000');
    expect(value(element, 'breakdown-remaining')).toBe('COP 200,000');
    expect(element.querySelector('[data-testid="breakdown-overrun"]')).toBeNull();
    expect(value(element, 'breakdown-note')).toContain('purchases and installments use it, but never change it');
  });

  it('Case 2: shows a negative remaining budget and the overrun', async () => {
    const element = await render(
      budgetRow({ categoryId: 1, categoryName: 'Hogar', budgetAmount: 400000, spentAmount: 450000 }),
    );

    expect(value(element, 'breakdown-limit')).toBe('COP 400,000');
    expect(value(element, 'breakdown-spent')).toBe('COP 450,000');
    expect(value(element, 'breakdown-remaining')).toBe('-COP 50,000');
    expect(value(element, 'breakdown-overrun')).toBe('COP 50,000');
  });

  it('separates recognized, scheduled and projected spending', async () => {
    const element = await render(
      budgetRow({
        categoryId: 1,
        categoryName: 'Hogar',
        budgetAmount: 500000,
        spentAmount: 300000,
        scheduledAmount: 250000,
        recognizedAmount: 50000,
        estimatedInterest: 12000,
        projectedSpent: 312000,
        projectedAvailable: 188000,
        installments: [installment({ transactionId: 41, amount: 250000, isScheduled: true })],
      }),
    );

    expect(value(element, 'breakdown-recognized')).toBe('COP 50,000');
    expect(value(element, 'breakdown-scheduled')).toBe('+ COP 250,000');
    expect(value(element, 'breakdown-interest')).toBe('+ COP 12,000');
    expect(value(element, 'breakdown-projected')).toBe('COP 312,000');
    expect(value(element, 'breakdown-projected-remaining')).toBe('COP 188,000');
    expect(element.querySelector('[data-testid="spent-line-scheduled"]')?.textContent?.trim()).toBe('Scheduled');
  });

  it('says there is no budget and hides the remaining for a category without limit', async () => {
    const element = await render(budgetRow({ categoryId: 5, categoryName: 'Salud', source: 'none', spentAmount: 38200 }));

    expect(value(element, 'breakdown-limit')).toBe('No budget');
    expect(element.querySelector('[data-testid="breakdown-remaining"]')).toBeNull();
    expect(element.querySelector('[data-testid="breakdown-overrun"]')).toBeNull();
    expect(element.querySelector('[data-testid="breakdown-scheduled"]')).toBeNull();
  });

  it('asks the standard account movements of the category, month and currency', async () => {
    await render(budgetRow({ categoryId: 4, categoryName: 'Mercado', currency: 'USD', categoryType: 'expense' }));

    expect(movements.requested).toEqual([{ month: NOVEMBER, key: { categoryId: 4, currency: 'USD', currencyId: 2 }, type: 'expense' }]);
  });

  it('does not ask for movements when the category type is unknown', async () => {
    const element = await render(budgetRow({ categoryId: 4, categoryName: 'Rara', categoryType: null }));

    expect(movements.requested).toEqual([]);
    expect(text(element)).toContain('No spending in this category this month yet.');
  });

  it('joins the installments and the movements, newest first', async () => {
    movements.movements = [
      { transactionId: 7, description: 'Mercado', accountName: 'Bancolombia', date: '2026-11-03T15:00:00Z', amount: 30000 },
    ];
    const element = await render(
      budgetRow({
        categoryId: 1,
        categoryName: 'Hogar',
        installments: [
          installment({ transactionId: 41, purchaseDate: '2026-10-20', dueDate: '2026-11-02' }),
          installment({ transactionId: 44, description: 'Audífonos', number: 1, installments: 1, purchaseDate: '2026-11-08', dueDate: '2026-11-25', amount: 20000 }),
        ],
      }),
    );

    expect(lines(element)).toEqual([
      expect.stringContaining('Audífonos'),
      expect.stringContaining('Mercado'),
      expect.stringContaining('Televisor'),
    ]);
    const [single, movement, purchase] = lines(element);
    expect(single).toContain('1 installment');
    expect(single).toContain('Visa Oro');
    expect(movement).toContain('Bancolombia');
    expect(movement).toContain('30,000');
    expect(purchase).toContain('Installment 2 of 6');
    expect(purchase).toContain('due Nov 2');
    expect(element.querySelector('[data-testid="budget-spent-lines"] a[href="/transactions/41"]')).toBeTruthy();
    expect(element.querySelector('[data-testid="budget-spent-lines"] a[href="/transactions/7"]')).toBeTruthy();
  });

  it('says when nothing counts this month', async () => {
    const element = await render(budgetRow({ categoryId: 1, categoryName: 'Hogar' }));

    expect(element.querySelector('[data-testid="budget-spent-lines"]')).toBeNull();
    expect(text(element)).toContain('No spending in this category this month yet.');
  });

  it('shows the error of the movements', async () => {
    movements.failWith = new BudgetError('Could not load the movements');
    const element = await render(budgetRow({ categoryId: 1, categoryName: 'Hogar' }));

    expect(text(element.querySelector('[data-testid="budget-spent-error"]'))).toBe('Could not load the movements');
  });

  it('asks again when the month changes', async () => {
    await render(budgetRow({ categoryId: 1, categoryName: 'Hogar' }));

    fixture.componentRef.setInput('month', { year: 2026, month: 12 });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(movements.requested.map((request) => request.month)).toEqual([NOVEMBER, { year: 2026, month: 12 }]);
  });

  it('translates the detail into Spanish', async () => {
    TestBed.inject(LanguageService).setLanguage('es-CO');
    const element = await render(
      budgetRow({
        categoryId: 1,
        categoryName: 'Hogar',
        budgetAmount: 400000,
        spentAmount: 450000,
        installments: [installment({ transactionId: 41 })],
      }),
    );

    expect(text(element.querySelector('#budget-spent-title'))).toBe('Lo que consume este mes');
    expect(value(element, 'breakdown-overrun')).toContain('50.000');
    expect(text(element.querySelector('[data-testid="budget-spent-lines"]'))).toContain('Cuota 2 de 6');
    expect(text(element.querySelector('[data-testid="budget-spent-lines"]'))).toContain('vence el');
    expect(text(element.querySelector('[data-testid="budget-breakdown"]'))).toContain('Presupuesto restante');
  });
});
