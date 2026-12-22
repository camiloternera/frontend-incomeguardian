import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { AccountError, AccountErrorCode } from '../domain/account-error';
import { LowAmountStatus } from '../domain/financial-product';
import { FinancialProductHttpRepository } from './financial-product-http.repository';
import { LowAmountStatusDto } from './financial-product.dto';

const API = `${environment.apiUrl}/api/v1`;

function ok(data: unknown) {
  return { data, isSuccess: true, message: 'ok', errors: [] };
}

function failure(code: string) {
  return { data: null, isSuccess: false, message: '', errors: [{ code, message: 'Backend message' }] };
}

/** Un mes con el saldo excedido: la capacidad restante llega negativa y se conserva tal cual. */
const STATUS_DTO: LowAmountStatusDto = {
  accountId: 12,
  accountName: 'Nequi',
  currency: 'COP',
  year: 2026,
  month: 12,
  product: 'lowAmountDeposit',
  applies: true,
  windows: [{ from: '2026-12-01', to: '2026-12-31' }],
  informationFrom: '2026-12-10',
  informationStatus: 'incomplete',
  parametersAvailable: true,
  missingParameters: [],
  isEstimated: true,
  estimateReasons: ['incompleteInformation', 'somethingNew'],
  parameters: [
    {
      code: 'LOW_AMOUNT_BALANCE_LIMIT',
      value: 210.5,
      unit: 'UVT',
      effectiveFrom: '2022-12-29',
      effectiveTo: null,
      sourceReference: 'Decreto 2555 de 2010',
      sourceUrl: null,
    },
  ],
  balance: {
    referenceDate: '2026-12-21',
    currentBalance: 12000000,
    exemptBalance: 0,
    eligibleBalance: 12000000,
    peakEligibleBalance: 12500000,
    peakDate: '2026-12-15',
    maximumBalance: 11024727,
    usage: { limit: 11024727, used: 12000000, remaining: -975273, excess: 975273, usedPercent: 108.85, level: 'exceeded' },
    exceededDuringMonth: true,
  },
  debits: {
    recorded: 100000,
    baseline: 0,
    baselineReferenceDate: null,
    exempt: 0,
    total: 100000,
    maximumMonthlyDebits: null,
    usage: { limit: 1, used: 1, remaining: 0, excess: 0, usedPercent: 100, level: 'unknownLevel' },
    breakdown: null,
  },
  movements: [
    {
      transactionId: 9,
      date: '2026-12-12',
      direction: 'debit',
      kind: 'transfer',
      description: null,
      amount: 100000,
      countsForDebits: true,
      exclusionReason: null,
      exemption: null,
    },
    {
      transactionId: 10,
      date: '2026-12-13',
      direction: 'sideways',
      kind: 'expense',
      amount: 1,
      countsForDebits: false,
    },
  ],
  baseline: null,
  alerts: [{ code: 'LOW_AMOUNT_BALANCE_EXCEEDED', limit: 'balance', level: 'exceeded', message: 'Saldo superado' }],
};

describe('FinancialProductHttpRepository', () => {
  let repository: FinancialProductHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), FinancialProductHttpRepository],
    });
    repository = TestBed.inject(FinancialProductHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists institutions and turns an unknown kind into "other"', () => {
    let result: unknown;
    repository.institutions().subscribe((value) => (result = value));

    http.expectOne(`${API}/financial-institutions`).flush(
      ok([
        { id: 1, name: 'Bancolombia', kind: 'bank', isGlobal: true, isActive: true },
        { id: 30, name: 'Mi coope', kind: 'mutual', isGlobal: false, isActive: true },
      ]),
    );

    expect(result).toEqual([
      { id: 1, name: 'Bancolombia', kind: 'bank', isGlobal: true, isActive: true },
      { id: 30, name: 'Mi coope', kind: 'other', isGlobal: false, isActive: true },
    ]);
  });

  it('creates an institution and translates a duplicate name into its account error', () => {
    let created: unknown;
    repository.createInstitution({ name: 'Coope', kind: 'cooperative' }).subscribe((value) => (created = value));
    const create = http.expectOne(`${API}/financial-institutions`);
    expect(create.request.method).toBe('POST');
    expect(create.request.body).toEqual({ name: 'Coope', kind: 'cooperative' });
    create.flush(ok({ id: 40, name: 'Coope', kind: 'cooperative', isGlobal: false, isActive: true }), { status: 201, statusText: 'Created' });
    expect(created).toMatchObject({ id: 40, isGlobal: false });

    let error: unknown;
    repository.createInstitution({ name: 'Nequi', kind: 'bank' }).subscribe({ error: (value) => (error = value) });
    http.expectOne(`${API}/financial-institutions`).flush(failure('FINANCIAL_INSTITUTION_ALREADY_EXISTS'), {
      status: 409,
      statusText: 'Conflict',
    });

    expect(error).toBeInstanceOf(AccountError);
    expect((error as AccountError).code).toBe(AccountErrorCode.InstitutionAlreadyExists);
    expect((error as AccountError).message).toBe('An institution with that name already exists: select it from the list.');
  });

  it('keeps only the products the app knows and asks the parameters of a day', () => {
    let products: unknown;
    repository.products().subscribe((value) => (products = value));
    http.expectOne(`${API}/financial-products`).flush(
      ok([
        { code: 'lowAmountDeposit', forCreditCards: false, hasLowAmountLimits: true },
        { code: 'crypto', forCreditCards: false, hasLowAmountLimits: false },
      ]),
    );
    expect(products).toEqual([{ code: 'lowAmountDeposit', forCreditCards: false, hasLowAmountLimits: true }]);

    let parameters: unknown;
    repository.parameters('2026-12-21').subscribe((value) => (parameters = value));
    const request = http.expectOne((req) => req.url === `${API}/financial-parameters`);
    expect(request.request.params.get('date')).toBe('2026-12-21');
    request.flush(
      ok([
        {
          id: 3,
          countryCode: 'CO',
          code: 'UVT',
          value: 52374,
          unit: 'COP',
          effectiveFrom: '2026-01-01',
          effectiveTo: '2026-12-31',
          sourceReference: 'DIAN',
        },
      ]),
    );
    expect(parameters).toEqual([
      {
        id: 3,
        countryCode: 'CO',
        code: 'UVT',
        value: 52374,
        unit: 'COP',
        effectiveFrom: '2026-01-01',
        effectiveTo: '2026-12-31',
        sourceReference: 'DIAN',
        sourceUrl: null,
      },
    ]);
  });

  it('reads the product history and posts a product change with its effective date', () => {
    let history: unknown;
    repository.changeProduct(12, { product: 'lowAmountDeposit', effectiveFrom: '2026-12-01' }).subscribe((value) => (history = value));
    const request = http.expectOne(`${API}/accounts/12/product-changes`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ product: 'lowAmountDeposit', effectiveFrom: '2026-12-01' });
    request.flush(
      ok({
        accountId: 12,
        currentProduct: 'lowAmountDeposit',
        periods: [
          { id: 1, product: 'savingsAccount', effectiveFrom: '2026-10-01', effectiveTo: '2026-11-30', isCurrent: false },
          { id: 2, product: 'lowAmountDeposit', effectiveFrom: '2026-12-01', effectiveTo: null, isCurrent: true },
        ],
      }),
    );

    expect(history).toEqual({
      accountId: 12,
      currentProduct: 'lowAmountDeposit',
      periods: [
        { id: 1, product: 'savingsAccount', effectiveFrom: '2026-10-01', effectiveTo: '2026-11-30', isCurrent: false },
        { id: 2, product: 'lowAmountDeposit', effectiveFrom: '2026-12-01', effectiveTo: null, isCurrent: true },
      ],
    });

    repository.accountProducts(12).subscribe();
    http.expectOne(`${API}/accounts/12/products`).flush(ok({ accountId: 12, currentProduct: null, periods: [] }));
  });

  it('maps the month status without clamping a negative remaining capacity and drops what it cannot read', () => {
    let result: LowAmountStatus | undefined;
    repository.lowAmount(12, { year: 2026, month: 12 }).subscribe((value) => (result = value));
    const request = http.expectOne((req) => req.url === `${API}/accounts/12/low-amount`);
    expect(request.request.params.get('year')).toBe('2026');
    expect(request.request.params.get('month')).toBe('12');
    request.flush(ok(STATUS_DTO));

    expect(result!.balance!.usage).toEqual({
      limit: 11024727,
      used: 12000000,
      remaining: -975273,
      excess: 975273,
      usedPercent: 108.85,
      level: 'exceeded',
    });
    expect(result!.balance!.exceededDuringMonth).toBe(true);
    // Un nivel desconocido no se inventa: el uso queda como no disponible.
    expect(result!.debits!.usage).toBeNull();
    expect(result!.debits!.breakdown).toEqual({ expenses: 0, transfers: 0, cardPayments: 0, charges: 0, taxes: 0 });
    expect(result!.estimateReasons).toEqual(['incompleteInformation']);
    expect(result!.informationStatus).toBe('incomplete');
    expect(result!.movements).toEqual([
      {
        transactionId: 9,
        date: '2026-12-12',
        direction: 'debit',
        kind: 'transfer',
        description: null,
        amount: 100000,
        countsForDebits: true,
        exclusionReason: null,
        exemption: null,
      },
    ]);
    expect(result!.alerts).toEqual([{ code: 'LOW_AMOUNT_BALANCE_EXCEEDED', limit: 'balance', level: 'exceeded', message: 'Saldo superado' }]);
    expect(result!.gmf).toBeNull();
  });

  it('maps the GMF block keeping unknown values as null', () => {
    let result: LowAmountStatus | undefined;
    repository.lowAmount(12).subscribe((value) => (result = value));
    http.expectOne(`${API}/accounts/12/low-amount`).flush(
      ok({
        ...STATUS_DTO,
        debits: { ...STATUS_DTO.debits!, breakdown: { expenses: 1, transfers: 2, cardPayments: 3, charges: 4, taxes: 400 } },
        gmf: { treatment: 'lowAmountSpecialExemption', gmfCharged: 400, estimatedGmf: 0, specialExemptionLimit: 3404310, isComplete: false },
      }),
    );

    expect(result!.debits!.breakdown.taxes).toBe(400);
    expect(result!.gmf).toEqual({
      treatment: 'lowAmountSpecialExemption',
      operationalDebits: null,
      taxEligibleDebits: null,
      gmfCharged: 400,
      estimatedGmf: 0,
      specialExemptionLimit: 3404310,
      specialExemptionRemaining: null,
      operationalRemaining: null,
      isComplete: false,
    });
  });

  it('asks the current month without query parameters', () => {
    repository.lowAmount(12).subscribe();
    const request = http.expectOne(`${API}/accounts/12/low-amount`);
    expect(request.request.params.keys()).toEqual([]);
    request.flush(ok(STATUS_DTO));
  });

  it('puts and deletes the prior total, omitting an empty note', () => {
    repository.setBaseline(12, { amount: 350000, referenceDate: '2026-12-09', note: null }).subscribe();
    const put = http.expectOne(`${API}/accounts/12/low-amount/baseline`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ amount: 350000, referenceDate: '2026-12-09' });
    put.flush(ok(STATUS_DTO));

    repository.deleteBaseline(12, { year: 2026, month: 12 }).subscribe();
    const remove = http.expectOne((req) => req.url === `${API}/accounts/12/low-amount/baseline` && req.method === 'DELETE');
    expect(remove.request.params.get('year')).toBe('2026');
    expect(remove.request.params.get('month')).toBe('12');
    remove.flush(ok(STATUS_DTO));
  });

  it('marks and clears the exemption of a movement', () => {
    repository.setExemption(12, 9, 'governmentSubsidy').subscribe();
    const mark = http.expectOne(`${API}/accounts/12/low-amount/movements/9/exemption`);
    expect(mark.request.method).toBe('PUT');
    expect(mark.request.body).toEqual({ kind: 'governmentSubsidy' });
    mark.flush(ok(STATUS_DTO));

    let error: unknown;
    repository.setExemption(12, 9, null).subscribe({ error: (value) => (error = value) });
    const clear = http.expectOne(`${API}/accounts/12/low-amount/movements/9/exemption`);
    expect(clear.request.body).toEqual({ kind: null });
    clear.flush(failure('LOW_AMOUNT_NOT_APPLICABLE'), { status: 409, statusText: 'Conflict' });
    expect((error as AccountError).code).toBe(AccountErrorCode.LowAmountNotApplicable);
  });
});
