import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { Account } from '../../../domain/account';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import { CardStatement } from '../../../domain/card-statement';
import { FinancedPurchase } from '../../../domain/card-financing';
import { FakeAccountRepository, fakeAccountsRoutes } from '../../account-repository.fake';
import { FakeCardFinancingRepository, emptyFinancing, samplePrepayment } from '../../card-financing-repository.fake';
import { FakeAccountKindRepository } from '../../account-repository.fake';

const CARD: Account = {
  id: 9,
  name: 'Visa Oro',
  kind: 'credit_card',
  accountKindId: 2,
  initialBalance: -500000,
  currentBalance: -800000,
  currency: 'COP',
  currencyId: 1,
  isActive: true,
  hasTransactions: true,
  openingDate: '2026-09-01T00:00:00Z',
  creditLimit: 2000000,
  statementDay: 15,
  paymentDay: 5,
  availableCredit: 1200000,
  nextStatementDate: '2027-01-15',
  nextPaymentDueDate: '2099-01-05',
  isCushion: false,
  financialInstitutionId: null,
  financialInstitution: null,
  financialProduct: null,
  lowAmount: null,
  warnings: [],
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: null,
};

const SAVINGS: Account = {
  ...CARD,
  id: 4,
  name: 'Ahorros',
  kind: 'standard',
  accountKindId: 1,
  initialBalance: 1000000,
  currentBalance: 1000000,
  creditLimit: null,
  statementDay: null,
  paymentDay: null,
  availableCredit: null,
  nextStatementDate: null,
  nextPaymentDueDate: null,
};

/** Deuda que la tarjeta ya tenía, con tasa desconocida. */
const DEBT: FinancedPurchase = {
  transactionId: 41,
  description: 'Nevera',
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
  nextInstallment: { number: 1, statementDate: '2027-01-15', dueDate: '2027-02-05', principal: 100000, interest: 0, amount: 100000 },
  financing: {
    rateKind: 'unknown',
    rateSource: null,
    rateType: null,
    amortizationMethod: 'fixedPayment',
    promotion: null,
    promotionInstallments: null,
    promotionAnnualRate: null,
    projectionIncomplete: true,
    scheduleStatus: 'confirmed',
  },
  projectionIncomplete: true,
  prepayments: 0,
  canPrepay: true,
};

describe('CardFinancingPageComponent (phase 07)', () => {
  let accounts: FakeAccountRepository;
  let financing: FakeCardFinancingRepository;

  beforeEach(async () => {
    localStorage.clear();
    accounts = new FakeAccountRepository();
    accounts.accounts.push(CARD, SAVINGS);
    accounts.statementResult = { accountId: 9, payments: [], previous: null } as unknown as CardStatement;
    financing = new FakeCardFinancingRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([...fakeAccountsRoutes(accounts, new FakeAccountKindRepository(), financing), { path: '**', children: [] }]),
      ],
    }).compileComponents();
  });

  async function open() {
    const harness = await RouterTestingHarness.create('/accounts/9/financing');

    return { harness, element: harness.routeNativeElement as HTMLElement };
  }

  function byTestId(element: HTMLElement, testId: string): HTMLElement | null {
    return element.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function click(element: HTMLElement, testId: string): void {
    byTestId(element, testId)!.click();
  }

  function type(element: HTMLElement, testId: string, value: string): void {
    const field = element.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
  }

  async function settle(harness: RouterTestingHarness): Promise<void> {
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  it('shows that there is no reference rate and never projects an unknown rate as 0%', async () => {
    financing.financingResult = {
      ...emptyFinancing(),
      totals: { ...emptyFinancing().totals, pendingPrincipal: 300000, remainingInstallments: 3, incompleteProjections: 1 },
      purchases: [DEBT],
    };
    const { element } = await open();

    expect(byTestId(element, 'financing-reference-rate')?.textContent).toContain('No rate recorded');
    expect(byTestId(element, 'financing-incomplete')?.textContent).toContain('Incomplete projection');
    expect(byTestId(element, 'financing-projected-incomplete')).toBeTruthy();
    expect(byTestId(element, 'purchase-incomplete')).toBeTruthy();
    expect(byTestId(element, 'purchase-terms')?.textContent).toContain('Unknown');
    expect(byTestId(element, 'purchase-terms')?.textContent).not.toContain('0%');
    expect(byTestId(element, 'purchase-not-projected')?.textContent).toContain('Not projected');
  });

  it('does not flag the projection when every rate is known', async () => {
    const { element } = await open();

    expect(byTestId(element, 'financing-incomplete')).toBeNull();
    expect(byTestId(element, 'financing-projected-incomplete')).toBeNull();
    expect(byTestId(element, 'purchases-empty')).toBeTruthy();
    expect(byTestId(element, 'rate-empty')).toBeTruthy();
  });

  it('adds a rate and validates it before sending', async () => {
    const { harness, element } = await open();

    click(element, 'open-rate-form');
    await settle(harness);
    type(element, 'rate-annual', '250');
    click(element, 'rate-save');
    await settle(harness);
    expect(byTestId(element, 'rate-form-error')).toBeTruthy();
    expect(financing.callsOf('addRate')).toHaveLength(0);

    type(element, 'rate-annual', '28.5');
    click(element, 'rate-save');
    await settle(harness);

    expect(financing.callsOf('addRate')).toEqual([
      { action: 'addRate', accountId: 9, args: { annualRate: 28.5, effectiveFrom: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), effectiveTo: null } },
    ]);
    expect(byTestId(element, 'rate-form')).toBeNull();
    expect(financing.callsOf('financing').length).toBeGreaterThan(1);
  });

  it('shows the overlap message next to the rate form', async () => {
    const { harness, element } = await open();

    click(element, 'open-rate-form');
    await settle(harness);
    type(element, 'rate-annual', '28');
    financing.failWith = new AccountError('Those dates overlap another rate.', AccountErrorCode.CardInterestRateOverlap);
    click(element, 'rate-save');
    await settle(harness);

    expect(byTestId(element, 'rate-add-error')?.textContent).toContain('Those dates overlap another rate.');
    expect(byTestId(element, 'rate-form')).toBeTruthy();
  });

  it('does not keep announcing an earlier success next to a new error', async () => {
    const { harness, element } = await open();
    const status = () => element.querySelector('[role="status"][aria-live="polite"]')?.textContent?.trim();

    click(element, 'open-rate-form');
    await settle(harness);
    type(element, 'rate-annual', '28.5');
    click(element, 'rate-save');
    await settle(harness);
    expect(status()).not.toBe('');

    click(element, 'open-rate-form');
    await settle(harness);
    expect(status()).toBe('');
    type(element, 'rate-annual', '28');
    financing.failWith = new AccountError('Those dates overlap another rate.', AccountErrorCode.CardInterestRateOverlap);
    click(element, 'rate-save');
    await settle(harness);

    expect(byTestId(element, 'rate-add-error')).toBeTruthy();
    expect(status()).toBe('');
  });

  it('lists the rate history marking the current one and deletes a rate', async () => {
    const rate = { id: 3, annualRate: 28.5, monthlyRate: 2.11, effectiveFrom: '2026-01-01', effectiveTo: null, createdAt: '', isCurrent: true };
    financing.ratesResult = { accountId: 9, currentRate: rate, defaultAmortizationMethod: 'fixedPayment', rates: [rate] };
    financing.financingResult = { ...emptyFinancing(), currentReferenceRate: rate };
    const { harness, element } = await open();

    expect(byTestId(element, 'financing-reference-rate')?.textContent).toContain('28.5');
    const row = byTestId(element, 'rate-3')!;
    expect(row.querySelector('[data-testid="rate-current"]')).toBeTruthy();

    (row.querySelector('[data-testid="rate-delete"]') as HTMLElement).click();
    await settle(harness);

    expect(financing.callsOf('deleteRate')).toEqual([{ action: 'deleteRate', accountId: 9, args: 3 }]);
  });

  it('changes the default amortization method', async () => {
    const { harness, element } = await open();

    expect(byTestId(element, 'method-fixedPayment')?.getAttribute('aria-checked')).toBe('true');
    click(element, 'method-constantPrincipal');
    await settle(harness);

    expect(financing.callsOf('setDefaultMethod')).toEqual([{ action: 'setDefaultMethod', accountId: 9, args: 'constantPrincipal' }]);
    expect(byTestId(element, 'method-constantPrincipal')?.getAttribute('aria-checked')).toBe('true');
  });

  it('shows the opening balance reconciliation with its residual', async () => {
    financing.financingResult = {
      ...emptyFinancing(),
      openingBalance: { openingDebt: 500000, detailedPrincipal: 300000, detailedBilledInterest: 0, residual: 200000, isReconciled: false },
    };
    const { element } = await open();

    expect(byTestId(element, 'opening-debt')?.textContent).toContain('500,000');
    expect(byTestId(element, 'opening-residual')?.textContent).toContain('200,000');
  });

  it('simulates an existing debt before saving it and only saves the simulated data', async () => {
    financing.debtResult = {
      transactionId: null,
      pendingPrincipal: 300000,
      projectedInterest: 0,
      projectionIncomplete: true,
      financing: null,
      schedule: [
        { number: 1, year: 2099, month: 1, statementDate: '2099-01-15', principal: 100000, interest: 0, amount: 100000, annualRate: null, rateUnknown: true },
      ],
      openingBalance: { openingDebt: 500000, detailedPrincipal: 300000, detailedBilledInterest: 0, residual: 200000, isReconciled: false },
    };
    const { harness, element } = await open();

    click(element, 'open-debt-form');
    await settle(harness);
    expect(byTestId(element, 'debt-save')).toBeNull();

    type(element, 'debt-principal', '300000');
    type(element, 'debt-pending-installments', '3');
    click(element, 'debt-rate-unknown');
    await settle(harness);
    click(element, 'debt-simulate');
    await settle(harness);

    expect(financing.callsOf('previewDebt')).toHaveLength(1);
    expect(financing.callsOf('previewDebt')[0].args).toMatchObject({
      pendingPrincipal: 300000,
      pendingInstallments: 3,
      rateKind: 'unknown',
      annualInterestRate: null,
      amortizationMethod: null,
      includedInOpeningBalance: true,
    });
    expect(byTestId(element, 'debt-preview-incomplete')).toBeTruthy();
    expect(byTestId(element, 'debt-preview-residual')?.textContent).toContain('200,000');
    expect(byTestId(element, 'debt-preview-schedule')).toBeTruthy();

    // Fase 10.1: la respuesta se perdió, pero la deuda sí quedó guardada. El reintento usa la misma clave y termina bien.
    financing.failWith = new AccountError('Sin respuesta');
    click(element, 'debt-save');
    await settle(harness);
    expect(byTestId(element, 'debt-preview')).toBeTruthy();
    financing.failWith = new AccountError('Ya registrada', AccountErrorCode.OperationAlreadyRecorded);
    click(element, 'debt-save');
    await settle(harness);

    expect(financing.callsOf('createDebt')).toHaveLength(2);
    expect(financing.keys[1]).toBe(financing.keys[0]);
    expect(byTestId(element, 'debt-preview')).toBeNull();
  });

  it('asks before deleting an existing debt', async () => {
    financing.financingResult = { ...emptyFinancing(), purchases: [DEBT] };
    const { harness, element } = await open();

    click(element, 'debt-delete');
    await settle(harness);
    expect(financing.callsOf('deleteDebt')).toHaveLength(0);

    click(element, 'debt-delete-yes');
    await settle(harness);

    expect(financing.callsOf('deleteDebt')).toEqual([{ action: 'deleteDebt', accountId: 9, args: 41 }]);
  });

  it('shows why a debt cannot be deleted', async () => {
    financing.financingResult = { ...emptyFinancing(), purchases: [DEBT] };
    const { harness, element } = await open();

    click(element, 'debt-delete');
    await settle(harness);
    financing.failWith = new AccountError('It has prepayments.', AccountErrorCode.TransactionHasPrepayments);
    click(element, 'debt-delete-yes');
    await settle(harness);

    expect(byTestId(element, 'debt-delete-error')?.textContent).toContain('It has prepayments.');
  });

  it('previews a prepayment from an account, compares before and after and applies it only after confirming', async () => {
    financing.financingResult = { ...emptyFinancing(), purchases: [DEBT] };
    financing.prepaymentResult = samplePrepayment();
    const { harness, element } = await open();

    click(element, 'purchase-prepay');
    await settle(harness);
    type(element, 'prepay-amount', '100000');
    click(element, 'prepay-source-account');
    await settle(harness);
    (element.querySelector('[data-testid="prepay-account"] [data-testid="select-trigger"]') as HTMLElement).click();
    await settle(harness);
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((item) => item.textContent?.includes('Ahorros'));
    expect(option).toBeTruthy();
    option!.click();
    await settle(harness);

    click(element, 'prepay-simulate');
    await settle(harness);

    expect(financing.callsOf('previewPrepayment')[0].args).toEqual({
      transactionId: 41,
      draft: { kind: 'principal', amount: 100000, strategy: 'reduceTerm', source: { kind: 'account', fromAccountId: 4 } },
    });
    expect(byTestId(element, 'prepay-comparison')).toBeTruthy();
    expect(byTestId(element, 'prepay-row-saved')?.textContent).toContain('6,000');
    expect(byTestId(element, 'prepay-apply')).toBeNull();
    expect(financing.callsOf('applyPrepayment')).toHaveLength(0);

    click(element, 'prepay-review-confirm');
    await settle(harness);
    expect(byTestId(element, 'prepay-confirm')).toBeTruthy();
    expect(byTestId(element, 'prepay-irreversible')?.textContent).toContain("can't be undone");
    // Fase 10.1: el reintento de un abono ya aplicado usa la misma clave y no lo repite.
    financing.failWith = new AccountError('Sin respuesta');
    click(element, 'prepay-apply');
    await settle(harness);
    click(element, 'prepay-review-confirm');
    await settle(harness);
    financing.failWith = new AccountError('Ya registrada', AccountErrorCode.OperationAlreadyRecorded);
    click(element, 'prepay-apply');
    await settle(harness);

    expect(financing.callsOf('applyPrepayment')).toHaveLength(2);
    expect(financing.keys[1]).toBe(financing.keys[0]);
    expect(byTestId(element, 'prepay-preview')).toBeNull();
  });

  it('confirms the bank schedule of a purchase waiting for it', async () => {
    const pending = { ...DEBT, financing: { ...DEBT.financing!, scheduleStatus: 'pendingBankConfirmation' as const }, prepayments: 1 };
    financing.financingResult = { ...emptyFinancing(), purchases: [pending] };
    financing.historyResult = { transactionId: 41, scheduleStatus: 'pendingBankConfirmation', prepayments: [], revisions: [] };
    const { harness, element } = await open();

    expect(byTestId(element, 'purchase-pending-schedule')).toBeTruthy();
    click(element, 'purchase-history');
    await settle(harness);
    type(element, 'bank-installments', '2');
    click(element, 'bank-schedule-confirm');
    await settle(harness);

    expect(financing.callsOf('confirmSchedule')).toEqual([{ action: 'confirmSchedule', accountId: 9, args: { transactionId: 41, installments: 2 } }]);
  });

  it('is not available for an account that is not a card', async () => {
    const harness = await RouterTestingHarness.create('/accounts/4/financing');

    expect(byTestId(harness.routeNativeElement as HTMLElement, 'financing-not-found')).toBeTruthy();
  });

  it('ignores financing responses from the previous card after the route changes', async () => {
    accounts.accounts.push({ ...CARD, id: 10, name: 'Mastercard' });
    const financingRequests = new Map<number, Subject<ReturnType<typeof emptyFinancing>>>();
    const rateRequests = new Map<number, Subject<FakeCardFinancingRepository['ratesResult']>>();
    financing.financing = (accountId) => {
      const request = new Subject<ReturnType<typeof emptyFinancing>>();
      financingRequests.set(accountId, request);
      return request;
    };
    financing.rates = (accountId) => {
      const request = new Subject<FakeCardFinancingRepository['ratesResult']>();
      rateRequests.set(accountId, request);
      return request;
    };

    const { harness } = await open();
    await harness.navigateByUrl('/accounts/10/financing');
    await settle(harness);

    financingRequests.get(10)!.next({ ...emptyFinancing(10), purchases: [{ ...DEBT, transactionId: 42, description: 'Current card' }] });
    financingRequests.get(10)!.complete();
    rateRequests.get(10)!.next({ accountId: 10, currentRate: null, defaultAmortizationMethod: 'fixedPayment', rates: [] });
    rateRequests.get(10)!.complete();
    await settle(harness);

    financingRequests.get(9)!.next({ ...emptyFinancing(9), purchases: [DEBT] });
    financingRequests.get(9)!.complete();
    rateRequests.get(9)!.next({ accountId: 9, currentRate: null, defaultAmortizationMethod: 'fixedPayment', rates: [] });
    rateRequests.get(9)!.complete();
    await settle(harness);

    const element = harness.routeNativeElement as HTMLElement;
    expect(byTestId(element, 'purchase-42')).toBeTruthy();
    expect(byTestId(element, 'purchase-41')).toBeNull();
  });
});
