import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { AccountError, AccountErrorCode } from '../domain/account-error';
import { Reconciliation } from '../domain/reconciliation';
import { ReconciliationHttpRepository } from './reconciliation-http.repository';
import { ReconciliationDto } from './reconciliation.dto';

const URL = `${environment.apiUrl}/api/v1/reconciliations`;

function ok<T>(data: T) {
  return { data, isSuccess: true, message: 'ok', errors: [] };
}

function dto(overrides: Partial<ReconciliationDto> = {}): ReconciliationDto {
  return {
    id: 31,
    accountId: 12,
    accountName: 'Nu',
    currencyId: 1,
    currency: 'COP',
    referenceDate: '2026-12-20',
    isHistorical: true,
    observedBalance: 1_050_000,
    calculatedBalance: 1_000_000,
    difference: 50_000,
    hasDifference: true,
    currentCalculatedBalance: 1_050_000,
    currentDifference: 0,
    status: 'open',
    note: null,
    resolvedCalculatedBalance: null,
    resolutionNote: null,
    createdAt: '2026-12-21T15:00:00Z',
    resolvedAt: null,
    intervalStart: '2026-11-01T00:00:00',
    intervalEnd: '2026-12-20T00:00:00',
    accountBalance: 1_020_000,
    canComplete: true,
    ...overrides,
  };
}

describe('ReconciliationHttpRepository', () => {
  let repository: ReconciliationHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), ReconciliationHttpRepository],
    });
    repository = TestBed.inject(ReconciliationHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists the reconciliations of one account and keeps the figures of the API', () => {
    let result: Reconciliation[] | undefined;
    repository.list(12).subscribe((value) => (result = value));

    const request = http.expectOne((req) => req.url === URL);
    expect(request.request.params.get('accountId')).toBe('12');
    request.flush(ok([dto()]));

    expect(result?.[0]).toEqual(
      expect.objectContaining({
        observedBalance: 1_050_000,
        calculatedBalance: 1_000_000,
        difference: 50_000,
        currentDifference: 0,
        intervalStart: '2026-11-01',
        intervalEnd: '2026-12-20',
        canComplete: true,
      }),
    );
  });

  it('creates one with the day of the observed balance', () => {
    repository
      .create({
        accountId: 12,
        referenceDate: '2026-12-20',
        observedBalance: -1_500.5,
        note: 'Extracto',
      })
      .subscribe();

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      accountId: 12,
      referenceDate: '2026-12-20',
      observedBalance: -1_500.5,
      note: 'Extracto',
    });
    request.flush(ok(dto()));
  });

  it('recalculates by asking for it again, and completes or discards it', () => {
    repository.get(31).subscribe();
    repository.complete(31, 'Cuadró').subscribe();
    repository.discard(31, null).subscribe();

    http.expectOne(`${URL}/31`).flush(ok(dto()));
    const complete = http.expectOne(`${URL}/31/complete`);
    expect(complete.request.method).toBe('POST');
    expect(complete.request.body).toEqual({ note: 'Cuadró' });
    complete.flush(ok(dto({ status: 'completed' })));
    const discard = http.expectOne(`${URL}/31/discard`);
    expect(discard.request.body).toEqual({ note: null });
    discard.flush(ok(dto({ status: 'discarded' })));
  });

  it('translates the pending difference error with its code', () => {
    let error: unknown;
    repository.complete(31, null).subscribe({ error: (value) => (error = value) });

    http
      .expectOne(`${URL}/31/complete`)
      .flush(
        {
          data: null,
          isSuccess: false,
          message: '',
          errors: [{ code: AccountErrorCode.ReconciliationDifferencePending, message: 'x' }],
        },
        { status: 409, statusText: 'Conflict' },
      );

    expect(error).toBeInstanceOf(AccountError);
    expect((error as AccountError).code).toBe(AccountErrorCode.ReconciliationDifferencePending);
    expect((error as AccountError).message).toContain('There is still a difference');
  });
});
