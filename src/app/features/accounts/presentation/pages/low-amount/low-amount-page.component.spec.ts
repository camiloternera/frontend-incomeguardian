import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { Account } from '../../../domain/account';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import { FakeAccountKindRepository, FakeAccountRepository, fakeAccountsRoutes } from '../../account-repository.fake';
import { FakeCardFinancingRepository, FakeFinancingCategoryRepository } from '../../card-financing-repository.fake';
import { FakeFinancialProductRepository, sampleLowAmountStatus } from '../../financial-product-repository.fake';

const NEQUI: Account = {
  id: 12,
  name: 'Nequi',
  kind: 'standard',
  accountKindId: 1,
  initialBalance: 0,
  currentBalance: 5000000,
  currency: 'COP',
  currencyId: 1,
  isActive: true,
  hasTransactions: true,
  openingDate: '2026-10-01T05:00:00Z',
  creditLimit: null,
  statementDay: null,
  paymentDay: null,
  availableCredit: null,
  nextStatementDate: null,
  nextPaymentDueDate: null,
  isCushion: false,
  financialInstitutionId: 2,
  financialInstitution: 'Nequi',
  financialProduct: 'lowAmountDeposit',
  lowAmount: null,
  warnings: [],
  createdAt: '2026-10-01T05:00:00Z',
  updatedAt: null,
};

describe('LowAmountPageComponent', () => {
  let accounts: FakeAccountRepository;
  let products: FakeFinancialProductRepository;

  beforeEach(async () => {
    localStorage.clear();
    accounts = new FakeAccountRepository();
    accounts.accounts.push(NEQUI);
    products = new FakeFinancialProductRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([
          ...fakeAccountsRoutes(
            accounts,
            new FakeAccountKindRepository(),
            new FakeCardFinancingRepository(),
            new FakeFinancingCategoryRepository(),
            products,
          ),
          { path: '**', children: [] },
        ]),
      ],
    }).compileComponents();
  });

  async function open(url = '/accounts/12/low-amount') {
    const harness = await RouterTestingHarness.create(url);
    await settle(harness);

    return { harness, element: harness.routeNativeElement as HTMLElement };
  }

  async function settle(harness: RouterTestingHarness): Promise<void> {
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  function query(element: ParentNode, testId: string): HTMLElement | null {
    return element.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function type(element: HTMLElement, testId: string, value: string): void {
    const field = query(element, testId) as HTMLInputElement;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
  }

  it('shows both limits with the backend percentages, levels and amounts, plus the informative disclaimer', async () => {
    const { element } = await open();

    expect(text(query(element, 'balance-percent'))).toBe('45.35%');
    expect(text(query(element, 'balance-level'))).toBe('Normal');
    expect(text(query(element, 'balance-current'))).toMatch(/5,000,000/);
    expect(text(query(element, 'balance-maximum'))).toMatch(/11,024,727/);
    expect(text(query(element, 'balance-remaining'))).toMatch(/6,024,727/);
    expect(text(query(element, 'balance-peak'))).toMatch(/6,000,000/);
    expect(text(query(element, 'debits-percent'))).toBe('90.71%');
    expect(text(query(element, 'debits-level'))).toBe('Very close to the limit');
    expect(text(query(element, 'debits-recorded'))).toMatch(/9,000,000/);
    expect(text(query(element, 'debits-baseline'))).toMatch(/1,000,000/);
    expect(text(query(element, 'debits-total'))).toMatch(/10,000,000/);
    expect(text(query(element, 'breakdown-transfers'))).toMatch(/4,500,000/);
    expect(text(query(element, 'alert-LOW_AMOUNT_DEBITS_NEAR'))).toBe("This month's debits are above 90% of the product monthly limit.");
    expect(text(query(element, 'low-amount-disclaimer'))).toContain('Decree 2555 of 2010, art. 2.1.15.1.2');
    expect(text(query(element, 'low-amount-disclaimer'))).toContain('never blocks a transaction');
    expect(query(element, 'parameter-source-LOW_AMOUNT_BALANCE_LIMIT')!.getAttribute('href')).toBe('https://example.gov.co/decreto-2555');
  });

  it('shows a negative remaining capacity as it is when the limit is exceeded', async () => {
    const status = sampleLowAmountStatus();
    products.statusResult = {
      ...status,
      balance: {
        ...status.balance!,
        exceededDuringMonth: true,
        usage: { limit: 11024727, used: 12000000, remaining: -975273, excess: 975273, usedPercent: 108.85, level: 'exceeded' },
      },
    };
    const { element } = await open();

    expect(text(query(element, 'balance-percent'))).toBe('108.85%');
    expect(text(query(element, 'balance-level'))).toBe('Limit exceeded');
    expect(text(query(element, 'balance-remaining'))).toMatch(/-.*975,273/);
    expect(query(element, 'balance-exceeded-during-month')).toBeTruthy();
  });

  it('explains incomplete information, the estimate and offers the prior-total form', async () => {
    products.statusResult = sampleLowAmountStatus({
      informationStatus: 'incomplete',
      informationFrom: '2026-12-10',
      isEstimated: true,
      estimateReasons: ['incompleteInformation'],
      baseline: null,
    });
    const { harness, element } = await open();

    expect(text(query(element, 'information-status'))).toContain('Incomplete information');
    expect(query(element, 'information-incomplete-help')).toBeTruthy();
    expect(text(query(element, 'low-amount-estimated'))).toContain('Estimated');
    expect(query(element, 'estimate-reason-incompleteInformation')).toBeTruthy();

    query(element, 'open-baseline-form')!.click();
    await settle(harness);
    type(element, 'baseline-amount', '350000');
    type(element, 'baseline-note', ' según extracto ');
    query(element, 'baseline-form')!.dispatchEvent(new Event('submit'));
    await settle(harness);

    const call = products.callsOf('setBaseline')[0].args as { accountId: number; draft: { amount: number; referenceDate: string; note: string } };
    expect(call.accountId).toBe(12);
    expect(call.draft.amount).toBe(350000);
    expect(call.draft.referenceDate).toMatch(/^2026-12-\d{2}$/);
    expect(call.draft.note).toBe('según extracto');
  });

  it('validates the prior total locally', async () => {
    products.statusResult = sampleLowAmountStatus({ baseline: null });
    const { harness, element } = await open();

    query(element, 'open-baseline-form')!.click();
    await settle(harness);
    query(element, 'baseline-form')!.dispatchEvent(new Event('submit'));
    await settle(harness);

    expect(text(query(element, 'baseline-form-error'))).toBe('Enter an amount of 0 or more, with up to 2 decimals.');
    expect(products.callsOf('setBaseline')).toHaveLength(0);
  });

  it('deletes the prior total of the month', async () => {
    const { harness, element } = await open();

    query(element, 'delete-baseline')!.click();
    await settle(harness);

    expect(products.callsOf('deleteBaseline')[0].args).toEqual({ accountId: 12, month: { year: 2026, month: 12 } });
    expect(query(element, 'baseline-summary')).toBeNull();
  });

  it('lists the movements with whether they count and lets mark an exemption', async () => {
    const { harness, element } = await open();

    expect(text(query(element, 'movement-counts-501'))).toBe('Yes, it counts');
    expect(text(query(element, 'movement-502'))).toContain('In (credit)');
    const select = query(element, 'exemption-501') as HTMLSelectElement;
    select.value = 'lowAmountCredit';
    select.dispatchEvent(new Event('change'));
    await settle(harness);

    expect(products.callsOf('setExemption')[0].args).toEqual({ accountId: 12, transactionId: 501, kind: 'lowAmountCredit' });

    const marked = query(element, 'exemption-502') as HTMLSelectElement;
    marked.value = '';
    marked.dispatchEvent(new Event('change'));
    await settle(harness);
    expect(products.callsOf('setExemption')[1].args).toEqual({ accountId: 12, transactionId: 502, kind: null });
  });

  it('navigates to previous months and never beyond the current one', async () => {
    const { harness, element } = await open('/accounts/12/low-amount?month=2026-11');

    expect(products.callsOf('lowAmount')[0].args).toEqual({ accountId: 12, month: { year: 2026, month: 11 } });
    query(element, 'low-amount-previous')!.click();
    await settle(harness);

    expect(TestBed.inject(Router).url).toBe('/accounts/12/low-amount?month=2026-10');
    expect(products.callsOf('lowAmount').at(-1)!.args).toEqual({ accountId: 12, month: { year: 2026, month: 10 } });
  });

  it('says when the account was not a low-amount deposit in the month', async () => {
    products.statusResult = sampleLowAmountStatus({ applies: false, balance: null, debits: null, movements: [], alerts: [] });
    const { element } = await open();

    expect(query(element, 'low-amount-not-applicable')).toBeTruthy();
    expect(query(element, 'balance-control')).toBeNull();
    expect(query(element, 'products-section')).toBeTruthy();
  });

  it('shows the product history and changes the product from a date', async () => {
    const { harness, element } = await open();

    expect(text(query(element, 'product-period-1'))).toContain('Savings account');
    expect(text(query(element, 'product-period-2'))).toContain('Current');

    query(element, 'open-product-form')!.click();
    await settle(harness);
    const select = query(element, 'product-change-product') as HTMLSelectElement;
    expect([...select.options].map((option) => option.textContent?.trim())).not.toContain('Low-amount deposit');
    select.value = [...select.options].find((option) => option.textContent?.trim() === 'Savings account')!.value;
    select.dispatchEvent(new Event('change'));
    query(element, 'product-form')!.dispatchEvent(new Event('submit'));
    await settle(harness);

    const call = products.callsOf('changeProduct')[0].args as { accountId: number; draft: { product: string; effectiveFrom: string } };
    expect(call.accountId).toBe(12);
    expect(call.draft.product).toBe('savingsAccount');
    expect(call.draft.effectiveFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('shows a backend error of the product change beside its form', async () => {
    const { harness, element } = await open();

    query(element, 'open-product-form')!.click();
    await settle(harness);
    const select = query(element, 'product-change-product') as HTMLSelectElement;
    select.value = [...select.options].find((option) => option.textContent?.trim() === 'Other product')!.value;
    select.dispatchEvent(new Event('change'));
    products.failWith = new AccountError('Fecha inválida', AccountErrorCode.ProductChangeDateInvalid);
    query(element, 'product-form')!.dispatchEvent(new Event('submit'));
    await settle(harness);

    expect(text(query(element, 'product-error'))).toBe('Fecha inválida');
  });

  it('treats a credit card as not found', async () => {
    accounts.accounts.push({ ...NEQUI, id: 9, kind: 'credit_card', accountKindId: 2, financialProduct: 'creditCard' });
    const { element } = await open('/accounts/9/low-amount');

    expect(query(element, 'low-amount-not-found')).toBeTruthy();
  });

  it('shows the 65 UVT tax exemption apart from the operational limit, with unknown values as incomplete', async () => {
    products.statusResult = sampleLowAmountStatus({
      gmf: {
        treatment: 'lowAmountSpecialExemption',
        operationalDebits: 10000000,
        taxEligibleDebits: null,
        gmfCharged: 0,
        estimatedGmf: 0,
        specialExemptionLimit: 3404310,
        specialExemptionRemaining: null,
        operationalRemaining: 1024727,
        isComplete: false,
      },
    });
    const { element } = await open();

    expect(text(query(element, 'low-amount-gmf-treatment'))).toBe('Special low-amount exemption');
    expect(text(query(element, 'low-amount-gmf-limit'))).toMatch(/3,404,310/);
    expect(text(query(element, 'low-amount-gmf-eligible'))).toBe('Incomplete information');
    expect(text(query(element, 'low-amount-gmf-remaining'))).toBe('Incomplete information');
    expect(text(query(element, 'low-amount-gmf-operational'))).toMatch(/1,024,727/);
    expect(query(element, 'low-amount-gmf-incomplete')).toBeTruthy();
    expect(query(element, 'breakdown-taxes')).toBeTruthy();
  });

  it('hides the GMF block when the backend does not send it', async () => {
    const { element } = await open();

    expect(query(element, 'low-amount-gmf')).toBeNull();
  });
});
