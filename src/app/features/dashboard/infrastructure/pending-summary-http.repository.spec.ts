import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { DashboardError } from '../domain/dashboard-error';
import { PendingSummary } from '../domain/pending-summary';
import { PendingSummaryHttpRepository } from './pending-summary-http.repository';
import { PendingSummaryItemDto } from './pending-summary.dto';

const URL = `${environment.apiUrl}/api/v1/pending-items/summary`;

function item(overrides: Partial<PendingSummaryItemDto> = {}): PendingSummaryItemDto {
  return {
    kind: 'recurringOverdue',
    key: 'occurrence:101',
    priority: 'high',
    date: '2026-12-20T00:00:00',
    title: 'Salario',
    amount: 4_500_000,
    currency: 'COP',
    accountId: 1,
    accountName: 'Nu',
    targetType: 'occurrence',
    targetId: 101,
    daysUntil: -2,
    optional: false,
    ...overrides,
  };
}

describe('PendingSummaryHttpRepository', () => {
  let repository: PendingSummaryHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), PendingSummaryHttpRepository],
    });
    repository = TestBed.inject(PendingSummaryHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('reads the totals and the top items as the API orders them', () => {
    let result: PendingSummary | undefined;
    repository.summary().subscribe((value) => (result = value));

    http.expectOne(URL).flush({
      data: {
        total: 4,
        high: 1,
        counts: [],
        top: [
          item(),
          item({ kind: 'future', key: 'x' }),
          item({ kind: 'draft', key: 'draft:5', targetType: 'draft', priority: 'medium' }),
        ],
      },
      isSuccess: true,
      message: 'ok',
      errors: [],
    });

    expect(result?.total).toBe(4);
    expect(result?.high).toBe(1);
    expect(result?.top.map((value) => value.key)).toEqual(['occurrence:101', 'draft:5']);
    expect(result?.top[0].date).toBe('2026-12-20');
  });

  it('turns a failure into a dashboard error', () => {
    let error: unknown;
    repository.summary().subscribe({ error: (value) => (error = value) });

    http
      .expectOne(URL)
      .flush(
        { data: null, isSuccess: false, message: 'Nope', errors: [] },
        { status: 500, statusText: 'Server Error' },
      );

    expect(error).toBeInstanceOf(DashboardError);
  });
});
