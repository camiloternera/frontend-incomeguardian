import { alertThresholdsValid, barWidth, hasEstimateWarning, isValidShape, kindOf, periodValid, shapeOf } from './budget-plan';

describe('budget plan rules', () => {
  it('tells the kind from scope, metric and the number of categories', () => {
    expect(kindOf({ scope: 'global', metric: 'monthlyExpenses', categories: [] })).toBe('global');
    expect(kindOf({ scope: 'categories', metric: 'monthlyExpenses', categories: [{ id: 1, name: 'A' }] })).toBe('category');
    expect(
      kindOf({ scope: 'categories', metric: 'monthlyExpenses', categories: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] }),
    ).toBe('categoryGroup');
    expect(kindOf({ scope: 'accounts', metric: 'monthlyExpenses', categories: [] })).toBe('account');
    expect(kindOf({ scope: 'global', metric: 'cardPurchases', categories: [] })).toBe('cardPurchases');
    expect(kindOf({ scope: 'accounts', metric: 'newDebt', categories: [] })).toBe('cardPurchases');
    expect(kindOf({ scope: 'accounts', metric: 'debtObligations', categories: [] })).toBe('debtObligations');
  });

  it('maps each kind to the scope and metric the backend expects', () => {
    const none = { includeAdvances: false, accountCount: 0 };

    expect(shapeOf('global', none)).toEqual({ scope: 'global', metric: 'monthlyExpenses' });
    expect(shapeOf('categoryGroup', none)).toEqual({ scope: 'categories', metric: 'monthlyExpenses' });
    expect(shapeOf('account', { ...none, accountCount: 2 })).toEqual({ scope: 'accounts', metric: 'monthlyExpenses' });
    // Sin tarjetas elegidas, todas las tarjetas de la moneda.
    expect(shapeOf('cardPurchases', none)).toEqual({ scope: 'global', metric: 'cardPurchases' });
    expect(shapeOf('cardPurchases', { includeAdvances: true, accountCount: 1 })).toEqual({ scope: 'accounts', metric: 'newDebt' });
    expect(shapeOf('debtObligations', { ...none, accountCount: 3 })).toEqual({ scope: 'accounts', metric: 'debtObligations' });
  });

  it('only accepts categories with the monthly spending metric', () => {
    expect(isValidShape('categories', 'monthlyExpenses')).toBe(true);
    expect(isValidShape('categories', 'cardPurchases')).toBe(false);
    expect(isValidShape('accounts', 'debtObligations')).toBe(true);
  });

  it('validates alert thresholds and the period like the backend', () => {
    expect(alertThresholdsValid(70, 90)).toBe(true);
    expect(alertThresholdsValid(90, 90)).toBe(false);
    expect(alertThresholdsValid(0, 50)).toBe(false);
    expect(alertThresholdsValid(80, 100)).toBe(false);
    expect(alertThresholdsValid(70.5, 90)).toBe(false);
    expect(periodValid({ year: 2026, month: 11 }, null)).toBe(true);
    expect(periodValid({ year: 2026, month: 11 }, { year: 2026, month: 10 })).toBe(false);
  });

  it('caps the bar at 100 while the real percentage may go beyond', () => {
    expect(barWidth(112.5)).toBe(100);
    expect(barWidth(42)).toBe(42);
    expect(barWidth(null)).toBe(0);
  });

  it('warns by estimate only when the projected level is worse than the recognized one (phase 06)', () => {
    expect(hasEstimateWarning({ alertLevel: 'critical', projectedAlertLevel: 'exceeded' })).toBe(true);
    expect(hasEstimateWarning({ alertLevel: 'none', projectedAlertLevel: 'warning' })).toBe(true);
    expect(hasEstimateWarning({ alertLevel: 'exceeded', projectedAlertLevel: 'exceeded' })).toBe(false);
    expect(hasEstimateWarning({ alertLevel: 'warning', projectedAlertLevel: 'warning' })).toBe(false);
  });
});
