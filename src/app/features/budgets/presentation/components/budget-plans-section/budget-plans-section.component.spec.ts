import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { BudgetMonth, formatMonthKey, monthOfDay, shiftMonth, todayInBudgetZone } from '../../../domain/budget';
import { BudgetError } from '../../../domain/budget-error';
import { BudgetFakes, budgetPlan, fakeBudgetsRoutes, planStatus, sampleSummary } from '../../budget-repository.fake';

const CURRENT: BudgetMonth = monthOfDay(todayInBudgetZone());
const NEXT = shiftMonth(CURRENT, 1);

const GLOBAL = budgetPlan({ id: 1, name: 'Gasto total', amount: 3000000 });
const HOME = budgetPlan({
  id: 2,
  name: 'Hogar',
  scope: 'categories',
  amount: 1500000,
  categories: [
    { id: 1, name: 'Alimentación' },
    { id: 4, name: 'Vivienda' },
  ],
});
const NU = budgetPlan({
  id: 3,
  name: 'Nuevas compras TC Nu',
  scope: 'accounts',
  metric: 'cardPurchases',
  amount: 500000,
  accounts: [{ id: 3, name: 'TC Nu', isCreditCard: true }],
});
const DEBT = budgetPlan({ id: 4, name: 'Obligaciones', metric: 'debtObligations', amount: 800000, isRecurring: true, end: { year: 2030, month: 6 } });
const ADVANCES = budgetPlan({ id: 5, name: 'Deuda nueva', metric: 'newDebt', amount: 900000, isRecurring: false });

describe('BudgetPlansSectionComponent', () => {
  let fakes: BudgetFakes;

  beforeEach(async () => {
    localStorage.clear();
    fakes = new BudgetFakes();
    fakes.budgets.summaries[formatMonthKey(CURRENT)] = sampleSummary(CURRENT);
    fakes.plans.months[formatMonthKey(CURRENT)] = {
      ...CURRENT,
      isClosed: false,
      isFuture: false,
      plans: [
        planStatus(GLOBAL, CURRENT, { consumption: 1200000 }),
        planStatus(HOME, CURRENT, { consumption: 1687500, breakdown: [{ component: 'directExpenses', amount: 1687500, isEstimated: false }] }),
        planStatus(NU, CURRENT, { consumption: 470000 }),
        planStatus(DEBT, CURRENT, {
          consumption: 720000,
          scheduledAmount: 240000,
          estimatedAmount: 30000,
          pendingPayment: 450000,
          breakdown: [
            { component: 'previousInstallments', amount: 500000, isEstimated: false },
            { component: 'newInstallments', amount: 220000, isEstimated: false },
            { component: 'estimatedInterest', amount: 30000, isEstimated: true },
          ],
        }),
        planStatus(ADVANCES, CURRENT, { consumption: 100000 }),
      ],
    };
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakeBudgetsRoutes(fakes))],
    }).compileComponents();
  });

  async function open(url = '/budgets') {
    const harness = await RouterTestingHarness.create(url);
    await settle(harness);

    return { harness, element: harness.routeNativeElement as HTMLElement };
  }

  async function settle(harness: RouterTestingHarness): Promise<void> {
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  function query(element: ParentNode, testId: string): HTMLElement | null {
    return element.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function text(element: HTMLElement | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function card(element: HTMLElement, id: number): HTMLElement {
    return query(element, `plan-card-${id}`)!;
  }

  it('lists every plan of the month with its kind, scope, limit, use and remaining', async () => {
    const { element } = await open();

    expect(fakes.plans.requested).toEqual([CURRENT]);
    expect(text(query(element, 'budget-plans'))).toContain('My budgets');
    expect(text(query(card(element, 1), 'plan-kind'))).toBe('Global');
    expect(text(query(card(element, 1), 'plan-scope'))).toBe('All spending this month');
    expect(text(query(card(element, 2), 'plan-kind'))).toBe('Category group');
    expect(text(query(card(element, 2), 'plan-scope'))).toBe('Alimentación, Vivienda');
    expect(text(query(card(element, 3), 'plan-kind'))).toBe('New card purchases');
    expect(text(query(card(element, 3), 'plan-scope'))).toBe('TC Nu');
    expect(text(query(card(element, 4), 'plan-kind'))).toBe('Financial obligations');
    expect(text(query(card(element, 4), 'plan-scope'))).toBe('All your cards in COP');
    expect(text(query(card(element, 5), 'plan-kind'))).toBe('New card purchases + cash advances');

    expect(text(query(card(element, 3), 'plan-limit'))).toContain('500,000');
    expect(text(query(card(element, 3), 'plan-consumption'))).toContain('470,000');
    expect(text(query(card(element, 3), 'plan-remaining'))).toContain('30,000');
    expect(text(query(card(element, 3), 'plan-percent'))).toBe('94 % used');

    expect(text(query(card(element, 1), 'plan-recurrence'))).toBe('Every month');
    expect(text(query(card(element, 4), 'plan-recurrence'))).toMatch(/^Every month until June 2030$/);
    expect(text(query(card(element, 5), 'plan-recurrence'))).toMatch(/^Only January 2026$/);
  });

  it('shows an exceeded plan with the real percentage, a negative remaining and a capped bar', async () => {
    const { element } = await open();
    const home = card(element, 2);

    expect(text(query(home, 'plan-percent'))).toBe('112.5 % used');
    expect(query(home, 'plan-bar')!.style.width).toBe('100%');
    expect(text(query(home, 'plan-remaining'))).toMatch(/-.*187,500/);
    expect(query(home, 'plan-remaining')!.className).toContain('text-ig-danger');
    expect(text(query(home, 'plan-overrun'))).toMatch(/^Exceeded by .*187,500$/);
    // El nivel también se dice con texto, no solo con color.
    expect(text(query(home, 'plan-level'))).toBe('Limit reached');
    expect(text(query(card(element, 1), 'plan-level'))).toBe('On track');
    expect(text(query(card(element, 3), 'plan-level'))).toBe('Critical');
    expect(text(query(card(element, 4), 'plan-level'))).toBe('Critical');
  });

  it('marks estimates apart from the confirmed use and shows pending payment of obligations', async () => {
    const { element } = await open();
    const debt = card(element, 4);

    expect(text(query(debt, 'plan-consumption'))).toContain('720,000');
    expect(text(query(debt, 'plan-projected'))).toContain('Estimated');
    expect(text(query(debt, 'plan-projected'))).toMatch(/With estimated interest .*30,000.*projected use .*750,000.*projected remaining .*50,000/);
    expect(text(query(debt, 'plan-scheduled'))).toContain('240,000');
    expect(text(query(debt, 'plan-pending-payment'))).toMatch(/^Pending payment: .*450,000\s*— balance of statements due this month; it is not additional use\.$/);
    expect(text(query(debt, 'plan-breakdown'))).toContain('Later installments of financed purchases');
    expect(text(query(debt, 'plan-breakdown'))).toContain('First installment of new purchases');
    expect(text(query(debt, 'plan-breakdown'))).toMatch(/Estimated interest \(unconfirmed\)\s*Estimated/);
    // Sin estimaciones no se muestra el proyectado; fuera de obligaciones no hay «pendiente de pago».
    expect(query(card(element, 1), 'plan-projected')).toBeNull();
    expect(query(card(element, 1), 'plan-pending-payment')).toBeNull();
  });

  it('warns apart, as an estimate, when confirming the estimated interest would exceed the limit (phase 06)', async () => {
    // Reconocido 780.000 de 800.000 (crítico); con 42.500 de interés estimado excedería en 22.500.
    fakes.plans.months[formatMonthKey(CURRENT)].plans = [planStatus(DEBT, CURRENT, { consumption: 780000, estimatedAmount: 42500 })];
    const { element } = await open();
    const debt = card(element, 4);

    expect(text(query(debt, 'plan-level'))).toBe('Critical');
    expect(query(debt, 'plan-overrun')).toBeNull();
    const warning = query(debt, 'plan-estimate-warning')!;
    expect(text(warning)).toContain('Estimate warning');
    expect(text(warning)).toMatch(/If the estimated interest is confirmed, it would exceed by .*22,500\./);
  });

  it('says which level the plan would reach when the estimate does not exceed it (phase 06)', async () => {
    // Reconocido 600.000 de 800.000 (75 %: advertencia); con 150.000 estimados llega a 93,75 % (crítico).
    fakes.plans.months[formatMonthKey(CURRENT)].plans = [planStatus(DEBT, CURRENT, { consumption: 600000, estimatedAmount: 150000 })];
    const { element } = await open();

    expect(text(query(card(element, 4), 'plan-estimate-warning'))).toContain('If the estimated interest is confirmed, it would move to “Critical”.');
  });

  it('flags an incomplete projection when some installment has an unknown rate (phase 07)', async () => {
    fakes.plans.months[formatMonthKey(CURRENT)].plans = [planStatus(DEBT, CURRENT, { projectionIncomplete: true })];
    const { element } = await open();

    expect(text(query(card(element, 4), 'plan-projection-incomplete'))).toContain('Incomplete projection');
  });

  it('shows no incomplete-projection hint when every rate is known (phase 07)', async () => {
    const { element } = await open();

    expect(query(card(element, 4), 'plan-projection-incomplete')).toBeNull();
  });

  it('shows no estimate warning when the estimates do not change the level', async () => {
    const { element } = await open();

    expect(query(card(element, 4), 'plan-estimate-warning')).toBeNull();
    expect(query(card(element, 1), 'plan-estimate-warning')).toBeNull();
  });

  it('says overlapping budgets do not add up and keeps the monthly category model as its own section', async () => {
    const { element } = await open();

    expect(text(query(element, 'plans-overlap-note'))).toBe('One transaction can use several budgets: their amounts do not add up.');
    expect(text(query(element, 'legacy-title'))).toBe('Category budgets (monthly model)');
    expect(query(element, 'block-COP')).toBeTruthy();
    expect(query(element, 'budget-row-1-COP')).toBeTruthy();
  });

  it('links each plan to its panel and offers to create a new one in an open month', async () => {
    const { element } = await open();

    expect(query(card(element, 2), 'plan-edit')!.getAttribute('href')).toBe('/budgets/plans/2');
    expect(query(element, 'new-plan')!.getAttribute('href')).toBe('/budgets/plans/new');
  });

  it('does not offer to create a plan in a closed month', async () => {
    fakes.plans.months[formatMonthKey(CURRENT)].isClosed = true;
    const { element } = await open();

    expect(query(element, 'new-plan')).toBeNull();
    expect(query(element, 'plan-card-1')).toBeTruthy();
  });

  it('shows the pending alerts and acknowledges one so it does not come back', async () => {
    const base = { metric: 'monthlyExpenses' as const, currency: 'COP', ...CURRENT };
    fakes.plans.alertsByMonth[formatMonthKey(CURRENT)] = [
      { ...base, planId: 3, name: 'Nuevas compras TC Nu', threshold: 90, level: 'critical', usagePercentage: 94, consumption: 470000, limit: 500000, overrun: 0 },
      { ...base, planId: 2, name: 'Hogar', threshold: 100, level: 'exceeded', usagePercentage: 112.5, consumption: 1687500, limit: 1500000, overrun: 187500 },
    ];
    const { harness, element } = await open();

    const alerts = query(element, 'plan-alerts')!;
    expect(alerts.getAttribute('role')).toBe('alert');
    expect(text(query(alerts, 'plan-alert-2'))).toMatch(/^Limit reached: “Hogar” went over its limit by .*187,500/);
    expect(text(query(alerts, 'plan-alert-3'))).toMatch(/^Critical: “Nuevas compras TC Nu” reached 90 % of its limit/);
    // Lo más grave primero.
    expect(alerts.querySelectorAll('li')[0].getAttribute('data-testid')).toBe('plan-alert-2');

    query(query(alerts, 'plan-alert-2')!, 'plan-alert-dismiss')!.click();
    await settle(harness);

    expect(fakes.plans.calls).toEqual([{ action: 'acknowledge', args: [2, { ...CURRENT, threshold: 100 }] }]);
    expect(query(element, 'plan-alert-2')).toBeNull();
    expect(query(element, 'plan-alert-3')).toBeTruthy();
  });

  it('keeps the alert when it could not be acknowledged, and hides alerts silently when they fail to load', async () => {
    const base = { metric: 'monthlyExpenses' as const, currency: 'COP', ...CURRENT };
    fakes.plans.alertsByMonth[formatMonthKey(CURRENT)] = [
      { ...base, planId: 2, name: 'Hogar', threshold: 70, level: 'warning', usagePercentage: 75, consumption: 75, limit: 100, overrun: 0 },
    ];
    const { harness, element } = await open();

    fakes.plans.writeFailWith = new BudgetError('fail');
    query(element, 'plan-alert-dismiss')!.click();
    await settle(harness);
    expect(query(element, 'plan-alert-2')).toBeTruthy();

    fakes.plans.alertsFailWith = new BudgetError('fail');
    await harness.navigateByUrl(`/budgets?month=${formatMonthKey(NEXT)}`);
    await settle(harness);
    expect(query(element, 'plan-alerts')).toBeNull();
  });

  it('shows the monthly projection table of spending and obligation plans only', async () => {
    const following = shiftMonth(CURRENT, 1);
    fakes.plans.months[formatMonthKey(following)] = {
      ...following,
      isClosed: false,
      isFuture: true,
      plans: [
        planStatus(DEBT, following, { consumption: 650000 }),
        planStatus(GLOBAL, following, { consumption: 3200000, estimatedAmount: 10000 }),
      ],
    };
    const { harness, element } = await open();

    const toggle = query(element, 'plans-projection-toggle')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    await settle(harness);

    expect(fakes.plans.projectionRequests).toEqual([{ from: CURRENT, months: 6 }]);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(query(element, 'plan-projection-3')).toBeNull();
    expect(query(element, 'plan-projection-5')).toBeNull();

    const debt = query(element, 'plan-projection-4')!;
    const nextRow = query(debt, `plan-projection-row-${formatMonthKey(following)}`)!;
    expect(text(nextRow)).toMatch(/800,000.*650,000.*150,000/);

    const global = query(element, 'plan-projection-1')!;
    const overRow = query(global, `plan-projection-row-${formatMonthKey(following)}`)!;
    expect(text(query(overRow, 'plan-projection-projected'))).toContain('Includes estimated interest');
    expect(text(query(overRow, 'plan-projection-remaining'))).toMatch(/-.*210,000/);
    expect(query(overRow, 'plan-projection-remaining')!.className).toContain('text-ig-danger');

    toggle.click();
    await settle(harness);
    expect(query(element, 'plan-projection-4')).toBeNull();
  });

  it('shows an empty state without plans and the error with a retry when they fail', async () => {
    fakes.plans.months[formatMonthKey(CURRENT)].plans = [];
    const first = await open();
    expect(query(first.element, 'plans-empty')).toBeTruthy();

    fakes.plans.failWith = new BudgetError('No pudimos cargar');
    await first.harness.navigateByUrl(`/budgets?month=${formatMonthKey(NEXT)}`);
    await settle(first.harness);
    expect(text(query(first.element, 'plans-error'))).toBe('No pudimos cargar');

    query(first.element, 'plans-retry')!.click();
    await settle(first.harness);
    expect(query(first.element, 'plans-error')).toBeNull();
    expect(query(first.element, 'plans-empty')).toBeTruthy();
  });
});
