import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { AccountError } from '../domain/account-error';
import { CardFinancingHttpRepository, FinancingCategoryHttpRepository } from './card-financing-http.repository';

const URL = `${environment.apiUrl}/api/v1/accounts`;

function ok(data: unknown) {
  return { data, isSuccess: true, message: 'ok', errors: [] };
}

function failure(code: string) {
  return { data: null, isSuccess: false, message: '', errors: [{ code, message: 'Backend message' }] };
}

const RATE = {
  id: 3,
  annualRate: 28.5,
  monthlyRate: 2.11,
  effectiveFrom: '2026-01-01',
  effectiveTo: null,
  createdAt: '2026-01-02T00:00:00Z',
  isCurrent: true,
};

const OPENING = { openingDebt: 500000, detailedPrincipal: 300000, detailedBilledInterest: 0, residual: 200000, isReconciled: false };

const INSTALLMENT = {
  number: 1,
  year: 2027,
  month: 1,
  statementDate: '2027-01-15',
  principal: 100000,
  interest: 0,
  amount: 100000,
  annualRate: null,
  rateUnknown: true,
};

describe('CardFinancingHttpRepository (phase 07)', () => {
  let repository: CardFinancingHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), CardFinancingHttpRepository, FinancingCategoryHttpRepository],
    });
    repository = TestBed.inject(CardFinancingHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('maps the card financing, keeps an unknown rate apart and drops purchase kinds it does not know', () => {
    let result: unknown;
    repository.financing(9).subscribe((value) => (result = value));

    http.expectOne(`${URL}/9/financing`).flush(
      ok({
        accountId: 9,
        currency: 'COP',
        currentReferenceRate: RATE,
        defaultAmortizationMethod: 'constantPrincipal',
        openingBalance: OPENING,
        totals: {
          pendingPrincipal: 300000,
          projectedInterest: 0,
          confirmedInterest: 0,
          pendingConfirmationInterest: 0,
          remainingInstallments: 3,
          incompleteProjections: 1,
        },
        purchases: [
          {
            transactionId: 41,
            description: 'Deuda anterior',
            categoryId: null,
            date: '2026-12-01T17:00:00Z',
            kind: 'preexistingDebt',
            amount: 300000,
            installmentCount: 3,
            remainingInstallments: 3,
            pendingPrincipal: 300000,
            projectedInterest: 0,
            confirmedInterest: 0,
            pendingConfirmationInterest: 0,
            nextInstallment: {
              number: 1,
              statementDate: '2027-01-15',
              dueDate: '2027-01-30',
              principal: 100000,
              interest: 0,
              amount: 100000,
            },
            financing: {
              rateKind: 'unknown',
              rateSource: null,
              rateType: null,
              amortizationMethod: 'fixedPayment',
              promotion: null,
              promotionInstallments: null,
              promotionAnnualRate: null,
              projectionIncomplete: true,
              scheduleStatus: 'pendingBankConfirmation',
            },
            projectionIncomplete: true,
            prepayments: 0,
            canPrepay: true,
          },
          { transactionId: 42, kind: 'somethingNew', amount: 1 },
        ],
      }),
    );

    expect(result).toMatchObject({
      currentReferenceRate: { id: 3, annualRate: 28.5, effectiveFrom: '2026-01-01', effectiveTo: null },
      defaultAmortizationMethod: 'constantPrincipal',
      openingBalance: OPENING,
      totals: { incompleteProjections: 1 },
      purchases: [
        {
          transactionId: 41,
          kind: 'preexistingDebt',
          nextInstallment: { statementDate: '2027-01-15', dueDate: '2027-01-30' },
          financing: { rateKind: 'unknown', amortizationMethod: 'fixedPayment', scheduleStatus: 'pendingBankConfirmation' },
          projectionIncomplete: true,
          canPrepay: true,
        },
      ],
    });
    expect((result as { purchases: unknown[] }).purchases).toHaveLength(1);
  });

  it('adds a rate sending the dates as days and omitting an open end', () => {
    repository.addRate(9, { annualRate: 30.25, effectiveFrom: '2026-02-01', effectiveTo: null }).subscribe();

    const request = http.expectOne(`${URL}/9/interest-rates`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ annualRate: 30.25, effectiveFrom: '2026-02-01' });
    request.flush(ok({ accountId: 9, currentRate: null, defaultAmortizationMethod: 'fixedPayment', rates: [RATE] }));
  });

  it('turns an overlapping rate into its translated account error', () => {
    let error: unknown;
    repository.addRate(9, { annualRate: 30, effectiveFrom: '2026-02-01', effectiveTo: '2026-03-01' }).subscribe({ error: (value) => (error = value) });

    const request = http.expectOne(`${URL}/9/interest-rates`);
    expect(request.request.body).toEqual({ annualRate: 30, effectiveFrom: '2026-02-01', effectiveTo: '2026-03-01' });
    request.flush(failure('CARD_INTEREST_RATE_OVERLAP'), { status: 409, statusText: 'Conflict' });

    expect(error).toBeInstanceOf(AccountError);
    expect((error as AccountError).code).toBe('CARD_INTEREST_RATE_OVERLAP');
    expect((error as AccountError).message).toContain('overlap');
  });

  it('deletes a rate and changes the default method on their own routes', () => {
    repository.deleteRate(9, 3).subscribe();
    const del = http.expectOne(`${URL}/9/interest-rates/3`);
    expect(del.request.method).toBe('DELETE');
    del.flush(ok({ accountId: 9, currentRate: null, defaultAmortizationMethod: 'fixedPayment', rates: [] }));

    repository.setDefaultMethod(9, 'constantPrincipal').subscribe();
    const put = http.expectOne(`${URL}/9/financing/settings`);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ defaultAmortizationMethod: 'constantPrincipal' });
    put.flush(ok({ accountId: 9, currentRate: null, defaultAmortizationMethod: 'constantPrincipal', rates: [] }));
  });

  it('sends only what the debt form filled in: no rate when unknown and no billed interest outside the opening balance', () => {
    repository
      .previewPreexistingDebt(9, {
        description: null,
        categoryId: null,
        originalPurchaseDate: null,
        originalAmount: null,
        pendingPrincipal: 300000,
        originalInstallments: null,
        paidInstallments: null,
        pendingInstallments: 3,
        nextDueDate: '2027-01-30',
        rateKind: 'unknown',
        annualInterestRate: 25,
        amortizationMethod: null,
        includedInOpeningBalance: false,
        pendingBilledInterest: 5000,
      })
      .subscribe();

    const request = http.expectOne(`${URL}/9/preexisting-debts/preview`);
    expect(request.request.body).toEqual({
      pendingPrincipal: 300000,
      pendingInstallments: 3,
      nextDueDate: '2027-01-30',
      rateKind: 'unknown',
      includedInOpeningBalance: false,
    });
    request.flush(
      ok({
        transactionId: null,
        pendingPrincipal: 300000,
        projectedInterest: 0,
        projectionIncomplete: true,
        financing: null,
        schedule: [INSTALLMENT],
        openingBalance: OPENING,
      }),
    );
  });

  it('maps the debt preview schedule with its unknown rate per installment', () => {
    let result: unknown;
    repository
      .createPreexistingDebt(9, {
        description: 'Nevera',
        categoryId: 3,
        originalPurchaseDate: '2026-06-01',
        originalAmount: 600000,
        pendingPrincipal: 300000,
        originalInstallments: 6,
        paidInstallments: 3,
        pendingInstallments: 3,
        nextDueDate: '2027-01-30',
        rateKind: 'known',
        annualInterestRate: 25.5,
        amortizationMethod: 'fixedPayment',
        includedInOpeningBalance: true,
        pendingBilledInterest: 1200,
      }, 'debt-key')
      .subscribe((value) => (result = value));

    const request = http.expectOne(`${URL}/9/preexisting-debts`);
    expect(request.request.headers.get('Idempotency-Key')).toBe('debt-key');
    expect(request.request.body).toEqual({
      description: 'Nevera',
      categoryId: 3,
      originalPurchaseDate: '2026-06-01',
      originalAmount: 600000,
      pendingPrincipal: 300000,
      originalInstallments: 6,
      paidInstallments: 3,
      pendingInstallments: 3,
      nextDueDate: '2027-01-30',
      rateKind: 'known',
      annualInterestRate: 25.5,
      amortizationMethod: 'fixedPayment',
      pendingBilledInterest: 1200,
      includedInOpeningBalance: true,
    });
    request.flush(
      ok({
        transactionId: 77,
        pendingPrincipal: 300000,
        projectedInterest: 0,
        projectionIncomplete: true,
        financing: null,
        schedule: [INSTALLMENT],
        openingBalance: OPENING,
      }),
    );

    expect(result).toMatchObject({
      transactionId: 77,
      projectionIncomplete: true,
      schedule: [{ number: 1, statementDate: '2027-01-15', annualRate: null, rateUnknown: true }],
    });
  });

  it('deletes a preexisting debt', () => {
    let done = false;
    repository.deletePreexistingDebt(9, 77).subscribe(() => (done = true));

    const request = http.expectOne(`${URL}/9/preexisting-debts/77`);
    expect(request.request.method).toBe('DELETE');
    request.flush(ok(true));

    expect(done).toBe(true);
  });

  it('sends exactly one payment source with a prepayment', () => {
    repository
      .previewPrepayment(9, 41, { kind: 'principal', amount: 100000, strategy: 'reduceTerm', source: { kind: 'payment', paymentTransactionId: 70 } })
      .subscribe();
    const preview = http.expectOne(`${URL}/9/purchases/41/prepayments/preview`);
    expect(preview.request.body).toEqual({ kind: 'principal', amount: 100000, strategy: 'reduceTerm', paymentTransactionId: 70 });
    preview.flush(
      ok({
        transactionId: 41,
        kind: 'principal',
        strategy: 'reduceTerm',
        amount: 100000,
        prepaidInstallments: null,
        before: { principal: 300000, installments: 3, projectedInterest: 9000, nextInstallmentAmount: 103000, lastStatementDate: '2027-03-15' },
        after: { principal: 200000, installments: 2, projectedInterest: 4000, nextInstallmentAmount: 102000, lastStatementDate: '2027-02-15' },
        interestSaved: 5000,
        projectionIncomplete: false,
        scheduleStatus: 'confirmed',
        beforeSchedule: [],
        afterSchedule: [],
      }),
    );

    let result: unknown;
    repository
      .applyPrepayment(9, 41, { kind: 'installments', installments: 2, source: { kind: 'account', fromAccountId: 4 } }, 'prepay-key')
      .subscribe((value) => (result = value));
    const apply = http.expectOne(`${URL}/9/purchases/41/prepayments`);
    expect(apply.request.headers.get('Idempotency-Key')).toBe('prepay-key');
    expect(apply.request.body).toEqual({ kind: 'installments', installments: 2, fromAccountId: 4 });
    apply.flush(
      ok({
        transactionId: 41,
        kind: 'installments',
        strategy: null,
        amount: 200000,
        prepaidInstallments: 2,
        before: { principal: 300000, installments: 3, projectedInterest: 0, nextInstallmentAmount: null, lastStatementDate: null },
        after: { principal: 100000, installments: 1, projectedInterest: 0, nextInstallmentAmount: null, lastStatementDate: null },
        interestSaved: 0,
        projectionIncomplete: false,
        scheduleStatus: 'pendingBankConfirmation',
        beforeSchedule: null,
        afterSchedule: null,
        prepaymentId: 7,
        paymentTransactionId: 71,
      }),
    );

    expect(result).toMatchObject({
      kind: 'installments',
      strategy: null,
      prepaidInstallments: 2,
      scheduleStatus: 'pendingBankConfirmation',
      prepaymentId: 7,
      paymentTransactionId: 71,
      beforeSchedule: [],
    });
  });

  it('reads the schedule history counting the installments of each revision', () => {
    let result: unknown;
    repository.scheduleHistory(9, 41).subscribe((value) => (result = value));

    http.expectOne(`${URL}/9/purchases/41/schedule-history`).flush(
      ok({
        transactionId: 41,
        scheduleStatus: 'pendingBankConfirmation',
        prepayments: [],
        revisions: [
          {
            id: 1,
            reason: 'prepayment',
            prepaymentId: 7,
            previousSchedule: JSON.stringify([INSTALLMENT, INSTALLMENT, INSTALLMENT]),
            newSchedule: JSON.stringify([INSTALLMENT]),
            createdAt: '2026-12-19T00:00:00Z',
          },
          { id: 2, reason: 'scheduleConfirmed', prepaymentId: null, previousSchedule: 'oops', newSchedule: '[]', createdAt: '2026-12-19T00:00:00Z' },
        ],
      }),
    );

    expect(result).toMatchObject({
      scheduleStatus: 'pendingBankConfirmation',
      revisions: [
        { id: 1, reason: 'prepayment', previousInstallments: 3, newInstallments: 1 },
        { id: 2, reason: 'scheduleConfirmed', previousInstallments: null, newInstallments: 0 },
      ],
    });
  });

  it('confirms the bank schedule with the installments it reported', () => {
    repository.confirmSchedule(9, 41, 4).subscribe();

    const request = http.expectOne(`${URL}/9/purchases/41/schedule/confirm`);
    expect(request.request.body).toEqual({ installments: 4 });
    request.flush(ok({ transactionId: 41, scheduleStatus: 'confirmed', prepayments: [], revisions: [] }));
  });

  it('lists only active expense categories, by name', () => {
    let result: unknown;
    TestBed.inject(FinancingCategoryHttpRepository)
      .expenseCategories()
      .subscribe((value) => (result = value));

    http
      .expectOne(`${environment.apiUrl}/api/v1/categories?transactionTypeId=2`)
      .flush(ok([{ id: 2, name: 'Viajes' }, { id: 5, name: 'Antigua', isActive: false }, { id: 3, name: 'hogar' }]));

    expect(result).toEqual([
      { id: 3, name: 'hogar' },
      { id: 2, name: 'Viajes' },
    ]);
  });
});
