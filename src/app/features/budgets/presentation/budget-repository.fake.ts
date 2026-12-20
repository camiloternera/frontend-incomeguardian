import { Routes } from '@angular/router';
import { FakePeriodRepository, provideFakePeriods } from '@features/periods/testing';
import { Observable, of, throwError } from 'rxjs';
import {
  BudgetCategoryOption,
  BudgetCategoryType,
  BudgetKey,
  BudgetMonth,
  BudgetMovement,
  BudgetProjection,
  BudgetRow,
  BudgetSummary,
  BudgetTotal,
  emptyTotal,
  formatMonthKey,
  shiftMonth,
} from '../domain/budget';
import {
  BudgetCategoryOptionsRepository,
  BudgetMovementsRepository,
  BudgetRepository,
  BudgetTarget,
} from '../domain/budget.repository';
import {
  BudgetAccountOption,
  BudgetPlan,
  BudgetPlanAlert,
  BudgetPlanInput,
  BudgetPlanMonth,
  BudgetPlanProjection,
  BudgetPlanStatus,
} from '../domain/budget-plan';
import { BudgetAccountOptionsRepository, BudgetPlanAlertAck, BudgetPlanRepository } from '../domain/budget-plan.repository';
import { budgetsRoutes } from '../budgets.routes';

/** Devuelve el error pendiente (una sola vez) o el valor calculado. */
function respond<T>(owner: { failWith: unknown }, value: () => T): Observable<T> {
  const error = owner.failWith;
  owner.failWith = null;

  return error ? throwError(() => error) : of(value());
}

/** Arma una fila del resumen con valores por defecto razonables. */
export function budgetRow(overrides: Partial<BudgetRow> & Pick<BudgetRow, 'categoryId' | 'categoryName'>): BudgetRow {
  const budgetAmount = overrides.budgetAmount ?? 0;
  const spentAmount = overrides.spentAmount ?? 0;

  return {
    categoryType: 'expense',
    currency: 'COP',
    // Ids del catálogo falso de `@core/currencies/currency-catalog.testing`.
    currencyId: overrides.currency === 'USD' ? 2 : 1,
    budgetAmount,
    spentAmount,
    availableAmount: budgetAmount - spentAmount,
    percentUsed: budgetAmount > 0 ? Math.round((spentAmount / budgetAmount) * 1000) / 10 : null,
    recurringAmount: null,
    source: 'recurring',
    monthAmount: null,
    overrunAmount: overrides.source === 'none' ? 0 : Math.max(0, spentAmount - budgetAmount),
    installmentsSpent: 0,
    scheduledAmount: 0,
    recognizedAmount: spentAmount - (overrides.scheduledAmount ?? 0),
    estimatedInterest: 0,
    projectedSpent: spentAmount + (overrides.estimatedInterest ?? 0),
    projectedAvailable: budgetAmount - spentAmount - (overrides.estimatedInterest ?? 0),
    installments: [],
    ...overrides,
  };
}

/** Totales de una moneda con valores por defecto coherentes. */
export function budgetTotal(overrides: Partial<BudgetTotal> & Pick<BudgetTotal, 'currency'>): BudgetTotal {
  const base = emptyTotal(overrides.currency);
  const budget = overrides.budget ?? base.budget;
  const spent = overrides.spent ?? base.spent;

  return {
    ...base,
    budget,
    spent,
    available: budget - spent,
    overrun: 0,
    projectedSpent: spent,
    projectedAvailable: budget - spent,
    ...overrides,
  };
}

/** Un resumen vacío del mes. */
export function emptySummary(month: BudgetMonth, isFuture = false): BudgetSummary {
  return { ...month, isClosed: false, isFuture, rows: [], totals: [] };
}

/** Resumen de ejemplo: pesos con varios estados y una fila en dólares. */
export function sampleSummary(month: BudgetMonth): BudgetSummary {
  return {
    ...month,
    isClosed: false,
    isFuture: false,
    rows: [
      budgetRow({ categoryId: 1, categoryName: 'Alimentación', budgetAmount: 850000, spentAmount: 30000, source: 'month', recurringAmount: 800000 }),
      budgetRow({ categoryId: 3, categoryName: 'Suscripciones', budgetAmount: 60000, spentAmount: 74900 }),
      budgetRow({ categoryId: 4, categoryName: 'Vivienda', budgetAmount: 1800000, spentAmount: 1800000 }),
      budgetRow({ categoryId: 5, categoryName: 'Salud', spentAmount: 38200, source: 'none' }),
      budgetRow({ categoryId: 6, categoryName: 'Gimnasio', source: 'month', recurringAmount: 120000 }),
      budgetRow({ categoryId: 7, categoryName: 'Salidas al cine', budgetAmount: 80000, spentAmount: 25000 }),
      budgetRow({ categoryId: 8, categoryName: 'Software', currency: 'USD', budgetAmount: 40, spentAmount: 24 }),
    ],
    totals: [
      budgetTotal({ currency: 'COP', budget: 2790000, spent: 1968100, overrun: 14900 }),
      budgetTotal({ currency: 'USD', budget: 40, spent: 24 }),
    ],
  };
}

/** Presupuesto en memoria: devuelve el resumen de cada mes y anota cada escritura. */
export class FakeBudgetRepository extends BudgetRepository {
  /** Resumen por mes (`YYYY-MM`); un mes sin entrada vuelve vacío. */
  summaries: Record<string, BudgetSummary> = {};
  failWith: unknown = null;
  /** Error de la próxima escritura; el resumen usa `failWith`. */
  writeFailWith: unknown = null;
  requested: BudgetMonth[] = [];
  calls: { action: string; args: unknown[] }[] = [];
  /** Error de la próxima proyección; el resumen usa `failWith`. */
  projectionFailWith: unknown = null;
  /** Proyecciones pedidas: desde qué mes y cuántos meses. */
  projectionRequests: { from: BudgetMonth | null; months: number }[] = [];
  /** Mes en curso de la proyección cuando no se indica `from`. */
  projectionStart: BudgetMonth = { year: 2026, month: 11 };

  summary(month: BudgetMonth): Observable<BudgetSummary> {
    this.requested.push(month);

    return respond(this, () => this.summaries[formatMonthKey(month)] ?? emptySummary(month));
  }

  /** Un resumen por mes desde `from`, tomado de `summaries` (vacío si no hay). */
  projection(from: BudgetMonth | null, months: number): Observable<BudgetProjection> {
    this.projectionRequests.push({ from, months });
    const owner = { failWith: this.projectionFailWith };
    this.projectionFailWith = null;
    const start = from ?? this.projectionStart;

    return respond(owner, () => ({
      months: Array.from({ length: months }, (_, index) => {
        const month = shiftMonth(start, index);

        return this.summaries[formatMonthKey(month)] ?? emptySummary(month, index > 0);
      }),
    }));
  }

  saveRecurring(target: BudgetTarget, amount: number, from: BudgetMonth): Observable<void> {
    return this.write('saveRecurring', [target, amount, from]);
  }

  removeRecurring(key: BudgetKey, from: BudgetMonth): Observable<void> {
    return this.write('removeRecurring', [{ categoryId: key.categoryId, currencyId: key.currencyId }, from]);
  }

  saveMonth(month: BudgetMonth, target: BudgetTarget, amount: number): Observable<void> {
    return this.write('saveMonth', [month, target, amount]);
  }

  removeMonth(month: BudgetMonth, key: BudgetKey): Observable<void> {
    return this.write('removeMonth', [month, { categoryId: key.categoryId, currencyId: key.currencyId }]);
  }

  private write(action: string, args: unknown[]): Observable<void> {
    this.calls.push({ action, args });
    const owner = { failWith: this.writeFailWith };
    this.writeFailWith = null;

    return respond(owner, () => undefined);
  }
}

/** Categorías en memoria: gastos, una transferencia, un ingreso y una desactivada. */
export class FakeBudgetCategoryOptionsRepository extends BudgetCategoryOptionsRepository {
  categories: BudgetCategoryOption[] = [
    { id: 1, name: 'Alimentación', type: 'expense', isActive: true },
    { id: 2, name: 'Transporte', type: 'expense', isActive: true },
    { id: 3, name: 'Suscripciones', type: 'expense', isActive: true },
    { id: 4, name: 'Vivienda', type: 'expense', isActive: true },
    { id: 5, name: 'Salud', type: 'expense', isActive: true },
    { id: 6, name: 'Gimnasio', type: 'expense', isActive: true },
    { id: 7, name: 'Salidas al cine', type: 'expense', isActive: false },
    { id: 8, name: 'Software', type: 'expense', isActive: true },
    { id: 9, name: 'Ahorro para viaje', type: 'transfer', isActive: true },
    { id: 10, name: 'Salario', type: null, isActive: true },
  ];
  failWith: unknown = null;

  list(): Observable<BudgetCategoryOption[]> {
    return respond(this, () => [...this.categories]);
  }
}

/** Gastos de cuentas normales en memoria; devuelve `movements` y anota cada pedido. */
export class FakeBudgetMovementsRepository extends BudgetMovementsRepository {
  movements: BudgetMovement[] = [];
  failWith: unknown = null;
  requested: { month: BudgetMonth; key: BudgetKey; type: BudgetCategoryType }[] = [];

  list(month: BudgetMonth, key: BudgetKey, type: BudgetCategoryType): Observable<BudgetMovement[]> {
    this.requested.push({ month, key, type });

    return respond(this, () => [...this.movements]);
  }
}

/** Arma la definición de un presupuesto multidimensional con valores por defecto razonables. */
export function budgetPlan(overrides: Partial<BudgetPlan> & Pick<BudgetPlan, 'id' | 'name'>): BudgetPlan {
  return {
    scope: 'global',
    metric: 'monthlyExpenses',
    currencyId: overrides.currency === 'USD' ? 2 : 1,
    currency: 'COP',
    amount: 1000000,
    isRecurring: true,
    start: { year: 2026, month: 1 },
    end: null,
    categories: [],
    accounts: [],
    alertsEnabled: true,
    warningPercent: 70,
    criticalPercent: 90,
    isLocked: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: null,
    ...overrides,
  };
}

/** Estado de un presupuesto en un mes con valores coherentes a partir del límite y el consumo. */
export function planStatus(
  plan: BudgetPlan,
  month: BudgetMonth,
  overrides: Partial<Omit<BudgetPlanStatus, 'plan'>> = {},
): BudgetPlanStatus {
  const limit = overrides.limit ?? plan.amount;
  const consumption = overrides.consumption ?? 0;
  const estimatedAmount = overrides.estimatedAmount ?? 0;
  const scheduledAmount = overrides.scheduledAmount ?? 0;
  const usage = limit > 0 ? Math.round((consumption / limit) * 1000) / 10 : null;
  const projectedConsumption = consumption + estimatedAmount;
  const projectedUsage = limit > 0 ? Math.round((projectedConsumption / limit) * 1000) / 10 : null;
  const levelOf = (percent: number | null): BudgetPlanStatus['alertLevel'] =>
    percent === null
      ? 'none'
      : percent >= 100
        ? 'exceeded'
        : percent >= plan.criticalPercent
          ? 'critical'
          : percent >= plan.warningPercent
            ? 'warning'
            : 'none';

  return {
    plan,
    year: month.year,
    month: month.month,
    limit,
    consumption,
    remaining: limit - consumption,
    overrun: Math.max(0, consumption - limit),
    usagePercentage: usage,
    projectedConsumption,
    projectedRemaining: limit - projectedConsumption,
    projectedUsagePercentage: limit > 0 ? Math.round((projectedConsumption / limit) * 1000) / 10 : null,
    confirmedAmount: consumption - scheduledAmount,
    scheduledAmount,
    estimatedAmount,
    hasEstimates: estimatedAmount > 0,
    alertLevel: levelOf(usage),
    projectedAlertLevel: levelOf(projectedUsage),
    projectedOverrun: Math.max(0, projectedConsumption - limit),
    projectionIncomplete: false,
    pendingPayment: null,
    breakdown: [],
    ...overrides,
  };
}

/** Presupuestos multidimensionales en memoria: estado por mes, definiciones, alertas y escrituras anotadas. */
export class FakeBudgetPlanRepository extends BudgetPlanRepository {
  /** Estado por mes (`YYYY-MM`); un mes sin entrada vuelve sin presupuestos. */
  months: Record<string, BudgetPlanMonth> = {};
  /** Definiciones por id, para `get`. */
  plans: BudgetPlan[] = [];
  /** Alertas por mes (`YYYY-MM`). */
  alertsByMonth: Record<string, BudgetPlanAlert[]> = {};
  failWith: unknown = null;
  writeFailWith: unknown = null;
  alertsFailWith: unknown = null;
  projectionFailWith: unknown = null;
  requested: BudgetMonth[] = [];
  projectionRequests: { from: BudgetMonth; months: number }[] = [];
  calls: { action: string; args: unknown[] }[] = [];
  private nextId = 100;

  month(month: BudgetMonth): Observable<BudgetPlanMonth> {
    this.requested.push(month);

    return respond(this, () => this.months[formatMonthKey(month)] ?? { ...month, isClosed: false, isFuture: false, plans: [] });
  }

  definitions(): Observable<BudgetPlan[]> {
    return respond(this, () => [...this.plans]);
  }

  get(id: number): Observable<BudgetPlan> {
    const plan = this.plans.find((item) => item.id === id);

    if (!plan && !this.failWith) {
      return throwError(() => this.notFound);
    }

    return respond(this, () => plan!);
  }

  /** Error que devuelve `get` cuando el id no existe; los specs lo reemplazan por un `BudgetError`. */
  notFound: unknown = new Error('not found');

  create(input: BudgetPlanInput): Observable<BudgetPlan> {
    return this.write('create', [input], () => this.toPlan(this.nextId++, input));
  }

  update(id: number, input: BudgetPlanInput): Observable<BudgetPlan> {
    return this.write('update', [id, input], () => this.toPlan(id, input));
  }

  remove(id: number): Observable<void> {
    return this.write('remove', [id], () => undefined);
  }

  projection(from: BudgetMonth, months: number): Observable<BudgetPlanProjection> {
    this.projectionRequests.push({ from, months });
    const owner = { failWith: this.projectionFailWith };
    this.projectionFailWith = null;

    return respond(owner, () => ({
      months: Array.from({ length: months }, (_, index) => {
        const month = shiftMonth(from, index);

        return this.months[formatMonthKey(month)] ?? { ...month, isClosed: false, isFuture: index > 0, plans: [] };
      }),
    }));
  }

  alerts(month: BudgetMonth): Observable<BudgetPlanAlert[]> {
    const owner = { failWith: this.alertsFailWith };
    this.alertsFailWith = null;

    return respond(owner, () => [...(this.alertsByMonth[formatMonthKey(month)] ?? [])]);
  }

  acknowledge(planId: number, ack: BudgetPlanAlertAck): Observable<void> {
    return this.write('acknowledge', [planId, ack], () => {
      const key = formatMonthKey(ack);
      // Reconocido: el umbral (y los menores) no vuelve a llegar ese mes.
      this.alertsByMonth[key] = (this.alertsByMonth[key] ?? []).filter(
        (alert) => !(alert.planId === planId && alert.threshold <= ack.threshold),
      );
    });
  }

  private write<T>(action: string, args: unknown[], value: () => T): Observable<T> {
    this.calls.push({ action, args });
    const owner = { failWith: this.writeFailWith };
    this.writeFailWith = null;

    return respond(owner, value);
  }

  private toPlan(id: number, input: BudgetPlanInput): BudgetPlan {
    return budgetPlan({
      id,
      name: input.name,
      scope: input.scope,
      metric: input.metric,
      currencyId: input.currencyId,
      currency: input.currencyId === 2 ? 'USD' : 'COP',
      amount: input.amount,
      isRecurring: input.isRecurring,
      start: input.start,
      end: input.end,
      categories: input.categoryIds.map((categoryId) => ({ id: categoryId, name: `#${categoryId}` })),
      accounts: input.accountIds.map((accountId) => ({ id: accountId, name: `#${accountId}`, isCreditCard: false })),
      alertsEnabled: input.alertsEnabled,
      warningPercent: input.warningPercent,
      criticalPercent: input.criticalPercent,
    });
  }
}

/** Cuentas en memoria: dos normales y dos tarjetas en pesos, una cuenta en dólares y una desactivada. */
export class FakeBudgetAccountOptionsRepository extends BudgetAccountOptionsRepository {
  accounts: BudgetAccountOption[] = [
    { id: 1, name: 'Bancolombia', currency: 'COP', isCreditCard: false, isActive: true },
    { id: 2, name: 'Nequi', currency: 'COP', isCreditCard: false, isActive: true },
    { id: 3, name: 'TC Nu', currency: 'COP', isCreditCard: true, isActive: true },
    { id: 4, name: 'TC Visa', currency: 'COP', isCreditCard: true, isActive: true },
    { id: 5, name: 'Cuenta USD', currency: 'USD', isCreditCard: false, isActive: true },
    { id: 6, name: 'Cuenta vieja', currency: 'COP', isCreditCard: false, isActive: false },
  ];
  failWith: unknown = null;

  list(): Observable<BudgetAccountOption[]> {
    return respond(this, () => [...this.accounts]);
  }
}

/** Los puertos falsos del dominio y el cierre de períodos. */
export class BudgetFakes {
  readonly budgets = new FakeBudgetRepository();
  readonly categories = new FakeBudgetCategoryOptionsRepository();
  readonly movements = new FakeBudgetMovementsRepository();
  readonly plans = new FakeBudgetPlanRepository();
  readonly accounts = new FakeBudgetAccountOptionsRepository();
  readonly periods = new FakePeriodRepository();
}

/** Las rutas reales del dominio montadas en `/budgets`, con los puertos falsos en lugar de los HTTP. */
export function fakeBudgetsRoutes(fakes = new BudgetFakes()): Routes {
  const [root] = budgetsRoutes;

  return [
    {
      path: 'budgets',
      children: [
        {
          ...root,
          providers: [
            ...(root.providers ?? []),
            { provide: BudgetRepository, useValue: fakes.budgets },
            { provide: BudgetCategoryOptionsRepository, useValue: fakes.categories },
            { provide: BudgetMovementsRepository, useValue: fakes.movements },
            { provide: BudgetPlanRepository, useValue: fakes.plans },
            { provide: BudgetAccountOptionsRepository, useValue: fakes.accounts },
            ...provideFakePeriods(fakes.periods),
          ],
        },
      ],
    },
  ];
}
