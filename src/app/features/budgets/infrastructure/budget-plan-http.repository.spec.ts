import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { BudgetError, BudgetErrorCode } from '../domain/budget-error';
import { BudgetAccountOption, BudgetPlan, BudgetPlanAlert, BudgetPlanInput, BudgetPlanMonth } from '../domain/budget-plan';
import { BudgetAccountOptionsHttpRepository, BudgetPlanHttpRepository } from './budget-plan-http.repository';
import budgetsEnUS from '../../../../../public/i18n/budgets/en-US.json';
import budgetsEsCO from '../../../../../public/i18n/budgets/es-CO.json';

const URL = `${environment.apiUrl}/api/v1/budget-plans`;
const ACCOUNTS_URL = `${environment.apiUrl}/api/v1/accounts`;
const NOVEMBER = { year: 2026, month: 11 };

const PLAN_DTO = {
  id: 7,
  name: 'Hogar',
  scope: 'categories',
  metric: 'monthlyExpenses',
  currencyId: 1,
  currency: 'COP',
  amount: 1500000,
  isRecurring: true,
  startYear: 2026,
  startMonth: 9,
  endYear: 2027,
  endMonth: 3,
  categories: [
    { id: 1, name: 'Alimentación' },
    { id: 4, name: 'Arriendo' },
  ],
  accounts: [],
  alertsEnabled: true,
  warningPercent: 75,
  criticalPercent: 95,
  isLocked: true,
  createdAt: '2026-09-01T10:00:00Z',
  updatedAt: null,
};

const STATUS_DTO = {
  plan: { ...PLAN_DTO, id: 3, name: 'Obligaciones Nu', scope: 'accounts', metric: 'debtObligations', categories: [], accounts: [{ id: 9, name: 'TC Nu', isCreditCard: true }], endYear: null, endMonth: null, isLocked: false },
  year: 2026,
  month: 11,
  limit: 800000,
  consumption: 900000,
  remaining: -100000,
  overrun: 100000,
  usagePercentage: 112.5,
  projectedConsumption: 930000,
  projectedRemaining: -130000,
  projectedUsagePercentage: 116.3,
  confirmedAmount: 700000,
  scheduledAmount: 200000,
  estimatedAmount: 30000,
  hasEstimates: true,
  alertLevel: 'exceeded',
  pendingPayment: 450000,
  breakdown: [
    { component: 'previousInstallments', amount: 600000, isEstimated: false },
    { component: 'newInstallments', amount: 200000, isEstimated: false },
    { component: 'advanceInstallments', amount: 50000, isEstimated: false },
    { component: 'interest', amount: 40000, isEstimated: false },
    { component: 'fees', amount: 10000, isEstimated: false },
    { component: 'estimatedInterest', amount: 30000, isEstimated: true },
    { component: 'somethingNew', amount: 0, isEstimated: false },
  ],
};

const INPUT: BudgetPlanInput = {
  name: '  TC Nu  ',
  scope: 'accounts',
  metric: 'newDebt',
  currencyId: 1,
  amount: 500000,
  isRecurring: false,
  start: NOVEMBER,
  end: { year: 2027, month: 1 },
  categoryIds: [1],
  accountIds: [9, 10],
  alertsEnabled: true,
  warningPercent: 70,
  criticalPercent: 90,
};

function ok(data: unknown) {
  return { data, isSuccess: true, message: 'OK', errors: [] };
}

function failure(code: string, message = 'Backend message') {
  return { data: null, isSuccess: false, message: '', errors: [{ code, message }] };
}

describe('BudgetPlanHttpRepository', () => {
  let repository: BudgetPlanHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), BudgetPlanHttpRepository, BudgetAccountOptionsHttpRepository],
    });
    repository = TestBed.inject(BudgetPlanHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('maps every field of the month status, keeping negative remaining, real percentage and estimates apart', () => {
    let result: BudgetPlanMonth | undefined;
    repository.month(NOVEMBER).subscribe((value) => (result = value));

    const request = http.expectOne((req) => req.url === URL);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('year')).toBe('2026');
    expect(request.request.params.get('month')).toBe('11');
    request.flush(ok({ year: 2026, month: 11, isClosed: false, isFuture: false, plans: [STATUS_DTO] }));

    expect(result).toEqual({
      year: 2026,
      month: 11,
      isClosed: false,
      isFuture: false,
      plans: [
        {
          plan: {
            id: 3,
            name: 'Obligaciones Nu',
            scope: 'accounts',
            metric: 'debtObligations',
            currencyId: 1,
            currency: 'COP',
            amount: 1500000,
            isRecurring: true,
            start: { year: 2026, month: 9 },
            end: null,
            categories: [],
            accounts: [{ id: 9, name: 'TC Nu', isCreditCard: true }],
            alertsEnabled: true,
            warningPercent: 75,
            criticalPercent: 95,
            isLocked: false,
            createdAt: '2026-09-01T10:00:00Z',
            updatedAt: null,
          },
          year: 2026,
          month: 11,
          limit: 800000,
          consumption: 900000,
          remaining: -100000,
          overrun: 100000,
          usagePercentage: 112.5,
          projectedConsumption: 930000,
          projectedRemaining: -130000,
          projectedUsagePercentage: 116.3,
          confirmedAmount: 700000,
          scheduledAmount: 200000,
          estimatedAmount: 30000,
          hasEstimates: true,
          alertLevel: 'exceeded',
          // Sin los campos de la fase 06, el nivel proyectado es el reconocido y no hay exceso proyectado.
          projectedAlertLevel: 'exceeded',
          projectedOverrun: 0,
          // Sin el campo de la fase 07 no se avisa de una proyección incompleta.
          projectionIncomplete: false,
          pendingPayment: 450000,
          breakdown: [
            { component: 'previousInstallments', amount: 600000, isEstimated: false },
            { component: 'newInstallments', amount: 200000, isEstimated: false },
            { component: 'advanceInstallments', amount: 50000, isEstimated: false },
            { component: 'interest', amount: 40000, isEstimated: false },
            { component: 'fees', amount: 10000, isEstimated: false },
            { component: 'estimatedInterest', amount: 30000, isEstimated: true },
            // Un componente desconocido no se pierde: se agrupa como «Otros».
            { component: 'other', amount: 0, isEstimated: false },
          ],
        },
      ],
    });
  });

  it('maps the projected alert level and overrun over the estimated interest (phase 06)', () => {
    let result: BudgetPlanMonth | undefined;
    repository.month(NOVEMBER).subscribe((value) => (result = value));

    http.expectOne((req) => req.url === URL).flush(
      ok({
        year: 2026,
        month: 11,
        plans: [{ ...STATUS_DTO, alertLevel: 'critical', projectedAlertLevel: 'exceeded', projectedOverrun: 130000 }],
      }),
    );

    expect(result!.plans[0]).toMatchObject({ alertLevel: 'critical', projectedAlertLevel: 'exceeded', projectedOverrun: 130000 });
  });

  it('maps whether the projection is incomplete because of an unknown rate (phase 07)', () => {
    let result: BudgetPlanMonth | undefined;
    repository.month(NOVEMBER).subscribe((value) => (result = value));

    http.expectOne((req) => req.url === URL).flush(
      ok({ year: 2026, month: 11, plans: [{ ...STATUS_DTO, projectionIncomplete: true }] }),
    );

    expect(result!.plans[0].projectionIncomplete).toBe(true);
  });

  it('fills defaults when optional fields are missing and maps an unknown alert level to none', () => {
    let result: BudgetPlanMonth | undefined;
    repository.month(NOVEMBER).subscribe((value) => (result = value));

    const minimal = {
      plan: { id: 1, name: 'Global', scope: 'global', metric: 'monthlyExpenses', currencyId: 1, currency: 'COP', amount: 100, isRecurring: false, startYear: 2026, startMonth: 11, createdAt: 'x' },
      year: 2026,
      month: 11,
      limit: 100,
      consumption: 40,
      remaining: 60,
      usagePercentage: 40,
      alertLevel: 'panic',
    };
    http.expectOne((req) => req.url === URL).flush(ok({ year: 2026, month: 11, plans: [minimal] }));

    const status = result!.plans[0];
    expect(result!.isClosed).toBe(false);
    expect(status.plan).toMatchObject({ categories: [], accounts: [], end: null, alertsEnabled: true, warningPercent: 70, criticalPercent: 90, isLocked: false, updatedAt: null });
    expect(status).toMatchObject({ overrun: 0, projectedConsumption: 40, projectedRemaining: 60, estimatedAmount: 0, hasEstimates: false, alertLevel: 'none', pendingPayment: null, breakdown: [] });
  });

  it('treats an unknown scope or metric as an invalid response with the generic copy', () => {
    let error: unknown;
    repository.month(NOVEMBER).subscribe({ error: (value) => (error = value) });

    http
      .expectOne((req) => req.url === URL)
      .flush(ok({ year: 2026, month: 11, plans: [{ ...STATUS_DTO, plan: { ...STATUS_DTO.plan, metric: 'weekly' } }] }));

    expect(error).toBeInstanceOf(BudgetError);
    expect((error as BudgetError).code).toBeNull();
    expect((error as BudgetError).message).toContain('Something went wrong');
  });

  it('lists the definitions and reads one plan', () => {
    let plans: BudgetPlan[] = [];
    let plan: BudgetPlan | undefined;
    repository.definitions().subscribe((value) => (plans = value));
    repository.get(7).subscribe((value) => (plan = value));

    http.expectOne(`${URL}/definitions`).flush(ok([PLAN_DTO]));
    http.expectOne(`${URL}/7`).flush(ok(PLAN_DTO));

    expect(plans.map((item) => item.name)).toEqual(['Hogar']);
    expect(plan).toMatchObject({
      id: 7,
      scope: 'categories',
      start: { year: 2026, month: 9 },
      end: { year: 2027, month: 3 },
      categories: [
        { id: 1, name: 'Alimentación' },
        { id: 4, name: 'Arriendo' },
      ],
      warningPercent: 75,
      criticalPercent: 95,
      isLocked: true,
    });
  });

  it('creates with the exact body: trimmed name, no end month when not recurring and only the ids of its scope', () => {
    let created: BudgetPlan | undefined;
    repository.create(INPUT).subscribe((value) => (created = value));

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      name: 'TC Nu',
      scope: 'accounts',
      metric: 'newDebt',
      currencyId: 1,
      amount: 500000,
      isRecurring: false,
      startYear: 2026,
      startMonth: 11,
      endYear: null,
      endMonth: null,
      categoryIds: [],
      accountIds: [9, 10],
      alertsEnabled: true,
      warningPercent: 70,
      criticalPercent: 90,
    });
    request.flush(ok({ ...PLAN_DTO, id: 12, name: 'TC Nu' }));

    expect(created?.id).toBe(12);
  });

  it('updates with PUT and keeps the end month of a recurring plan', () => {
    repository.update(7, { ...INPUT, isRecurring: true, scope: 'categories', metric: 'monthlyExpenses' }).subscribe();

    const request = http.expectOne(`${URL}/7`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toMatchObject({ endYear: 2027, endMonth: 1, categoryIds: [1], accountIds: [] });
    request.flush(ok(PLAN_DTO));
  });

  it('deletes a plan, accepting true or an empty 204', () => {
    let done = 0;
    repository.remove(7).subscribe(() => done++);
    repository.remove(8).subscribe(() => done++);

    http.expectOne(`${URL}/7`).flush(ok(true));
    http.expectOne(`${URL}/8`).flush(null, { status: 204, statusText: 'No Content' });

    expect(done).toBe(2);
  });

  it('asks the projection from a month with the number of months', () => {
    let count = 0;
    repository.projection(NOVEMBER, 6).subscribe((value) => (count = value.months.length));

    const request = http.expectOne((req) => req.url === `${URL}/projection`);
    expect(request.request.params.get('year')).toBe('2026');
    expect(request.request.params.get('month')).toBe('11');
    expect(request.request.params.get('months')).toBe('6');
    request.flush(
      ok({
        months: [
          { year: 2026, month: 11, isClosed: false, isFuture: false, plans: [STATUS_DTO] },
          { year: 2026, month: 12, isClosed: false, isFuture: true, plans: [] },
        ],
      }),
    );

    expect(count).toBe(2);
  });

  it('maps the alerts and acknowledges a threshold of a month', () => {
    let alerts: BudgetPlanAlert[] = [];
    repository.alerts(NOVEMBER).subscribe((value) => (alerts = value));

    const request = http.expectOne((req) => req.url === `${URL}/alerts`);
    expect(request.request.params.get('month')).toBe('11');
    request.flush(
      ok([
        { planId: 3, name: 'Obligaciones Nu', metric: 'debtObligations', currency: 'COP', year: 2026, month: 11, threshold: 100, level: 'exceeded', usagePercentage: 112.5, consumption: 900000, limit: 800000, overrun: 100000 },
      ]),
    );

    expect(alerts).toEqual([
      { planId: 3, name: 'Obligaciones Nu', metric: 'debtObligations', currency: 'COP', year: 2026, month: 11, threshold: 100, level: 'exceeded', usagePercentage: 112.5, consumption: 900000, limit: 800000, overrun: 100000 },
    ]);

    repository.acknowledge(3, { year: 2026, month: 11, threshold: 100 }).subscribe();
    const ack = http.expectOne(`${URL}/3/alerts/acknowledge`);
    expect(ack.request.method).toBe('POST');
    expect(ack.request.body).toEqual({ year: 2026, month: 11, threshold: 100 });
    ack.flush(ok(true));
  });

  it.each([
    [BudgetErrorCode.PlanNotFound, 404, 'That budget no longer exists. We refreshed the list.'],
    [BudgetErrorCode.PlanLocked, 409, 'This budget covers closed months: you can only change its name, its alerts and its end month.'],
    [BudgetErrorCode.PlanAccountNotCreditCard, 400, 'This budget type only accepts credit cards.'],
    [BudgetErrorCode.PlanAlertThresholdsInvalid, 400, 'The warning must be between 1 % and 99 %, and the critical level between the warning and 99 %.'],
    [BudgetErrorCode.PeriodClosed, 409, 'This month is closed: its limits cannot be changed.'],
  ])('translates %s into a BudgetError that keeps its code', (code, status, message) => {
    let error: unknown;
    repository.create(INPUT).subscribe({ error: (value) => (error = value) });

    http.expectOne(URL).flush(failure(code), { status, statusText: 'Error' });

    expect(error).toBeInstanceOf(BudgetError);
    expect((error as BudgetError).code).toBe(code);
    expect((error as BudgetError).message).toBe(message);
  });

  it('has a translation for every plan error code in both languages', () => {
    const es = budgetsEsCO as { errors: Record<string, string> };
    const en = budgetsEnUS as { errors: Record<string, string> };

    for (const code of Object.values(BudgetErrorCode)) {
      expect(es.errors[code], code).toBeTruthy();
      expect(en.errors[code], code).toBeTruthy();
    }
  });

  it('falls back to the backend message for an unknown code', () => {
    let error: unknown;
    repository.remove(7).subscribe({ error: (value) => (error = value) });

    http.expectOne(`${URL}/7`).flush(failure('SOMETHING_NEW', 'Mensaje del backend'), { status: 400, statusText: 'Bad Request' });

    expect((error as BudgetError).code).toBeNull();
    expect((error as BudgetError).message).toBe('Mensaje del backend');
  });
});

describe('BudgetAccountOptionsHttpRepository', () => {
  it('reads the accounts and marks credit cards and inactive accounts', () => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), BudgetAccountOptionsHttpRepository],
    });
    const http = TestBed.inject(HttpTestingController);
    let accounts: BudgetAccountOption[] = [];

    TestBed.inject(BudgetAccountOptionsHttpRepository)
      .list()
      .subscribe((value) => (accounts = value));
    http.expectOne(ACCOUNTS_URL).flush(
      ok([
        { id: 1, name: 'Bancolombia', currency: 'COP', kind: 'standard', isActive: true },
        { id: 3, name: 'TC Nu', currency: 'COP', kind: 'credit_card', isActive: true },
        { id: 6, name: 'Vieja', currency: 'COP', kind: null, isActive: false },
      ]),
    );

    expect(accounts).toEqual([
      { id: 1, name: 'Bancolombia', currency: 'COP', isCreditCard: false, isActive: true },
      { id: 3, name: 'TC Nu', currency: 'COP', isCreditCard: true, isActive: true },
      { id: 6, name: 'Vieja', currency: 'COP', isCreditCard: false, isActive: false },
    ]);
    http.verify();
  });
});
