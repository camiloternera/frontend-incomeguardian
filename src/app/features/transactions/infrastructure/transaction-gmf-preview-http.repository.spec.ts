import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { GmfPreview } from '../domain/gmf-preview';
import { TransactionGmfPreviewHttpRepository, toGmfPreviewRequest } from './transaction-gmf-preview-http.repository';

const URL = `${environment.apiUrl}/api/v1/transactions/gmf-preview`;

function ok(data: unknown) {
  return { data, isSuccess: true, message: 'ok', errors: [] };
}

describe('TransactionGmfPreviewHttpRepository', () => {
  let repository: TransactionGmfPreviewHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), TransactionGmfPreviewHttpRepository],
    });
    repository = TestBed.inject(TransactionGmfPreviewHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('posts the transaction and maps the estimate without recalculating', () => {
    let result: GmfPreview | undefined;
    repository
      .preview({ type: 'transfer', fromAccountId: 12, toAccountId: 2, amount: 1000000, date: '2026-03-10T17:00:00.000Z', excludeTransactionId: 7 })
      .subscribe((value) => (result = value));

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      type: 'transfer',
      fromAccountId: 12,
      toAccountId: 2,
      amount: 1000000,
      date: '2026-03-10T17:00:00.000Z',
      excludeTransactionId: 7,
    });
    request.flush(
      ok({
        applies: true,
        status: 'estimated',
        operation: 'taxable',
        operationAmount: 1000000,
        coveredByExemption: 330900,
        taxableAmount: 669100,
        rate: 0.004,
        estimatedGmf: 2676.4,
        totalDebit: 1002676.4,
        balanceBefore: 5000000,
        balanceAfter: 3997323.6,
        reasons: null,
        parameters: { available: true },
      }),
    );

    expect(result).toMatchObject({
      applies: true,
      status: 'estimated',
      estimatedGmf: 2676.4,
      taxableAmount: 669100,
      totalDebit: 1002676.4,
      balanceAfter: 3997323.6,
      reasons: [],
      parametersAvailable: true,
      exemption: null,
    });
  });

  it('reads an unknown estimate as null, never as zero', () => {
    let result: GmfPreview | undefined;
    repository
      .preview({ type: 'expense', fromAccountId: 14, toAccountId: null, amount: 200000, date: null, excludeTransactionId: null })
      .subscribe((value) => (result = value));

    const request = http.expectOne(URL);
    expect(request.request.body.excludeTransactionId).toBeUndefined();
    expect(request.request.body.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    request.flush(
      ok({
        applies: true,
        status: 'somethingNew',
        operation: 'treatmentUnknown',
        operationAmount: 200000,
        coveredByExemption: 0,
        taxableAmount: 0,
        estimatedGmf: 0,
        upperBound: 800,
        totalDebit: 200000,
        balanceAfter: 0,
        reasons: ['treatmentUnknown'],
      }),
    );

    expect(result).toMatchObject({
      status: 'unknown',
      estimatedGmf: null,
      taxableAmount: null,
      totalDebit: null,
      balanceAfter: null,
      upperBound: 800,
      parametersAvailable: false,
    });
  });

  it('fails on an unsuccessful envelope so the preview stays hidden', () => {
    let failed = false;
    repository
      .preview({ type: 'expense', fromAccountId: 14, toAccountId: null, amount: 1, date: null, excludeTransactionId: null })
      .subscribe({ error: () => (failed = true) });

    http.expectOne(URL).flush({ data: null, isSuccess: false, message: '', errors: [] });
    expect(failed).toBe(true);
  });

  it('uses now when the date is empty', () => {
    const body = toGmfPreviewRequest(
      { type: 'expense', fromAccountId: 1, toAccountId: null, amount: 5, date: null, excludeTransactionId: null },
      () => new Date('2026-12-22T15:00:00Z'),
    );

    expect(body).toEqual({ type: 'expense', fromAccountId: 1, toAccountId: null, amount: 5, date: '2026-12-22T15:00:00.000Z' });
  });
});
