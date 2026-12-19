import {
  BUDGETABLE_CATEGORY_TYPES,
  BudgetRow,
  BudgetSummary,
  BudgetTotal,
  barPercent,
  blocksOf,
  daysLeftInMonth,
  hasBudget,
  installmentPurchases,
  parseMonth,
  shiftMonth,
  emptyTotal,
  totalPercent,
  usageOf,
  usagePercent,
} from './budget';

function total(overrides: Partial<BudgetTotal> & Pick<BudgetTotal, 'currency'>): BudgetTotal {
  return { ...emptyTotal(overrides.currency), ...overrides };
}

function row(overrides: Partial<BudgetRow>): BudgetRow {
  return {
    categoryId: 1,
    categoryName: 'Mercado',
    categoryType: 'expense',
    currency: 'COP',
    currencyId: overrides.currency === 'USD' ? 2 : 1,
    budgetAmount: 100,
    spentAmount: 40,
    availableAmount: 60,
    percentUsed: 40,
    recurringAmount: null,
    source: 'recurring',
    monthAmount: null,
    overrunAmount: 0,
    installmentsSpent: 0,
    scheduledAmount: 0,
    recognizedAmount: 40,
    estimatedInterest: 0,
    projectedSpent: 40,
    projectedAvailable: 60,
    installments: [],
    ...overrides,
  };
}

describe('usageOf y barPercent', () => {
  it('distingue disponible, completo y sobregiro', () => {
    expect(usageOf(row({}))).toBe('partial');
    expect(barPercent(row({}))).toBe(40);
    expect(usageOf(row({ spentAmount: 100 }))).toBe('full');
    expect(usageOf(row({ spentAmount: 125 }))).toBe('over');
    expect(barPercent(row({ spentAmount: 125 }))).toBe(100);
  });

  it('trata un tope propio de 0 como pausado y la fila sin tope como sin presupuesto', () => {
    expect(usageOf(row({ source: 'month', budgetAmount: 0, spentAmount: 0 }))).toBe('paused');
    expect(barPercent(row({ source: 'month', budgetAmount: 0, spentAmount: 0 }))).toBe(0);
    expect(usageOf(row({ source: 'none', budgetAmount: 0, spentAmount: 38 }))).toBe('unbudgeted');
    expect(barPercent(row({ source: 'none', budgetAmount: 0, spentAmount: 38 }))).toBe(100);
  });
});

describe('usagePercent', () => {
  it('devuelve el porcentaje real sin tope en 100 y null sin límite', () => {
    // Caso 2: límite 400.000 y consumo 450.000 → 112,5 %.
    expect(usagePercent(row({ budgetAmount: 400000, spentAmount: 450000, percentUsed: 112.5 }))).toBe(112.5);
    expect(usagePercent(row({ budgetAmount: 400000, spentAmount: 450000, percentUsed: null }))).toBe(112.5);
    expect(usagePercent(row({ source: 'none', budgetAmount: 0, spentAmount: 38, percentUsed: null }))).toBeNull();
  });
});

describe('BUDGETABLE_CATEGORY_TYPES', () => {
  it('solo admite presupuestos en categorías de gasto', () => {
    expect(BUDGETABLE_CATEGORY_TYPES).toEqual(['expense']);
  });
});

describe('totalPercent', () => {
  it('redondea y no divide por cero', () => {
    expect(totalPercent(total({ currency: 'COP', budget: 3490000, spent: 2368100, available: 1121900 }))).toBe(68);
    expect(totalPercent(total({ currency: 'COP', budget: 0, spent: 10, available: -10 }))).toBeNull();
  });
});

describe('blocksOf', () => {
  it('agrupa por moneda con los pesos primero', () => {
    const summary: BudgetSummary = {
      year: 2026,
      month: 11,
      isClosed: false,
      isFuture: false,
      rows: [row({ categoryId: 8, currency: 'USD' }), row({ categoryId: 1 }), row({ categoryId: 2 })],
      totals: [
        total({ currency: 'USD', budget: 100, spent: 40, available: 60 }),
        total({ currency: 'COP', budget: 200, spent: 80, available: 120 }),
      ],
    };

    const blocks = blocksOf(summary);

    expect(blocks.map((block) => block.currency)).toEqual(['COP', 'USD']);
    expect(blocks[0].rows.map((item) => item.categoryId)).toEqual([1, 2]);
    expect(blocks[1].total.budget).toBe(100);
  });
});

describe('hasBudget', () => {
  it('solo cuenta los topes de esa moneda, no las filas sin tope', () => {
    const summary: BudgetSummary = {
      year: 2026,
      month: 11,
      isClosed: false,
      isFuture: false,
      rows: [row({ categoryId: 1 }), row({ categoryId: 5, source: 'none' })],
      totals: [],
    };

    expect(hasBudget(summary, { categoryId: 1, currency: 'COP' })).toBe(true);
    expect(hasBudget(summary, { categoryId: 1, currency: 'USD' })).toBe(false);
    expect(hasBudget(summary, { categoryId: 5, currency: 'COP' })).toBe(false);
  });
});

describe('meses', () => {
  it('cuenta los días que faltan sin el de hoy', () => {
    expect(daysLeftInMonth('2026-11-09')).toBe(21);
    expect(daysLeftInMonth('2026-02-28')).toBe(0);
  });

  it('lee y desplaza meses', () => {
    expect(parseMonth('2026-10')).toEqual({ year: 2026, month: 10 });
    expect(parseMonth('2026-00')).toBeNull();
    expect(shiftMonth({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
  });
});

describe('installmentPurchases', () => {
  it('solo cuenta las compras a más de una cuota', () => {
    const installment = (transactionId: number, installments: number) => ({
      transactionId,
      description: null,
      number: 1,
      installments,
      accountId: 9,
      accountName: 'Visa',
      purchaseDate: '2026-11-03',
      dueDate: '2026-12-05',
      amount: 1000,
      isScheduled: false,
    });

    const purchases = installmentPurchases({ installments: [installment(1, 1), installment(2, 3), installment(3, 12)] });

    expect(purchases.map((item) => item.transactionId)).toEqual([2, 3]);
  });
});
