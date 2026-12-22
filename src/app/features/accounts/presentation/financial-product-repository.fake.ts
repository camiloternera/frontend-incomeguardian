import { Observable, of, throwError } from 'rxjs';
import {
  AccountProducts,
  CalendarMonth,
  DebitBaselineDraft,
  ExemptionKind,
  FinancialInstitution,
  FinancialInstitutionDraft,
  FinancialParameter,
  FinancialProductOption,
  LowAmountStatus,
  ProductChangeDraft,
} from '../domain/financial-product';
import { FinancialProductRepository } from '../domain/financial-product.repository';

/** El catálogo de productos que devuelve hoy el backend. */
export const FAKE_PRODUCTS: FinancialProductOption[] = [
  { code: 'cash', forCreditCards: false, hasLowAmountLimits: false },
  { code: 'savingsAccount', forCreditCards: false, hasLowAmountLimits: false },
  { code: 'checkingAccount', forCreditCards: false, hasLowAmountLimits: false },
  { code: 'ordinaryDeposit', forCreditCards: false, hasLowAmountLimits: false },
  { code: 'lowAmountDeposit', forCreditCards: false, hasLowAmountLimits: true },
  { code: 'creditCard', forCreditCards: true, hasLowAmountLimits: false },
  { code: 'other', forCreditCards: false, hasLowAmountLimits: false },
];

/** Entidades: dos del catálogo global y una propia. */
export const FAKE_INSTITUTIONS: FinancialInstitution[] = [
  { id: 1, name: 'Bancolombia', kind: 'bank', isGlobal: true, isActive: true },
  { id: 2, name: 'Nequi', kind: 'electronicPayments', isGlobal: true, isActive: true },
  { id: 30, name: 'Cooperativa del barrio', kind: 'cooperative', isGlobal: false, isActive: true },
];

/** Parámetros vigentes en 2026 con su fuente. */
export const FAKE_PARAMETERS: FinancialParameter[] = [
  {
    id: 1,
    countryCode: 'CO',
    code: 'LOW_AMOUNT_BALANCE_LIMIT',
    value: 210.5,
    unit: 'UVT',
    effectiveFrom: '2022-12-29',
    effectiveTo: null,
    sourceReference: 'Decreto 2555 de 2010, art. 2.1.15.1.2 literal a)',
    sourceUrl: 'https://example.gov.co/decreto-2555',
  },
  {
    id: 2,
    countryCode: 'CO',
    code: 'LOW_AMOUNT_MONTHLY_DEBIT_LIMIT',
    value: 210.5,
    unit: 'UVT',
    effectiveFrom: '2022-12-29',
    effectiveTo: null,
    sourceReference: 'Decreto 2555 de 2010, art. 2.1.15.1.2 literal b)',
    sourceUrl: null,
  },
  {
    id: 3,
    countryCode: 'CO',
    code: 'UVT',
    value: 52374,
    unit: 'COP',
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-12-31',
    sourceReference: 'Resolución DIAN 000238 de 2025',
    sourceUrl: null,
  },
];

/** Estado de un depósito de bajo monto en diciembre de 2026, con los débitos cerca del límite. */
export function sampleLowAmountStatus(overrides: Partial<LowAmountStatus> = {}): LowAmountStatus {
  return {
    accountId: 12,
    accountName: 'Nequi',
    currency: 'COP',
    year: 2026,
    month: 12,
    product: 'lowAmountDeposit',
    applies: true,
    windows: [{ from: '2026-12-01', to: '2026-12-31' }],
    informationFrom: '2026-10-01',
    informationStatus: 'complete',
    parametersAvailable: true,
    missingParameters: [],
    isEstimated: false,
    estimateReasons: [],
    parameters: [
      {
        code: 'LOW_AMOUNT_BALANCE_LIMIT',
        value: 210.5,
        unit: 'UVT',
        effectiveFrom: '2022-12-29',
        effectiveTo: null,
        sourceReference: 'Decreto 2555 de 2010, art. 2.1.15.1.2 literal a)',
        sourceUrl: 'https://example.gov.co/decreto-2555',
      },
    ],
    balance: {
      referenceDate: '2026-12-21',
      currentBalance: 5000000,
      exemptBalance: 0,
      eligibleBalance: 5000000,
      peakEligibleBalance: 6000000,
      peakDate: '2026-12-10',
      maximumBalance: 11024727,
      usage: { limit: 11024727, used: 5000000, remaining: 6024727, excess: 0, usedPercent: 45.35, level: 'normal' },
      exceededDuringMonth: false,
    },
    debits: {
      recorded: 9000000,
      baseline: 1000000,
      baselineReferenceDate: '2026-12-05',
      exempt: 0,
      total: 10000000,
      maximumMonthlyDebits: 11024727,
      usage: { limit: 11024727, used: 10000000, remaining: 1024727, excess: 0, usedPercent: 90.71, level: 'near' },
      breakdown: { expenses: 4000000, transfers: 4500000, cardPayments: 500000, charges: 0, taxes: 0 },
    },
    movements: [
      {
        transactionId: 501,
        date: '2026-12-08',
        direction: 'debit',
        kind: 'transfer',
        description: 'A mis ahorros',
        amount: 4500000,
        countsForDebits: true,
        exclusionReason: null,
        exemption: null,
      },
      {
        transactionId: 502,
        date: '2026-12-09',
        direction: 'credit',
        kind: 'income',
        description: 'Subsidio',
        amount: 300000,
        countsForDebits: false,
        exclusionReason: null,
        exemption: 'governmentSubsidy',
      },
    ],
    baseline: { id: 4, year: 2026, month: 12, amount: 1000000, referenceDate: '2026-12-05', note: null },
    alerts: [{ code: 'LOW_AMOUNT_DEBITS_NEAR', limit: 'debits', level: 'near', message: 'Debits near the limit' }],
    gmf: null,
    ...overrides,
  };
}

/** Productos financieros en memoria para los tests de presentation; anota cada llamada. `failWith` fuerza el siguiente error. */
export class FakeFinancialProductRepository extends FinancialProductRepository {
  institutionList: FinancialInstitution[] = [...FAKE_INSTITUTIONS];
  productList: FinancialProductOption[] = [...FAKE_PRODUCTS];
  parameterList: FinancialParameter[] = [...FAKE_PARAMETERS];
  productsResult: AccountProducts = {
    accountId: 12,
    currentProduct: 'lowAmountDeposit',
    periods: [
      { id: 1, product: 'savingsAccount', effectiveFrom: '2026-10-01', effectiveTo: '2026-11-30', isCurrent: false },
      { id: 2, product: 'lowAmountDeposit', effectiveFrom: '2026-12-01', effectiveTo: null, isCurrent: true },
    ],
  };
  statusResult: LowAmountStatus = sampleLowAmountStatus();
  failWith: unknown = null;
  calls: { action: string; args?: unknown }[] = [];

  institutions(): Observable<FinancialInstitution[]> {
    this.calls.push({ action: 'institutions' });
    return this.respond(() => [...this.institutionList]);
  }

  createInstitution(draft: FinancialInstitutionDraft): Observable<FinancialInstitution> {
    this.calls.push({ action: 'createInstitution', args: draft });
    return this.respond(() => {
      const created: FinancialInstitution = { id: 77, name: draft.name, kind: draft.kind, isGlobal: false, isActive: true };
      this.institutionList = [...this.institutionList, created];
      return created;
    });
  }

  products(): Observable<FinancialProductOption[]> {
    return this.respond(() => [...this.productList]);
  }

  parameters(day: string): Observable<FinancialParameter[]> {
    this.calls.push({ action: 'parameters', args: day });
    return this.respond(() => [...this.parameterList]);
  }

  accountProducts(accountId: number): Observable<AccountProducts> {
    this.calls.push({ action: 'accountProducts', args: accountId });
    return this.respond(() => ({ ...this.productsResult, accountId }));
  }

  changeProduct(accountId: number, draft: ProductChangeDraft): Observable<AccountProducts> {
    this.calls.push({ action: 'changeProduct', args: { accountId, draft } });
    return this.respond(() => ({ ...this.productsResult, accountId, currentProduct: draft.product }));
  }

  lowAmount(accountId: number, month?: CalendarMonth): Observable<LowAmountStatus> {
    this.calls.push({ action: 'lowAmount', args: { accountId, month } });
    return this.respond(() => ({
      ...this.statusResult,
      accountId,
      year: month?.year ?? this.statusResult.year,
      month: month?.month ?? this.statusResult.month,
    }));
  }

  setBaseline(accountId: number, draft: DebitBaselineDraft): Observable<LowAmountStatus> {
    this.calls.push({ action: 'setBaseline', args: { accountId, draft } });
    return this.respond(() => this.statusResult);
  }

  deleteBaseline(accountId: number, month: CalendarMonth): Observable<LowAmountStatus> {
    this.calls.push({ action: 'deleteBaseline', args: { accountId, month } });
    return this.respond(() => ({ ...this.statusResult, baseline: null }));
  }

  setExemption(accountId: number, transactionId: number, kind: ExemptionKind | null): Observable<LowAmountStatus> {
    this.calls.push({ action: 'setExemption', args: { accountId, transactionId, kind } });
    return this.respond(() => this.statusResult);
  }

  /** Llamadas de una acción, en orden. */
  callsOf(action: string): { action: string; args?: unknown }[] {
    return this.calls.filter((call) => call.action === action);
  }

  private respond<T>(value: () => T): Observable<T> {
    const error = this.failWith;
    this.failWith = null;

    return error ? throwError(() => error) : of(value());
  }
}
