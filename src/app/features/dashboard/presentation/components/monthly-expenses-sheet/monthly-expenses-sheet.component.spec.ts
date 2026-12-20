import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { GetMonthlyExpensesUseCase } from '../../../application/get-month-summary.use-case';
import { DashboardError } from '../../../domain/dashboard-error';
import { MonthlyExpenseDetail } from '../../../domain/month-summary';
import { MonthSummaryRepository } from '../../../domain/month-summary.repository';
import { FakeMonthSummaryRepository, sampleMonthlyExpenses } from '../../month-summary-repository.fake';
import { MonthlyExpensesSheetComponent } from './monthly-expenses-sheet.component';

const MONTH = { year: 2027, month: 1 };

async function render(repository: MonthSummaryRepository, component: 'interest' | null = null, currency = 'COP') {
  // El idioma guardado por otra spec no debe colarse: las aserciones están en inglés.
  localStorage.clear();
  await TestBed.configureTestingModule({
    imports: [MonthlyExpensesSheetComponent, translocoTesting()],
    providers: [GetMonthlyExpensesUseCase, { provide: MonthSummaryRepository, useValue: repository }],
  }).compileComponents();

  const fixture = TestBed.createComponent(MonthlyExpensesSheetComponent);
  fixture.componentRef.setInput('month', MONTH);
  fixture.componentRef.setInput('currency', currency);
  fixture.componentRef.setInput('initialComponent', component);
  fixture.componentRef.setInput('open', true);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();

  return { fixture, element: fixture.nativeElement as HTMLElement };
}

describe('MonthlyExpensesSheetComponent', () => {
  it('R4 identifies EUR amounts instead of presenting an unqualified dollar value', async () => {
    const repository = new FakeMonthSummaryRepository();
    vi.spyOn(repository, 'monthlyExpenses').mockImplementation(() => {
      const detail = sampleMonthlyExpenses(MONTH, 'COP');
      return of({ ...detail, currency: 'EUR', items: [{ ...detail.items[0], amount: 123.45 }] });
    });
    const { element } = await render(repository, null, 'EUR');
    const group = element.querySelector('[data-testid="monthly-expenses-group"]')!;
    expect(group.textContent).toContain('123.45');
    // Código visible o símbolo inequívoco: cualquiera de los dos identifica la moneda.
    expect(element.textContent).toMatch(/EUR|€/);
  });

  it('groups the items by component with the confirmed total of each one', async () => {
    const { element } = await render(new FakeMonthlyRepository());
    const groups = [...element.querySelectorAll('[data-testid="monthly-expenses-group"] h3')].map((heading) =>
      [...heading.querySelectorAll('span')].map((span) => span.textContent!.trim()).join(' '),
    );

    expect(groups).toEqual(['Debit and cash $1,500,000', 'Installment principal $200,000', 'Confirmed interest $5,000']);
    // El interés estimado aparece marcado y no suma al total de su grupo.
    expect(element.querySelectorAll('[data-testid="monthly-expense-estimated"]').length).toBe(1);
    expect(element.textContent).toContain(
      "Estimated interest (projected or pending confirmation) doesn't add to the total until you confirm the amount on your statement.",
    );
    // Fase 06: el interés que suma es el confirmado con el extracto del banco.
    expect(element.querySelectorAll('[data-testid="monthly-expense-calculated"]').length).toBe(1);
    expect(element.querySelector('[data-testid="monthly-expenses-calculated-note"]')?.textContent).toContain(
      'what you confirmed with your bank statement',
    );
    expect(element.textContent).toContain('Counts on');
  });

  it('opens on the requested component and lets the user see all of them', async () => {
    const { fixture, element } = await render(new FakeMonthlyRepository(), 'interest');

    expect(element.querySelectorAll('[data-testid="monthly-expenses-group"]').length).toBe(1);

    element.querySelector<HTMLButtonElement>('[data-testid="monthly-expenses-filter"]')!.click();
    fixture.detectChanges();

    expect(element.querySelectorAll('[data-testid="monthly-expenses-group"]').length).toBe(3);
  });

  it('shows the error and retries', async () => {
    const repository = new FakeMonthSummaryRepository();
    repository.detailFailWith = new DashboardError('Boom from the backend');
    const { fixture, element } = await render(repository);

    expect(element.querySelector('[data-testid="monthly-expenses-error"]')?.getAttribute('role')).toBe('alert');
    expect(element.textContent).toContain('Boom from the backend');

    element.querySelector<HTMLButtonElement>('[data-testid="monthly-expenses-retry"]')!.click();
    fixture.detectChanges();

    expect(repository.detailRequests.length).toBe(2);
    expect(element.querySelectorAll('[data-testid="monthly-expense-item"]').length).toBe(3);
  });
});

/** El detalle de ejemplo con un interés confirmado y uno estimado. */
class FakeMonthlyRepository extends FakeMonthSummaryRepository {
  override monthlyExpenses(): ReturnType<MonthSummaryRepository['monthlyExpenses']> {
    const sample = sampleMonthlyExpenses(MONTH, 'COP');
    const interest = { ...sample.items[2], component: 'interest' as const, transactionId: 9, installmentNumber: 1, amount: 5_000 };
    const detail: MonthlyExpenseDetail = {
      ...sample,
      items: [...sample.items, interest, { ...interest, transactionId: 10, amount: 3_000, isEstimated: true }],
    };

    return of(detail);
  }
}
