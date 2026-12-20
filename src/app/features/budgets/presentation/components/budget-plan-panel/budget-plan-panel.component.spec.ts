import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideFakeCurrencyCatalog } from '@core/currencies/currency-catalog.testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { BudgetMonth, formatMonthKey, monthOfDay, shiftMonth, todayInBudgetZone } from '../../../domain/budget';
import { BudgetPlanInput } from '../../../domain/budget-plan';
import { BudgetError, BudgetErrorCode } from '../../../domain/budget-error';
import { BudgetFakes, budgetPlan, fakeBudgetsRoutes, planStatus, sampleSummary } from '../../budget-repository.fake';

const CURRENT: BudgetMonth = monthOfDay(todayInBudgetZone());

describe('BudgetPlanPanelComponent', () => {
  let fakes: BudgetFakes;

  beforeEach(async () => {
    localStorage.clear();
    fakes = new BudgetFakes();
    fakes.budgets.summaries[formatMonthKey(CURRENT)] = sampleSummary(CURRENT);
    fakes.plans.notFound = new BudgetError('gone', BudgetErrorCode.PlanNotFound);
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakeBudgetsRoutes(fakes)), ...provideFakeCurrencyCatalog()],
    }).compileComponents();
  });

  async function open(url: string) {
    const harness = await RouterTestingHarness.create(url);
    await settle(harness);

    return { harness, element: harness.routeNativeElement as HTMLElement };
  }

  async function settle(harness: RouterTestingHarness): Promise<void> {
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  function query<E extends HTMLElement = HTMLElement>(element: ParentNode, testId: string): E | null {
    return element.querySelector<E>(`[data-testid="${testId}"]`);
  }

  function text(element: HTMLElement | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function panel(element: HTMLElement): HTMLElement {
    return query(element, 'budget-plan-panel')!;
  }

  function type(element: HTMLElement, testId: string, value: string): void {
    const field = query<HTMLInputElement>(element, testId)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
  }

  async function chooseKind(element: HTMLElement, harness: RouterTestingHarness, kind: string): Promise<void> {
    query(element, `plan-kind-${kind}`)!.querySelector('input')!.click();
    await settle(harness);
  }

  function check(element: HTMLElement, testId: string): void {
    query(element, testId)!.querySelector('input')!.click();
  }

  function submit(element: HTMLElement): void {
    panel(element).querySelector('form')!.dispatchEvent(new Event('submit'));
  }

  function lastInput(): BudgetPlanInput {
    const call = fakes.plans.calls.at(-1)!;

    return (call.action === 'update' ? call.args[1] : call.args[0]) as BudgetPlanInput;
  }

  it('opens a new global plan with the visible month, recurring and default alerts 70/90', async () => {
    const { element } = await open('/budgets/plans/new');
    const view = panel(element);

    expect(text(view.querySelector('h2'))).toBe('New budget');
    expect(query<HTMLInputElement>(view, 'plan-start')!.value).toBe(formatMonthKey(CURRENT));
    expect(query<HTMLInputElement>(view, 'plan-warning')!.value).toBe('70');
    expect(query<HTMLInputElement>(view, 'plan-critical')!.value).toBe('90');
    expect(query(view, 'plan-categories')).toBeNull();
    expect(query(view, 'plan-accounts')).toBeNull();
    expect(text(query(view, 'plan-kind-explainer'))).toContain('including uncategorized expenses');
  });

  it('shows only the fields of each kind', async () => {
    const { harness, element } = await open('/budgets/plans/new');

    await chooseKind(element, harness, 'category');
    expect(query(element, 'plan-categories')).toBeTruthy();
    expect(query(element, 'plan-accounts')).toBeNull();
    expect(query(element, 'plan-category-1')!.querySelector('input')!.type).toBe('radio');
    // Solo categorías de gasto activas: ni transferencias, ni ingresos, ni desactivadas.
    expect(query(element, 'plan-category-9')).toBeNull();
    expect(query(element, 'plan-category-10')).toBeNull();
    expect(query(element, 'plan-category-7')).toBeNull();

    await chooseKind(element, harness, 'categoryGroup');
    expect(query(element, 'plan-category-1')!.querySelector('input')!.type).toBe('checkbox');

    await chooseKind(element, harness, 'account');
    expect(query(element, 'plan-categories')).toBeNull();
    const accounts = [...element.querySelectorAll('[data-testid^="plan-account-"]')].map((item) => text(item as HTMLElement));
    expect(accounts).toEqual(['Bancolombia', 'Nequi', 'TC Nu', 'TC Visa']);

    await chooseKind(element, harness, 'cardPurchases');
    expect(query(element, 'plan-include-advances')).toBeTruthy();
    expect(text(query(element, 'plan-all-cards'))).toBe('All my cards in COP');
    expect(query(element, 'plan-account-3')).toBeNull();
    check(element, 'plan-some-cards');
    await settle(harness);
    const cards = [...element.querySelectorAll('[data-testid^="plan-account-"]')].map((item) => text(item as HTMLElement));
    expect(cards).toEqual(['TC Nu', 'TC Visa']);

    check(element, 'plan-include-advances');
    await settle(harness);
    expect(text(query(element, 'plan-kind-explainer'))).toContain('plus cash advances');

    await chooseKind(element, harness, 'debtObligations');
    expect(query(element, 'plan-include-advances')).toBeNull();
    expect(text(query(element, 'plan-kind-explainer'))).toContain('Paying an installment does not free up this budget.');
  });

  it('validates the form like the backend before sending anything', async () => {
    const { harness, element } = await open('/budgets/plans/new');

    await chooseKind(element, harness, 'categoryGroup');
    check(element, 'plan-category-1');
    type(element, 'plan-warning', '90');
    type(element, 'plan-critical', '80');
    type(element, 'plan-end', formatMonthKey(shiftMonth(CURRENT, -1)));
    submit(element);
    await settle(harness);

    expect(text(query(element, 'plan-name-error'))).toBe('Enter a name for the budget.');
    expect(text(query(element, 'plan-amount-error'))).toBe('Enter the limit.');
    expect(text(query(element, 'plan-categories-error'))).toBe('Pick at least two categories. For just one, use “By category”.');
    expect(text(query(element, 'plan-alerts-error'))).toContain('critical level greater than the warning');
    expect(text(query(element, 'plan-period-error'))).toBe('The end month cannot be before the start month.');
    expect(fakes.plans.calls).toEqual([]);

    type(element, 'plan-amount', '0');
    await settle(harness);
    expect(text(query(element, 'plan-amount-error'))).toBe('The limit must be greater than zero.');

    await chooseKind(element, harness, 'account');
    submit(element);
    await settle(harness);
    expect(text(query(element, 'plan-accounts-error'))).toBe('Pick at least one account.');

    await chooseKind(element, harness, 'cardPurchases');
    check(element, 'plan-some-cards');
    submit(element);
    await settle(harness);
    expect(text(query(element, 'plan-accounts-error'))).toBe('Pick at least one card, or choose all your cards.');
  });

  it('creates a group budget with its categories and returns to the list with a notice', async () => {
    const { harness, element } = await open('/budgets/plans/new');

    type(element, 'plan-name', ' Presupuesto del hogar ');
    await chooseKind(element, harness, 'categoryGroup');
    check(element, 'plan-category-1');
    check(element, 'plan-category-4');
    type(element, 'plan-amount', '1500000');
    submit(element);
    await settle(harness);

    expect(fakes.plans.calls[0].action).toBe('create');
    expect(lastInput()).toEqual({
      name: 'Presupuesto del hogar',
      scope: 'categories',
      metric: 'monthlyExpenses',
      currencyId: 1,
      amount: 1500000,
      isRecurring: true,
      start: CURRENT,
      end: null,
      categoryIds: [1, 4],
      accountIds: [],
      alertsEnabled: true,
      warningPercent: 70,
      criticalPercent: 90,
    });
    expect(TestBed.inject(Router).url).toBe('/budgets');
    expect(text(query(element, 'budget-notice'))).toContain('You saved the “Presupuesto del hogar” budget.');
  });

  it('creates a card purchases budget for some cards including cash advances', async () => {
    const { harness, element } = await open('/budgets/plans/new');

    type(element, 'plan-name', 'TC Nu');
    await chooseKind(element, harness, 'cardPurchases');
    check(element, 'plan-include-advances');
    check(element, 'plan-some-cards');
    await settle(harness);
    check(element, 'plan-account-3');
    type(element, 'plan-amount', '500000');
    check(element, 'plan-recurring');
    await settle(harness);
    expect(query(element, 'plan-end')).toBeNull();
    submit(element);
    await settle(harness);

    expect(lastInput()).toMatchObject({ scope: 'accounts', metric: 'newDebt', accountIds: [3], categoryIds: [], isRecurring: false, end: null });
  });

  it('creates an all-cards obligations budget with the global scope', async () => {
    const { harness, element } = await open('/budgets/plans/new');

    type(element, 'plan-name', 'Obligaciones');
    await chooseKind(element, harness, 'debtObligations');
    type(element, 'plan-amount', '800000');
    submit(element);
    await settle(harness);

    expect(lastInput()).toMatchObject({ scope: 'global', metric: 'debtObligations', accountIds: [] });
  });

  it('places a backend error next to its field', async () => {
    const { harness, element } = await open('/budgets/plans/new');

    type(element, 'plan-name', 'TC');
    await chooseKind(element, harness, 'debtObligations');
    check(element, 'plan-some-cards');
    await settle(harness);
    check(element, 'plan-account-3');
    type(element, 'plan-amount', '100');
    fakes.plans.writeFailWith = new BudgetError('x', BudgetErrorCode.PlanAccountNotCreditCard);
    submit(element);
    await settle(harness);

    expect(text(query(element, 'plan-accounts-error'))).toBe('This budget type only accepts credit cards.');
    expect(TestBed.inject(Router).url).toBe('/budgets/plans/new');
  });

  it('edits a plan with its values and saves with PUT', async () => {
    const plan = budgetPlan({
      id: 2,
      name: 'Hogar',
      scope: 'categories',
      amount: 1500000,
      categories: [
        { id: 1, name: 'Alimentación' },
        { id: 4, name: 'Vivienda' },
      ],
      warningPercent: 75,
      criticalPercent: 95,
    });
    fakes.plans.plans = [plan];
    fakes.plans.months[formatMonthKey(CURRENT)] = { ...CURRENT, isClosed: false, isFuture: false, plans: [planStatus(plan, CURRENT)] };
    const { harness, element } = await open('/budgets/plans/2');

    expect(text(panel(element).querySelector('h2'))).toBe('Hogar');
    expect(query<HTMLInputElement>(element, 'plan-name')!.value).toBe('Hogar');
    expect(query(element, 'plan-kind-categoryGroup')!.querySelector('input')!.checked).toBe(true);
    expect(query(element, 'plan-category-4')!.querySelector('input')!.checked).toBe(true);
    expect(query<HTMLInputElement>(element, 'plan-warning')!.value).toBe('75');
    // La tarjeta abierta se resalta en la lista.
    expect(query(element, 'plan-card-2')!.className).toContain('border-ig-accent');

    type(element, 'plan-amount', '1800000');
    submit(element);
    await settle(harness);

    expect(fakes.plans.calls[0]).toMatchObject({ action: 'update', args: [2, { amount: 1800000, categoryIds: [1, 4] }] });
  });

  it('locks the fields of a plan that covers closed months and explains why', async () => {
    const plan = budgetPlan({ id: 3, name: 'TC Nu', scope: 'accounts', metric: 'cardPurchases', accounts: [{ id: 3, name: 'TC Nu', isCreditCard: true }], isLocked: true });
    fakes.plans.plans = [plan];
    const { harness, element } = await open('/budgets/plans/3');

    expect(text(query(element, 'plan-locked-note'))).toContain('you can only edit its name, its alerts and its end month');
    expect(query<HTMLInputElement>(element, 'plan-amount')!.disabled).toBe(true);
    expect(query<HTMLButtonElement>(element, 'plan-currency-USD')!.disabled).toBe(true);
    expect(query(element, 'plan-kind-global')!.querySelector('input')!.disabled).toBe(true);
    expect(query<HTMLInputElement>(element, 'plan-start')!.disabled).toBe(true);
    expect(query<HTMLInputElement>(element, 'plan-name')!.disabled).toBe(false);
    expect(query<HTMLInputElement>(element, 'plan-end')!.disabled).toBe(false);

    type(element, 'plan-name', 'TC Nu (cerrado)');
    submit(element);
    await settle(harness);

    // Los valores bloqueados viajan sin cambios.
    expect(lastInput()).toMatchObject({ name: 'TC Nu (cerrado)', scope: 'accounts', metric: 'cardPurchases', accountIds: [3], amount: 1000000 });
  });

  it('asks for confirmation before deleting and does not delete on cancel', async () => {
    fakes.plans.plans = [budgetPlan({ id: 1, name: 'Gasto total' })];
    const { harness, element } = await open('/budgets/plans/1');

    query(element, 'plan-remove')!.click();
    await settle(harness);
    expect(text(query(element, 'plan-remove-confirm'))).toContain('Your transactions, installments and balances do not change.');
    query(element, 'plan-remove-cancel')!.click();
    await settle(harness);
    expect(query(element, 'plan-remove-confirm')).toBeNull();
    expect(fakes.plans.calls).toEqual([]);

    query(element, 'plan-remove')!.click();
    await settle(harness);
    query(element, 'plan-remove-confirm-button')!.click();
    await settle(harness);

    expect(fakes.plans.calls).toEqual([{ action: 'remove', args: [1] }]);
    expect(TestBed.inject(Router).url).toBe('/budgets');
    expect(text(query(element, 'budget-notice'))).toContain('You deleted the “Gasto total” budget.');
  });

  it('says when the plan does not exist', async () => {
    const { element } = await open('/budgets/plans/999');

    expect(query(element, 'plan-not-found')).toBeTruthy();
    expect(text(panel(element).querySelector('h2'))).toBe('Budget not found');
  });
});
