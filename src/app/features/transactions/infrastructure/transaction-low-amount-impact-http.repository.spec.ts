import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { LowAmountImpactItem } from '../domain/low-amount-impact';
import { TransactionLowAmountImpactHttpRepository } from './transaction-low-amount-impact-http.repository';

const URL = `${environment.apiUrl}/api/v1/transactions/low-amount-impact`;

function ok(data: unknown) {
  return { data, isSuccess: true, message: 'ok', errors: [] };
}

describe('TransactionLowAmountImpactHttpRepository', () => {
  let repository: TransactionLowAmountImpactHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), TransactionLowAmountImpactHttpRepository],
    });
    repository = TestBed.inject(TransactionLowAmountImpactHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('posts the transaction as it would be saved and maps the items without recalculating', () => {
    let result: LowAmountImpactItem[] | undefined;
    repository
      .impact({ type: 'transfer', fromAccountId: 12, toAccountId: 2, amount: 600000, date: '2026-12-21T17:00:00.000Z', excludeTransactionId: 7 })
      .subscribe((value) => (result = value));

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      type: 'transfer',
      fromAccountId: 12,
      toAccountId: 2,
      amount: 600000,
      date: '2026-12-21T17:00:00.000Z',
      excludeTransactionId: 7,
    });
    request.flush(
      ok({
        items: [
          {
            accountId: 12,
            accountName: 'Nequi',
            effect: 'debit',
            year: 2026,
            month: 12,
            parametersAvailable: true,
            debitsBefore: 10800000,
            debitsAdded: 600000,
            debitsAfter: 11400000,
            debitsUsage: { limit: 11024727, used: 11400000, remaining: -375273, excess: 375273, usedPercent: 103.4, level: 'exceeded' },
            balanceBefore: 5000000,
            balanceChange: -600000,
            balanceAfter: 4400000,
            balanceUsage: { limit: 11024727, used: 4400000, remaining: 6624727, excess: 0, usedPercent: 39.91, level: 'mystery' },
            isEstimated: false,
            warnings: [{ code: 'LOW_AMOUNT_DEBITS_WOULD_EXCEED', limit: 'debits', level: 'exceeded', message: 'Superaría' }],
          },
          { accountId: 13, accountName: 'X', effect: 'sideways', year: 2026, month: 12, parametersAvailable: true, debitsBefore: 0, debitsAdded: 0, debitsAfter: 0, balanceBefore: 0, balanceChange: 0, balanceAfter: 0, isEstimated: false },
        ],
      }),
    );

    expect(result).toHaveLength(1);
    expect(result![0].debitsUsage).toEqual({ limit: 11024727, used: 11400000, remaining: -375273, excess: 375273, usedPercent: 103.4, level: 'exceeded' });
    // Un nivel desconocido no se inventa.
    expect(result![0].balanceUsage).toBeNull();
    expect(result![0].warnings).toEqual([{ code: 'LOW_AMOUNT_DEBITS_WOULD_EXCEED', level: 'exceeded', message: 'Superaría' }]);
  });

  it('omits the date and the excluded transaction when there are none, and returns nothing for an empty answer', () => {
    let result: LowAmountImpactItem[] | undefined;
    repository
      .impact({ type: 'income', fromAccountId: null, toAccountId: 12, amount: 1000, date: null, excludeTransactionId: null })
      .subscribe((value) => (result = value));

    const request = http.expectOne(URL);
    expect(request.request.body).toEqual({ type: 'income', fromAccountId: null, toAccountId: 12, amount: 1000 });
    request.flush(ok({ items: [] }));
    expect(result).toEqual([]);
  });
});
