import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { Account } from '../../../domain/account';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import { FakeAccountKindRepository, FakeAccountRepository, fakeAccountsRoutes } from '../../account-repository.fake';
import { FakeCardFinancingRepository, FakeFinancingCategoryRepository } from '../../card-financing-repository.fake';
import { FakeFinancialProductRepository } from '../../financial-product-repository.fake';
import { FakeGmfRepository } from '../../gmf-repository.fake';
import { colombiaNoonUtc } from './gmf-page.component';

const NU: Account = {
  id: 12,
  name: 'Nu',
  kind: 'standard',
  accountKindId: 1,
  initialBalance: 0,
  currentBalance: 5000000,
  currency: 'COP',
  currencyId: 1,
  isActive: true,
  hasTransactions: true,
  openingDate: '2026-01-01T05:00:00Z',
  creditLimit: null,
  statementDay: null,
  paymentDay: null,
  availableCredit: null,
  nextStatementDate: null,
  nextPaymentDueDate: null,
  isCushion: false,
  financialInstitutionId: 2,
  financialInstitution: 'Nu',
  financialProduct: 'savingsAccount',
  lowAmount: null,
  warnings: [],
  createdAt: '2026-01-01T05:00:00Z',
  updatedAt: null,
};

describe('GmfPageComponent', () => {
  let gmf: FakeGmfRepository;

  beforeEach(async () => {
    localStorage.clear();
    const accounts = new FakeAccountRepository();
    accounts.accounts.push(NU);
    gmf = new FakeGmfRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([
          ...fakeAccountsRoutes(
            accounts,
            new FakeAccountKindRepository(),
            new FakeCardFinancingRepository(),
            new FakeFinancingCategoryRepository(),
            new FakeFinancialProductRepository(),
            gmf,
          ),
          { path: '**', children: [] },
        ]),
      ],
    }).compileComponents();
  });

  async function open(url = '/accounts/gmf') {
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

  function choose(element: HTMLElement, testId: string, label: string): void {
    const select = query(element, testId) as HTMLSelectElement;
    const option = [...select.options].find((item) => item.textContent?.includes(label))!;
    select.value = option.value;
    select.dispatchEvent(new Event('change'));
  }

  function callsOf(action: string) {
    return gmf.calls.filter((call) => call.action === action);
  }

  it('shows the totals, the bucket, the parameters and the disclaimer without tax advice', async () => {
    const { element } = await open();

    expect(text(query(element, 'gmf-total-estimated'))).toMatch(/6,676/);
    expect(text(query(element, 'gmf-total-confirmed'))).toMatch(/4,200/);
    expect(text(query(element, 'gmf-total-net'))).toMatch(/3,200/);
    expect(text(query(element, 'gmf-total-unknown'))).toContain('1 not estimated');
    expect(text(query(element, 'gmf-bucket-limit-general-1-0'))).toMatch(/18,330,900/);
    expect(text(query(element, 'gmf-bucket-remaining-general-1-0'))).toBe('COP 0');
    expect(text(query(element, 'gmf-parameter-uvt'))).toMatch(/52,374/);
    expect(text(query(element, 'gmf-parameter-rate'))).toContain('4 ‰');
    expect(text(query(element, 'gmf-disclaimer'))).toContain('not tax advice');
    expect(query(element, 'gmf-alert-GMF_TREATMENT_UNKNOWN')).toBeTruthy();
  });

  it('shows an unknown estimate as incomplete information with its upper bound, never as zero', async () => {
    const { element } = await open();

    expect(text(query(element, 'gmf-movement-estimate-502'))).toBe('Incomplete information');
    expect(text(query(element, 'gmf-movement-502'))).toContain('Up to');
    expect(text(query(element, 'gmf-movement-502'))).toContain('The account tax treatment has not been recorded.');
    expect(text(query(element, 'gmf-movement-estimate-501'))).toMatch(/4,000/);
  });

  it('shows unknown parameters as incomplete information', async () => {
    gmf.monthResult = {
      ...gmf.monthResult,
      parameters: { ...gmf.monthResult.parameters, uvt: null, generalLimit: null, available: false, missing: ['UVT'] },
      buckets: [{ ...gmf.monthResult.buckets[0], limit: null, remaining: null, isComplete: false, incompleteReasons: ['parametersMissing'] }],
    };
    const { element } = await open();

    expect(text(query(element, 'gmf-parameter-uvt'))).toBe('Incomplete information');
    expect(text(query(element, 'gmf-parameters-missing'))).toContain('UVT');
    expect(text(query(element, 'gmf-bucket-remaining-general-1-0'))).toBe('Incomplete information');
    expect(text(query(element, 'gmf-bucket-incomplete-general-1-0'))).toContain('Current parameters (rate or UVT) are missing.');
  });

  it('confirms a charge with the amount of the statement, prefilled with the estimate', async () => {
    const { harness, element } = await open();

    query(element, 'gmf-confirm-501')!.click();
    await settle(harness);
    expect((query(element, 'gmf-confirm-amount-501') as HTMLInputElement).value).toMatch(/4,?000/);
    type(element, 'gmf-confirm-amount-501', '4200');
    query(element, 'gmf-confirm-save-501')!.click();
    await settle(harness);

    expect(callsOf('confirm')[0].args).toEqual({ transactionId: 501, draft: { status: 'confirmed', amount: 4200, note: null } });
    expect(query(element, 'gmf-confirm-amount-501')).toBeNull();
  });

  it('rejects an empty confirmed amount locally', async () => {
    const { harness, element } = await open();

    query(element, 'gmf-confirm-501')!.click();
    await settle(harness);
    type(element, 'gmf-confirm-amount-501', '');
    query(element, 'gmf-confirm-save-501')!.click();
    await settle(harness);

    expect(text(query(element, 'gmf-confirm-error-501'))).toBe('Enter a valid amount greater than zero.');
    expect(callsOf('confirm')).toHaveLength(0);
  });

  it('marks a movement as not charged', async () => {
    const { harness, element } = await open();

    query(element, 'gmf-not-charged-501')!.click();
    await settle(harness);

    expect(callsOf('confirm')[0].args).toEqual({ transactionId: 501, draft: { status: 'notCharged', amount: null, note: null } });
  });

  it('declares an operation exemption only with a legal reference', async () => {
    const { harness, element } = await open();

    query(element, 'gmf-exemption-501')!.click();
    await settle(harness);
    query(element, 'gmf-exemption-save-501')!.click();
    await settle(harness);
    expect(text(query(element, 'gmf-exemption-error-501'))).toBe('Enter the legal reference for the exemption.');

    const kind = query(element, 'gmf-exemption-kind-501') as HTMLSelectElement;
    kind.value = kind.options[1].value;
    kind.dispatchEvent(new Event('change'));
    type(element, 'gmf-exemption-reference-501', 'ET art. 879 num. 4');
    query(element, 'gmf-exemption-save-501')!.click();
    await settle(harness);

    expect(callsOf('setOperationExemption')[0].args).toEqual({ transactionId: 501, draft: { kind: 'severance', legalReference: 'ET art. 879 num. 4' } });
  });

  it('edits and removes the prior amount of a bucket', async () => {
    const { harness, element } = await open();

    query(element, 'gmf-baseline-edit-general-1-0')!.click();
    await settle(harness);
    type(element, 'gmf-baseline-amount', '17000000');
    query(element, 'gmf-baseline-save')!.click();
    await settle(harness);

    expect(callsOf('setBaseline')[0].args).toMatchObject({ holderId: 1, kind: 'general', institutionId: null, amount: 17000000, referenceDate: '2026-03-05' });

    query(element, 'gmf-baseline-delete-general-1-0')!.click();
    await settle(harness);
    expect(callsOf('deleteBaseline')[0].args).toMatchObject({ holderId: 1, kind: 'general', institutionId: null });
  });

  it('records a standalone charge and reuses its idempotency key when retried', async () => {
    const { harness, element } = await open();

    query(element, 'gmf-charge-add')!.click();
    await settle(harness);
    choose(element, 'gmf-charge-account', 'Nu');
    type(element, 'gmf-charge-amount', '3000');
    gmf.failWith = new AccountError('Server error', null);
    query(element, 'gmf-charge-save')!.click();
    await settle(harness);
    expect(text(query(element, 'gmf-charge-error'))).toBe('Server error');

    query(element, 'gmf-charge-save')!.click();
    await settle(harness);

    const [first, second] = callsOf('createStandaloneCharge').map((call) => call.args as { draft: { accountId: number; amount: number }; idempotencyKey: string });
    expect(first.draft).toMatchObject({ accountId: 12, amount: 3000 });
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(query(element, 'gmf-charge-amount')).toBeNull();
  });

  it('does not offer to delete a charge that belongs to a movement', async () => {
    const { element } = await open();

    expect(query(element, 'gmf-charge-90')).toBeTruthy();
    expect(query(element, 'gmf-charge-delete-90')).toBeNull();
  });

  it('records a refund linked to a confirmed charge', async () => {
    const { harness, element } = await open();

    query(element, 'gmf-refund-add')!.click();
    await settle(harness);
    const charge = query(element, 'gmf-refund-charge') as HTMLSelectElement;
    charge.value = charge.options[1].value;
    charge.dispatchEvent(new Event('change'));
    choose(element, 'gmf-refund-account', 'Nu');
    type(element, 'gmf-refund-amount', '200');
    query(element, 'gmf-refund-save')!.click();
    await settle(harness);

    const call = callsOf('saveRefund')[0].args as { id: number | null; draft: { gmfChargeId: number; accountId: number; amount: number; status: string; date: string } };
    expect(call.id).toBeNull();
    expect(call.draft).toMatchObject({ gmfChargeId: 90, accountId: 12, amount: 200, status: 'received' });
    expect(call.draft.date).toMatch(/T17:00:00\.000Z$/);
  });

  it('puts the refund in the account of the charge it refunds', async () => {
    const { harness, element } = await open();

    query(element, 'gmf-refund-add')!.click();
    await settle(harness);
    const account = query(element, 'gmf-refund-account') as HTMLSelectElement;
    account.value = account.options[account.options.length - 1].value;
    account.dispatchEvent(new Event('change'));
    const charge = query(element, 'gmf-refund-charge') as HTMLSelectElement;
    charge.value = charge.options[1].value;
    charge.dispatchEvent(new Event('change'));
    type(element, 'gmf-refund-amount', '200');
    query(element, 'gmf-refund-save')!.click();
    await settle(harness);

    expect((callsOf('saveRefund')[0].args as { draft: { accountId: number } }).draft.accountId).toBe(12);
  });

  it('shows the backend error when a refund exceeds the charge', async () => {
    const { harness, element } = await open();

    query(element, 'gmf-refund-edit-70')!.click();
    await settle(harness);
    gmf.failWith = new AccountError('Refunds exceed the confirmed charge.', AccountErrorCode.GmfRefundExceedsCharge);
    query(element, 'gmf-refund-save')!.click();
    await settle(harness);

    expect(callsOf('saveRefund')[0].args).toMatchObject({ id: 70 });
    expect(text(query(element, 'gmf-refund-error'))).toBe('Refunds exceed the confirmed charge.');
  });

  it('creates a holder without asking for an ID number', async () => {
    const { harness, element } = await open();

    expect(text(query(element, 'gmf-holder-1'))).toContain('Yo (me)');
    query(element, 'gmf-holder-add')!.click();
    await settle(harness);
    query(element, 'gmf-holder-save')!.click();
    await settle(harness);
    expect(text(query(element, 'gmf-holder-error'))).toBe('Enter the holder name or alias.');

    type(element, 'gmf-holder-name', 'Mamá');
    query(element, 'gmf-holder-save')!.click();
    await settle(harness);

    expect(callsOf('createHolder')[0].args).toEqual({ name: 'Mamá', kind: 'naturalPerson', isSelf: false, allExemptAccountsRegistered: null });
  });

  it('lists the pending confirmations of the last 12 months', async () => {
    const { element } = await open();

    expect(text(query(element, 'gmf-pending'))).toContain('1 transaction ·');
    expect(query(element, 'gmf-pending-501')).toBeTruthy();
  });

  it('loads the month of the query', async () => {
    const { element } = await open('/accounts/gmf?month=2026-03');

    expect(callsOf('month')[0].args).toEqual({ month: { year: 2026, month: 3 }, accountId: undefined });
    expect((query(element, 'gmf-next') as HTMLButtonElement).disabled).toBe(false);
  });

  it('never loads a month after the current one', async () => {
    await open('/accounts/gmf?month=2999-01');

    const requested = (callsOf('month')[0].args as { month: { year: number } }).month;
    expect(requested.year).toBeLessThan(2999);
  });

  it('shows the load error and retries', async () => {
    gmf.failWith = new AccountError('Server down', null);
    const { harness, element } = await open();

    expect(text(query(element, 'gmf-load-error'))).toBe('Server down');
    query(element, 'gmf-retry')!.click();
    await settle(harness);
    expect(query(element, 'gmf-totals')).toBeTruthy();
  });

  it('converts a Colombian day to noon in UTC', () => {
    expect(colombiaNoonUtc('2026-03-15')).toBe('2026-03-15T17:00:00.000Z');
  });
});
