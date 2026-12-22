import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { PendingInbox } from '../domain/pending-item';
import { PendingError, PendingErrorCode } from '../domain/pending-error';
import {
  PendingAccountOptionsHttpRepository,
  PendingHttpRepository,
} from './pending-http.repository';
import { PendingItemDto } from './pending.dto';

const URL = `${environment.apiUrl}/api/v1/pending-items`;

function ok<T>(data: T) {
  return { data, isSuccess: true, message: 'ok', errors: [] };
}

function itemDto(overrides: Partial<PendingItemDto> = {}): PendingItemDto {
  return {
    kind: 'gmf',
    key: 'gmf:12',
    priority: 'medium',
    date: '2026-12-03T00:00:00',
    title: 'Pago arriendo',
    amount: 6_000,
    currencyId: 1,
    currency: 'COP',
    accountId: 2,
    accountName: 'Bancolombia',
    secondaryAccountId: null,
    secondaryAccountName: null,
    targetType: 'gmf',
    targetId: 12,
    daysUntil: -19,
    optional: false,
    type: 'expense',
    ...overrides,
  };
}

describe('PendingHttpRepository', () => {
  let repository: PendingHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        PendingHttpRepository,
        PendingAccountOptionsHttpRepository,
      ],
    });
    repository = TestBed.inject(PendingHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends the sort, the joined types and the account', () => {
    repository.inbox({ types: ['draft', 'gmf'], accountId: 2, sort: 'date' }).subscribe();

    const request = http.expectOne((req) => req.url === URL);
    expect(request.request.params.get('sort')).toBe('date');
    expect(request.request.params.get('types')).toBe('draft,gmf');
    expect(request.request.params.get('accountId')).toBe('2');
    request.flush(ok({ items: [], counts: [], uncategorizedTotal: 0 }));
  });

  it('omits empty filters', () => {
    repository.inbox({ types: [], accountId: null, sort: 'priority' }).subscribe();

    const request = http.expectOne((req) => req.url === URL);
    expect(request.request.params.keys()).toEqual(['sort']);
    request.flush(ok({ items: [], counts: [], uncategorizedTotal: 0 }));
  });

  it('maps the items and drops kinds or targets the app does not know', () => {
    let result: PendingInbox | undefined;
    repository
      .inbox({ types: [], accountId: null, sort: 'priority' })
      .subscribe((value) => (result = value));

    http
      .expectOne((req) => req.url === URL)
      .flush(
        ok({
          items: [
            itemDto(),
            itemDto({ kind: 'future', key: 'x' }),
            itemDto({ targetType: 'unknown', key: 'y' }),
          ],
          counts: [
            { kind: 'gmf', count: 1 },
            { kind: 'future', count: 4 },
          ],
          uncategorizedTotal: 3,
        }),
      );

    expect(result?.items).toEqual([
      {
        kind: 'gmf',
        key: 'gmf:12',
        priority: 'medium',
        date: '2026-12-03',
        title: 'Pago arriendo',
        amount: 6_000,
        currency: 'COP',
        accountId: 2,
        accountName: 'Bancolombia',
        secondaryAccountName: null,
        targetType: 'gmf',
        targetId: 12,
        daysUntil: -19,
        optional: false,
      },
    ]);
    expect(result?.counts).toEqual([{ kind: 'gmf', count: 1 }]);
    expect(result?.uncategorizedTotal).toBe(3);
  });

  it('translates the known error codes', () => {
    let error: unknown;
    repository
      .inbox({ types: [], accountId: null, sort: 'priority' })
      .subscribe({ error: (value) => (error = value) });

    http
      .expectOne((req) => req.url === URL)
      .flush(
        {
          data: null,
          isSuccess: false,
          message: '',
          errors: [{ code: PendingErrorCode.SortInvalid, message: 'x' }],
        },
        { status: 400, statusText: 'Bad Request' },
      );

    expect(error).toBeInstanceOf(PendingError);
    expect((error as PendingError).code).toBe(PendingErrorCode.SortInvalid);
    expect((error as PendingError).message).toBe('Sort must be by priority or by date.');
  });

  it('reads the account options', () => {
    let result: unknown;
    TestBed.inject(PendingAccountOptionsHttpRepository)
      .list()
      .subscribe((value) => (result = value));

    http
      .expectOne(`${environment.apiUrl}/api/v1/accounts`)
      .flush(ok([{ id: 2, name: 'Nu', isActive: true, kind: 'savings' }]));

    expect(result).toEqual([{ id: 2, name: 'Nu', isActive: true }]);
  });
});
