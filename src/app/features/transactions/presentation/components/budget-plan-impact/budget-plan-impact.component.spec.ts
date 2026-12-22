import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { BudgetPlanImpactItem } from '../../../domain/budget-plan-impact';
import { TransactionFakes, fakeTransactionsRoutes } from '../../transaction-repository.fake';
import { BUDGET_IMPACT_DEBOUNCE_MS } from './budget-plan-impact.component';

/** Un mes afectado de un presupuesto, con valores coherentes. */
function item(overrides: Partial<BudgetPlanImpactItem> & Pick<BudgetPlanImpactItem, 'planId' | 'name'>): BudgetPlanImpactItem {
  return {
    metric: 'cardPurchases',
    currency: 'COP',
    year: 2026,
    month: 11,
    dueDate: null,
    limit: 500000,
    currentConsumption: 230000,
    added: 320000,
    addedRecognized: overrides.added ?? 320000,
    addedEstimated: 0,
    projectedConsumption: 550000,
    remaining: -50000,
    usagePercentage: 110,
    overrun: 50000,
    exceedsBy: 50000,
    alertLevelBefore: 'none',
    alertLevelAfter: 'exceeded',
    recognizedAlertLevelBefore: 'none',
    recognizedAlertLevelAfter: 'exceeded',
    isEstimated: false,
    ...overrides,
  };
}

describe('Budget impact notice in the transaction form', () => {
  let fakes: TransactionFakes;

  afterEach(() => vi.useRealTimers());

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    // Reloj controlado que avanza solo: las esperas de la app dependen de él y no de la carga del equipo.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fakes = new TransactionFakes();
    fakes.accounts.accounts.push({
      id: 20,
      name: 'TC Nu',
      currency: 'COP',
      currentBalance: -300000,
      isActive: true,
      isCreditCard: true,
      availableCredit: 5000000,
      nextStatementDate: '2026-11-15',
    });
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakeTransactionsRoutes(fakes))],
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

  /** Espera la pausa tras el último cambio y la respuesta del falso (el plan de cuotas también espera). */
  async function waitForImpact(harness: RouterTestingHarness): Promise<void> {
    // Dos rondas: la primera respuesta (plan, tasa) puede cambiar el pedido y reiniciar la espera.
    for (let round = 0; round < 2; round++) {
      await settle(harness);
      await vi.advanceTimersByTimeAsync(BUDGET_IMPACT_DEBOUNCE_MS + 60);
    }

    await settle(harness);
  }

  function query<E extends HTMLElement = HTMLElement>(element: ParentNode, testId: string): E | null {
    return element.querySelector<E>(`[data-testid="${testId}"]`);
  }

  function text(element: HTMLElement | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function type(element: HTMLElement, testId: string, value: string): void {
    const field = query<HTMLInputElement>(element, testId)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
  }

  function choose(element: HTMLElement, testId: string, label: string, harness: RouterTestingHarness): void {
    element.querySelector<HTMLButtonElement>(`[data-testid="${testId}"] [data-testid="select-trigger"]`)!.click();
    harness.detectChanges();
    [...element.querySelectorAll<HTMLElement>(`[data-testid="${testId}"] [role="option"]`)]
      .find((option) => option.textContent?.includes(label))!
      .click();
    harness.detectChanges();
  }

  function submit(element: HTMLElement): void {
    element.querySelector('[data-testid="transaction-panel"] form')!.dispatchEvent(new Event('submit'));
  }

  it('warns that a card purchase will exceed a budget and still lets it be saved', async () => {
    fakes.budgetImpact.items = [item({ planId: 3, name: 'Nuevas compras TC Nu' })];
    const { harness, element } = await open('/transactions/new/expense');

    type(element, 'transaction-amount', '320000');
    choose(element, 'transaction-account', 'TC Nu', harness);
    choose(element, 'transaction-category', 'Mercado', harness);
    await waitForImpact(harness);

    const request = fakes.budgetImpact.requests.at(-1)!;
    expect(request).toMatchObject({
      type: 'expense',
      fromAccountId: 20,
      toAccountId: null,
      categoryId: 1,
      amount: 320000,
      installments: 1,
      annualInterestRate: null,
      excludeTransactionId: null,
    });
    expect(request.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const notice = query(element, 'budget-plan-impact')!;
    expect(text(query(notice, 'budget-plan-impact-note'))).toBe('This is only a heads-up: you can save the transaction anyway.');
    const plan = query(notice, 'budget-plan-impact-3')!;
    expect(plan.getAttribute('data-tone')).toBe('danger');
    expect(text(query(plan, 'budget-plan-impact-summary'))).toMatch(
      /^This purchase will exceed your “Nuevas compras TC Nu” budget by COP.50,000 \(November 2026\)\.$/,
    );

    // Nunca bloquea: el botón sigue activo y el movimiento se guarda.
    expect(query<HTMLButtonElement>(element, 'transaction-submit')!.disabled).toBe(false);
    submit(element);
    await settle(harness);
    expect(fakes.transactions.lastDraft).toMatchObject({ type: 'expense', amount: 320000, fromAccountId: 20 });
  });

  it('shows a financed purchase in each due month of an obligations budget and the full value in new purchases', async () => {
    fakes.budgetImpact.items = [
      item({ planId: 4, name: 'Obligaciones', metric: 'debtObligations', year: 2026, month: 12, dueDate: '2026-12-05', limit: 800000, currentConsumption: 650000, added: 100000, projectedConsumption: 750000, remaining: 50000, usagePercentage: 93.8, overrun: 0, exceedsBy: 0, alertLevelBefore: 'warning', alertLevelAfter: 'critical', isEstimated: true }),
      item({ planId: 4, name: 'Obligaciones', metric: 'debtObligations', year: 2027, month: 1, dueDate: '2027-01-05', limit: 800000, currentConsumption: 760000, added: 100000, projectedConsumption: 860000, remaining: -60000, usagePercentage: 107.5, overrun: 60000, exceedsBy: 60000, alertLevelBefore: 'critical', alertLevelAfter: 'exceeded', isEstimated: true }),
      item({ planId: 3, name: 'Nuevas compras TC Nu', added: 300000, currentConsumption: 0, projectedConsumption: 300000, remaining: 200000, usagePercentage: 60, overrun: 0, exceedsBy: 0, alertLevelAfter: 'none' }),
    ];
    const { harness, element } = await open('/transactions/new/expense');

    type(element, 'transaction-amount', '300000');
    choose(element, 'transaction-account', 'TC Nu', harness);
    await settle(harness);
    query(element, 'installments-3')!.click();
    await waitForImpact(harness);

    expect(fakes.budgetImpact.requests.at(-1)).toMatchObject({ installments: 3, categoryId: null });

    const debt = query(element, 'budget-plan-impact-4')!;
    expect(text(query(debt, 'budget-plan-impact-summary'))).toMatch(/exceed your “Obligaciones” budget by COP.60,000 \(January 2027\)/);
    expect(text(debt)).toContain('Financial obligations: counts each installment in its payment month.');
    expect(text(query(debt, 'budget-plan-impact-row-4-2026-12'))).toMatch(/^December 2026: \+COP.100,000 → COP.750,000 of COP.800,000 \(93\.8 %\); COP.50,000 left\. includes estimated interest$/);
    expect(text(query(debt, 'budget-plan-impact-row-4-2027-1'))).toMatch(/^January 2027: .*exceeded by COP.60,000\./);

    const purchases = query(element, 'budget-plan-impact-3')!;
    expect(purchases.getAttribute('data-tone')).toBe('neutral');
    expect(text(query(purchases, 'budget-plan-impact-summary'))).toBe('It will use part of your “Nuevas compras TC Nu” budget.');
  });

  it('marks a budget that gets close to its limit with the warning tone', async () => {
    fakes.budgetImpact.items = [
      item({ planId: 1, name: 'Global', metric: 'monthlyExpenses', limit: 100000, currentConsumption: 50000, added: 25000, projectedConsumption: 75000, remaining: 25000, usagePercentage: 75, overrun: 0, exceedsBy: 0, alertLevelBefore: 'none', alertLevelAfter: 'warning' }),
    ];
    const { harness, element } = await open('/transactions/new/expense');

    type(element, 'transaction-amount', '25000');
    choose(element, 'transaction-account', 'Nequi', harness);
    await waitForImpact(harness);

    expect(query(element, 'budget-plan-impact-1')!.getAttribute('data-tone')).toBe('warning');
  });

  it('shows nothing and keeps saving available when the impact query fails', async () => {
    fakes.budgetImpact.failWith = new Error('offline');
    const { harness, element } = await open('/transactions/new/expense');

    type(element, 'transaction-amount', '320000');
    choose(element, 'transaction-account', 'Bancolombia', harness);
    await waitForImpact(harness);

    expect(fakes.budgetImpact.requests.length).toBeGreaterThan(0);
    expect(query(element, 'budget-plan-impact')).toBeNull();
    submit(element);
    await settle(harness);
    expect(fakes.transactions.lastDraft).toMatchObject({ amount: 320000 });
  });

  it('does not ask for income or ordinary transfers', async () => {
    const { harness, element } = await open('/transactions/new/income');

    type(element, 'transaction-amount', '100000');
    choose(element, 'transaction-account', 'Nequi', harness);
    await waitForImpact(harness);

    expect(fakes.budgetImpact.requests).toEqual([]);
    expect(query(element, 'budget-plan-impact')).toBeNull();
  });

  it('asks for a cash advance from a card as a transfer', async () => {
    const { harness, element } = await open('/transactions/new/transfer');

    type(element, 'transaction-amount', '200000');
    choose(element, 'transaction-from', 'TC Nu', harness);
    choose(element, 'transaction-to', 'Nequi', harness);
    await waitForImpact(harness);

    expect(fakes.budgetImpact.requests.at(-1)).toMatchObject({ type: 'transfer', fromAccountId: 20, toAccountId: 3, categoryId: null, amount: 200000 });
    // Sin comisión escrita no se envía ninguna.
    expect(fakes.budgetImpact.requests.at(-1)).toMatchObject({ advanceFee: null });
  });

  it('sends the fee of a cash advance in the impact query (phase 06)', async () => {
    const { harness, element } = await open('/transactions/new/transfer');

    type(element, 'transaction-amount', '200000');
    choose(element, 'transaction-from', 'TC Nu', harness);
    choose(element, 'transaction-to', 'Nequi', harness);
    await settle(harness);
    type(element, 'transaction-advance-fee', '15000');
    await waitForImpact(harness);

    expect(fakes.budgetImpact.requests.at(-1)).toMatchObject({ type: 'transfer', amount: 200000, advanceFee: 15000 });
  });

  it('splits what is added into recognized and estimated interest (phase 06)', async () => {
    fakes.budgetImpact.items = [
      item({
        planId: 4,
        name: 'Obligaciones',
        metric: 'debtObligations',
        limit: 800000,
        currentConsumption: 650000,
        added: 104500,
        addedRecognized: 100000,
        addedEstimated: 4500,
        projectedConsumption: 754500,
        remaining: 45500,
        usagePercentage: 94.3,
        overrun: 0,
        exceedsBy: 0,
        alertLevelBefore: 'warning',
        alertLevelAfter: 'critical',
        isEstimated: true,
      }),
      item({ planId: 3, name: 'Nuevas compras TC Nu', added: 300000, currentConsumption: 0, projectedConsumption: 300000, remaining: 200000, usagePercentage: 60, overrun: 0, exceedsBy: 0, alertLevelAfter: 'none' }),
    ];
    const { harness, element } = await open('/transactions/new/expense');

    type(element, 'transaction-amount', '300000');
    choose(element, 'transaction-account', 'TC Nu', harness);
    await waitForImpact(harness);

    expect(text(query(query(element, 'budget-plan-impact-4')!, 'budget-plan-impact-split'))).toMatch(
      /^Recognized COP.100,000 \+ estimated interest COP.4,500 \(unconfirmed\)$/,
    );
    // Sin interés estimado no hay desglose.
    expect(query(query(element, 'budget-plan-impact-3')!, 'budget-plan-impact-split')).toBeNull();
  });

  it('excludes the edited transaction from the current use', async () => {
    const { harness, element } = await open('/transactions/1/edit');
    await waitForImpact(harness);

    expect(fakes.budgetImpact.requests.at(-1)).toMatchObject({ excludeTransactionId: 1, fromAccountId: 2, amount: 52300 });
  });
});
