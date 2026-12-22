import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { AccountError, AccountErrorCode } from '../domain/account-error';
import { AccountTaxTreatments, GmfCharge, GmfMonth } from '../domain/gmf';
import { GMF_IDEMPOTENCY_HEADER, GmfHttpRepository } from './gmf-http.repository';
import { AccountTaxTreatmentsDto, GmfMonthDto } from './gmf.dto';

const API = `${environment.apiUrl}/api/v1`;

function ok(data: unknown) {
  return { data, isSuccess: true, message: 'ok', errors: [] };
}

function failure(code: string) {
  return { data: null, isSuccess: false, message: '', errors: [{ code, message: 'Backend message' }] };
}

const MONTH_DTO: GmfMonthDto = {
  year: 2026,
  month: 12,
  parameters: {
    rate: 0.004,
    uvt: 52374,
    generalLimitUvt: 350,
    generalLimit: 18330900,
    specialLimitUvt: 65,
    specialLimit: 3404310,
    available: true,
    missing: null,
    sources: [
      {
        id: 1,
        countryCode: 'CO',
        code: 'GMF_RATE',
        value: 0.004,
        unit: 'RATE',
        effectiveFrom: '2000-01-01',
        effectiveTo: null,
        sourceReference: 'Estatuto Tributario art. 872',
        sourceUrl: null,
      },
    ],
  },
  totals: {
    estimatedGmf: 2676.4,
    pendingEstimatedGmf: 2676.4,
    pendingCount: 1,
    unknownCount: 1,
    confirmedGmf: 0,
    refundsReceived: 0,
    refundsExpected: 0,
    netTaxCost: 0,
    confirmedDifference: 0,
  },
  holders: [{ id: 1, name: 'Yo', kind: 'naturalPerson', isSelf: true }],
  buckets: [
    {
      kind: 'general',
      holderId: 1,
      limitUvt: 350,
      limit: 18330900,
      baselineAmount: 18000000,
      baselineReferenceDate: '2026-12-10',
      recordedEligible: 1000000,
      accumulated: 19000000,
      exemptionUsed: 18330900,
      remaining: 0,
      taxableAmount: 669100,
      estimatedGmf: 2676.4,
      isComplete: true,
    },
    // Una bolsa con un tipo que la app aún no conoce se descarta.
    {
      kind: 'somethingNew',
      holderId: 1,
      baselineAmount: 0,
      recordedEligible: 0,
      accumulated: 0,
      exemptionUsed: 0,
      taxableAmount: 0,
      estimatedGmf: 0,
      isComplete: false,
    },
  ],
  accounts: [
    {
      accountId: 3,
      name: 'Ahorros',
      currency: 'COP',
      treatment: 'brandNew',
      estimatedGmf: 2676.4,
      confirmedGmf: 0,
      refundsReceived: 0,
      pendingCount: 1,
      unknownCount: 0,
    },
  ],
  movements: [
    {
      transactionId: 40,
      date: '2026-12-15T17:00:00Z',
      accountId: 3,
      operationAmount: 1000000,
      status: 'estimated',
      operation: 'taxable',
      coveredByExemption: 330900,
      taxableAmount: 669100,
      estimatedGmf: 2676.4,
      reasons: null,
      confirmation: { status: 'pending' },
    },
    // Desconocido: el backend puede mandar ceros, pero nunca se muestran como cero.
    {
      transactionId: 41,
      date: '2026-12-16T17:00:00Z',
      accountId: 4,
      operationAmount: 500000,
      status: 'unknown',
      operation: 'treatmentUnknown',
      taxableAmount: 0,
      estimatedGmf: 0,
      upperBound: 2000,
      reasons: ['treatmentUnknown'],
      confirmation: null,
      declaredExemption: 'notAKind',
    },
  ],
  charges: [{ id: 7, accountId: 3, date: '2026-12-20T17:00:00Z', status: 'weird', amount: null }],
  refunds: [{ id: 9, accountId: 3, status: 'later', amount: 1000, date: '2026-12-21T17:00:00Z' }],
  isComplete: false,
  alerts: [{ code: 'GMF_TREATMENT_UNKNOWN', message: null }],
};

describe('GmfHttpRepository', () => {
  let repository: GmfHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), GmfHttpRepository],
    });
    repository = TestBed.inject(GmfHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('reads the month status and never turns an unknown estimate into zero', () => {
    let result: GmfMonth | undefined;
    repository.month({ year: 2026, month: 12 }).subscribe((value) => (result = value));

    const request = http.expectOne((req) => req.url === `${API}/gmf/status`);
    expect(request.request.params.get('year')).toBe('2026');
    expect(request.request.params.get('month')).toBe('12');
    request.flush(ok(MONTH_DTO));

    expect(result!.buckets).toHaveLength(1);
    expect(result!.buckets[0]).toMatchObject({ kind: 'general', remaining: 0, holderName: null, incompleteReasons: [] });
    expect(result!.accounts[0].treatment).toBe('unknown');
    expect(result!.parameters.sources[0].code).toBe('GMF_RATE');
    expect(result!.parameters.missing).toEqual([]);

    const [known, unknown] = result!.movements;
    expect(known).toMatchObject({ estimatedGmf: 2676.4, taxableAmount: 669100, coveredByExemption: 330900 });
    expect(known.confirmation.status).toBe('pending');
    expect(unknown).toMatchObject({ status: 'unknown', estimatedGmf: null, taxableAmount: null, upperBound: 2000, declaredExemption: null });
    expect(unknown.confirmation).toMatchObject({ status: 'pending', amount: null });

    expect(result!.charges[0]).toMatchObject({ status: 'pending', amount: null, sourceTransactionId: null, refunds: [] });
    expect(result!.refunds[0].status).toBe('expected');
    expect(result!.alerts).toEqual([{ code: 'GMF_TREATMENT_UNKNOWN', message: '' }]);
  });

  it('reads one account month on its own route', () => {
    repository.month({ year: 2026, month: 11 }, 3).subscribe();
    const request = http.expectOne((req) => req.url === `${API}/accounts/3/gmf`);
    expect(request.request.params.get('month')).toBe('11');
    request.flush(ok(MONTH_DTO));
  });

  it('reads the pending list', () => {
    let count = -1;
    repository.pending().subscribe((value) => (count = value.items.length));
    http.expectOne(`${API}/gmf/pending`).flush(ok({ items: MONTH_DTO.movements, pendingEstimatedGmf: 2676.4, unknownCount: 1 }));
    expect(count).toBe(2);
  });

  it('maps the treatments with unknown codes as unknown and omits an empty date and note', () => {
    const dto: AccountTaxTreatmentsDto = {
      accountId: 3,
      accountName: 'Ahorros',
      current: {
        id: 1,
        treatment: 'generalExemption',
        holderId: 1,
        holderName: 'Yo',
        soleHolder: true,
        markingStatus: 'strange',
        operatingMode: 'singleMarkedAccount',
        thresholdMode: 'excessOnly',
        bankInconsistency: false,
        effectiveFrom: '2026-01-01',
      },
      history: null,
      eligibility: { generalExemption: true, lowAmountSpecialExemption: false, notApplicable: false },
      warnings: ['GMF_MARKED_ACCOUNT_INCONSISTENCY'],
    };
    let result: AccountTaxTreatments | undefined;
    repository
      .setTreatment(3, {
        treatment: 'generalExemption',
        holderId: 1,
        soleHolder: true,
        markingStatus: 'marked',
        operatingMode: 'singleMarkedAccount',
        thresholdMode: 'excessOnly',
        bankInconsistency: false,
        effectiveFrom: null,
        note: null,
      })
      .subscribe((value) => (result = value));

    const request = http.expectOne(`${API}/accounts/3/tax-treatments`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      treatment: 'generalExemption',
      holderId: 1,
      soleHolder: true,
      markingStatus: 'marked',
      operatingMode: 'singleMarkedAccount',
      thresholdMode: 'excessOnly',
      bankInconsistency: false,
    });
    request.flush(ok(dto));

    expect(result!.current!.markingStatus).toBe('unknown');
    expect(result!.history).toEqual([]);
    expect(result!.warnings).toEqual(['GMF_MARKED_ACCOUNT_INCONSISTENCY']);
  });

  it('creates, updates and deletes holders', () => {
    const draft = { name: 'Mamá', kind: 'naturalPerson' as const, isSelf: false, allExemptAccountsRegistered: null };
    repository.createHolder(draft).subscribe();
    const created = http.expectOne(`${API}/tax-holders`);
    expect(created.request.method).toBe('POST');
    expect(created.request.body).toEqual(draft);
    created.flush(ok({ id: 2, ...draft }));

    repository.updateHolder(2, draft).subscribe();
    expect(http.expectOne(`${API}/tax-holders/2`).request.method).toBe('PUT');

    let done = false;
    repository.deleteHolder(2).subscribe(() => (done = true));
    const deleted = http.expectOne((req) => req.method === 'DELETE' && req.url === `${API}/tax-holders/2`);
    deleted.flush(ok(true));
    expect(done).toBe(true);
  });

  it('sends the confirmed amount only when confirmed', () => {
    repository.confirm(40, { status: 'confirmed', amount: 2676, note: null }).subscribe();
    const confirmed = http.expectOne(`${API}/transactions/40/gmf`);
    expect(confirmed.request.method).toBe('PUT');
    expect(confirmed.request.body).toEqual({ status: 'confirmed', amount: 2676 });
    confirmed.flush(ok({ status: 'confirmed', amount: 2676, difference: -0.4 }));

    repository.confirm(40, { status: 'notCharged', amount: 2676, note: 'Banco no cobró' }).subscribe();
    const notCharged = http.expectOne(`${API}/transactions/40/gmf`);
    expect(notCharged.request.body).toEqual({ status: 'notCharged', note: 'Banco no cobró' });
    notCharged.flush(ok({ status: 'notCharged' }));
  });

  it('sets and clears the per-operation exemption', () => {
    repository.setOperationExemption(40, { kind: 'severance', legalReference: 'ET art. 879 num. 4' }).subscribe();
    const set = http.expectOne(`${API}/transactions/40/gmf/exemption`);
    expect(set.request.body).toEqual({ kind: 'severance', legalReference: 'ET art. 879 num. 4' });
    set.flush(ok(true));

    repository.setOperationExemption(40, { kind: null, legalReference: 'ignored' }).subscribe();
    const cleared = http.expectOne(`${API}/transactions/40/gmf/exemption`);
    expect(cleared.request.body).toEqual({ kind: null });
    cleared.flush(ok(true));
  });

  it('sends the idempotency key with a standalone charge', () => {
    let result: GmfCharge | undefined;
    repository
      .createStandaloneCharge({ accountId: 3, amount: 4000, date: '2026-12-20T17:00:00.000Z', note: null }, 'key-1')
      .subscribe((value) => (result = value));

    const request = http.expectOne(`${API}/gmf/charges`);
    expect(request.request.headers.get(GMF_IDEMPOTENCY_HEADER)).toBe('key-1');
    expect(request.request.body).toEqual({ accountId: 3, amount: 4000, date: '2026-12-20T17:00:00.000Z' });
    request.flush(ok({ id: 8, accountId: 3, date: '2026-12-20T17:00:00Z', status: 'confirmed', amount: 4000 }));
    expect(result!.amount).toBe(4000);

    repository.deleteStandaloneCharge(8).subscribe();
    http.expectOne((req) => req.method === 'DELETE' && req.url === `${API}/gmf/charges/8`).flush(ok(true));
  });

  it('creates a refund with POST and edits it with PUT', () => {
    const draft = { gmfChargeId: 7, accountId: 3, amount: 1000, date: '2026-12-21T17:00:00.000Z', status: 'received' as const, note: null };
    repository.saveRefund(null, draft).subscribe();
    const created = http.expectOne(`${API}/gmf/refunds`);
    expect(created.request.method).toBe('POST');
    expect(created.request.body).toEqual({ gmfChargeId: 7, accountId: 3, amount: 1000, date: '2026-12-21T17:00:00.000Z', status: 'received' });
    created.flush(ok({ id: 9, ...draft }));

    repository.saveRefund(9, draft).subscribe();
    const updated = http.expectOne(`${API}/gmf/refunds/9`);
    expect(updated.request.method).toBe('PUT');
    updated.flush(ok({ id: 9, ...draft }));

    repository.deleteRefund(9).subscribe();
    http.expectOne((req) => req.method === 'DELETE' && req.url === `${API}/gmf/refunds/9`).flush(ok(true));
  });

  it('saves the baseline and deletes it by its key, with the institution only when known', () => {
    repository
      .setBaseline({ holderId: 1, kind: 'general', institutionId: null, amount: 18000000, referenceDate: '2026-12-10', note: null })
      .subscribe();
    const saved = http.expectOne(`${API}/gmf/baselines`);
    expect(saved.request.method).toBe('PUT');
    expect(saved.request.body).toEqual({ holderId: 1, kind: 'general', institutionId: null, amount: 18000000, referenceDate: '2026-12-10' });
    saved.flush(ok(MONTH_DTO));

    repository.deleteBaseline({ holderId: 1, kind: 'lowAmountSpecial', institutionId: 5, year: 2026, month: 12 }).subscribe();
    const special = http.expectOne((req) => req.method === 'DELETE' && req.url === `${API}/gmf/baselines`);
    expect(special.request.params.get('institutionId')).toBe('5');
    expect(special.request.params.get('kind')).toBe('lowAmountSpecial');
    special.flush(ok(true));

    repository.deleteBaseline({ holderId: 1, kind: 'general', institutionId: null, year: 2026, month: 12 }).subscribe();
    const general = http.expectOne((req) => req.method === 'DELETE' && req.url === `${API}/gmf/baselines`);
    expect(general.request.params.has('institutionId')).toBe(false);
    general.flush(ok(true));
  });

  it('translates a known error code', () => {
    let error: unknown;
    repository.deleteHolder(2).subscribe({ error: (value: unknown) => (error = value) });
    http.expectOne(`${API}/tax-holders/2`).flush(failure('GMF_HOLDER_IN_USE'), { status: 409, statusText: 'Conflict' });

    expect(error).toBeInstanceOf(AccountError);
    expect((error as AccountError).code).toBe(AccountErrorCode.GmfHolderInUse);
    expect((error as AccountError).message).toBe('The holder is assigned to accounts: change it before deleting.');
  });
});
