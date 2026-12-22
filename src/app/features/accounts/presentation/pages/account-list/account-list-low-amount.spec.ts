import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideFakeCurrencyCatalog } from '@core/currencies/currency-catalog.testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { Account } from '../../../domain/account';
import { FakeAccountRepository, fakeAccountsRoutes } from '../../account-repository.fake';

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
  lowAmount: {
    year: 2026,
    month: 12,
    balance: { limit: 11024727, used: 5000000, remaining: 6024727, excess: 0, usedPercent: 45.35, level: 'normal' },
    debits: { limit: 11024727, used: 11500000, remaining: -475273, excess: 475273, usedPercent: 104.31, level: 'exceeded' },
    informationStatus: 'incomplete',
    parametersAvailable: true,
    isEstimated: true,
    alerts: [],
  },
  warnings: [],
  createdAt: '2026-10-01T05:00:00Z',
  updatedAt: null,
};

describe('Account list low-amount indicator', () => {
  let fake: FakeAccountRepository;

  beforeEach(async () => {
    localStorage.clear();
    fake = new FakeAccountRepository();
    fake.accounts.push(NEQUI);
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakeAccountsRoutes(fake)), ...provideFakeCurrencyCatalog()],
    }).compileComponents();
  });

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  it('writes the percentage and the level of both limits and links to the detail', async () => {
    const harness = await RouterTestingHarness.create('/accounts');
    harness.detectChanges();
    const element = harness.routeNativeElement as HTMLElement;
    const indicator = element.querySelector('[data-testid="row-low-amount-12"]')!;

    expect(text(indicator.querySelector('[data-testid="row-low-amount-balance"]'))).toBe('Balance 45.35% · Normal');
    expect(text(indicator.querySelector('[data-testid="row-low-amount-debits"]'))).toBe('Debits 104.31% · Limit exceeded');
    expect(text(indicator)).toContain('Estimated');
    expect(text(indicator)).toContain('Incomplete information');
    expect(indicator.getAttribute('href')).toBe('/accounts/12/low-amount');
    expect(indicator.getAttribute('aria-label')).toBe(
      'View the low-amount limits of Nequi: Balance 45.35% · Normal; Debits 104.31% · Limit exceeded',
    );
  });

  it('shows no indicator for accounts without a low-amount summary', async () => {
    const harness = await RouterTestingHarness.create('/accounts');
    harness.detectChanges();
    const element = harness.routeNativeElement as HTMLElement;

    expect(element.querySelector('[data-testid="row-low-amount-2"]')).toBeNull();
  });
});
