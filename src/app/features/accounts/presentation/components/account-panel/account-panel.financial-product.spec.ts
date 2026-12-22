import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { By } from '@angular/platform-browser';
import { FormGroup } from '@angular/forms';
import { provideFakeCurrencyCatalog } from '@core/currencies/currency-catalog.testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { Account } from '../../../domain/account';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import { FakeAccountKindRepository, FakeAccountRepository, fakeAccountsRoutes } from '../../account-repository.fake';
import { FakeCardFinancingRepository, FakeFinancingCategoryRepository } from '../../card-financing-repository.fake';
import { FakeFinancialProductRepository } from '../../financial-product-repository.fake';
import { AccountPanelComponent } from './account-panel.component';

/** Una cuenta de ahorros ya clasificada, en Bancolombia. */
const SAVINGS: Account = {
  id: 12,
  name: 'Ahorros Bancolombia',
  kind: 'standard',
  accountKindId: 1,
  initialBalance: 0,
  currentBalance: 0,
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
  financialInstitutionId: 1,
  financialInstitution: 'Bancolombia',
  financialProduct: 'savingsAccount',
  lowAmount: null,
  warnings: [],
  createdAt: '2026-10-01T05:00:00Z',
  updatedAt: null,
};

describe('AccountPanelComponent financial institution and product', () => {
  let fake: FakeAccountRepository;
  let products: FakeFinancialProductRepository;

  beforeEach(async () => {
    localStorage.clear();
    fake = new FakeAccountRepository();
    fake.accounts.push(SAVINGS);
    products = new FakeFinancialProductRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter(
          fakeAccountsRoutes(
            fake,
            new FakeAccountKindRepository(),
            new FakeCardFinancingRepository(),
            new FakeFinancingCategoryRepository(),
            products,
          ),
        ),
        ...provideFakeCurrencyCatalog(),
      ],
    }).compileComponents();
  });

  async function open(url: string) {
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

  function optionLabels(element: HTMLElement, testId: string, harness: RouterTestingHarness): string[] {
    query(element, testId)!.querySelector<HTMLElement>('[data-testid="select-trigger"]')!.click();
    harness.detectChanges();
    const labels = [...element.querySelectorAll(`[data-testid="${testId}"] [role="option"]`)].map((option) => text(option));
    query(element, testId)!.querySelector<HTMLElement>('[data-testid="select-trigger"]')!.click();
    harness.detectChanges();

    return labels;
  }

  async function choose(element: HTMLElement, testId: string, label: string, harness: RouterTestingHarness): Promise<void> {
    query(element, testId)!.querySelector<HTMLElement>('[data-testid="select-trigger"]')!.click();
    harness.detectChanges();
    [...element.querySelectorAll<HTMLElement>(`[data-testid="${testId}"] [role="option"]`)]
      .find((option) => text(option) === label)!
      .click();
    await settle(harness);
  }

  async function submit(element: HTMLElement, harness: RouterTestingHarness): Promise<void> {
    element.querySelector('[data-testid="account-panel"] form')!.dispatchEvent(new Event('submit'));
    await settle(harness);
  }

  /** El formulario del panel, para fijar la fecha efectiva sin recorrer el calendario. */
  function panelForm(harness: RouterTestingHarness): FormGroup {
    const panel = harness.fixture.debugElement.query(By.directive(AccountPanelComponent)).componentInstance;

    return (panel as unknown as { accountForm: FormGroup }).accountForm;
  }

  it('offers global and own institutions, standard products only, and explains that the name never decides the product', async () => {
    const { harness, element } = await open('/accounts/new');

    expect(text(query(element, 'product-explanation'))).toBe(
      'The institution name never decides the product: the same institution can offer a savings account and a low-amount deposit.',
    );
    expect(optionLabels(element, 'account-institution', harness)).toEqual([
      'No institution',
      'Bancolombia',
      'Cooperativa del barrio (added by you)',
      'Nequi',
    ]);
    const productLabels = optionLabels(element, 'account-product', harness);
    expect(productLabels).toContain('Low-amount deposit');
    expect(productLabels).toContain('Unclassified');
    expect(productLabels).not.toContain('Credit card');
  });

  it('shows the official limits of a low-amount deposit and sends the institution and the product', async () => {
    const { harness, element } = await open('/accounts/new');

    type(element, 'account-name', 'Nequi');
    await choose(element, 'account-institution', 'Nequi', harness);
    await choose(element, 'account-product', 'Low-amount deposit', harness);

    const limits = query(element, 'low-amount-limits')!;
    expect(text(query(limits, 'limit-balance'))).toBe('210.5 UVT');
    expect(text(query(limits, 'limit-debits'))).toBe('210.5 UVT');
    expect(text(query(limits, 'limit-uvt'))).toBe('52,374 COP');
    expect(text(limits)).toContain('Decree 2555 of 2010');
    expect(products.callsOf('parameters')).toHaveLength(1);

    await submit(element, harness);

    expect(fake.lastDraft).toMatchObject({
      financialInstitutionId: 2,
      financialProduct: 'lowAmountDeposit',
      productEffectiveFrom: null,
    });
  });

  it('says the parameters are not available when the backend has none for today', async () => {
    products.parameterList = [];
    const { harness, element } = await open('/accounts/new');

    await choose(element, 'account-product', 'Low-amount deposit', harness);

    expect(text(query(element, 'limits-unavailable'))).toContain('Parameters not available');
  });

  it('does not send a low-amount deposit in another currency', async () => {
    const { harness, element } = await open('/accounts/new');

    type(element, 'account-name', 'Wise');
    query(element, 'currency-USD')!.click();
    await choose(element, 'account-product', 'Low-amount deposit', harness);
    await submit(element, harness);

    expect(text(query(element, 'product-error'))).toBe('A low-amount deposit must be in Colombian pesos (COP).');
    expect(fake.lastDraft).toBeNull();
  });

  it('fixes the product of a credit card', async () => {
    const { harness, element } = await open('/accounts/new');

    query(element, 'kind-credit_card')!.click();
    await settle(harness);

    expect(text(query(element, 'product-fixed'))).toBe('Credit card');
    expect(query(element, 'account-product')).toBeNull();
  });

  it('registers an own institution inline and selects it', async () => {
    const { harness, element } = await open('/accounts/new');

    query(element, 'open-institution-form')!.click();
    await settle(harness);
    type(element, 'institution-name', '  Coofinep ');
    query(element, 'institution-kind-cooperative')!.click();
    query(element, 'save-institution')!.click();
    await settle(harness);

    expect(products.callsOf('createInstitution')[0].args).toEqual({ name: 'Coofinep', kind: 'cooperative' });
    expect(query(element, 'institution-form')).toBeNull();
    expect(text(query(element, 'account-institution'))).toContain('Coofinep (added by you)');
  });

  it('asks to pick an existing institution when the name is already taken', async () => {
    const { harness, element } = await open('/accounts/new');
    products.failWith = new AccountError(
      'An institution with that name already exists: select it from the list.',
      AccountErrorCode.InstitutionAlreadyExists,
    );

    query(element, 'open-institution-form')!.click();
    await settle(harness);
    type(element, 'institution-name', 'Nequi');
    query(element, 'save-institution')!.click();
    await settle(harness);

    expect(text(query(element, 'institution-form-error'))).toBe('An institution with that name already exists: select it from the list.');
    expect(query(element, 'institution-form')).toBeTruthy();
  });

  it('keeps the classification when the product does not change on edit', async () => {
    const { harness, element } = await open('/accounts/12/edit');

    expect(query(element, 'product-effective')).toBeNull();
    await submit(element, harness);

    expect(fake.lastDraft).toMatchObject({ financialInstitutionId: 1, financialProduct: null, productEffectiveFrom: null });
  });

  it('asks an optional effective date when the product changes on edit', async () => {
    const { harness, element } = await open('/accounts/12/edit');

    await choose(element, 'account-product', 'Low-amount deposit', harness);
    expect(text(query(element, 'product-effective'))).toContain('Without a date, the current classification is corrected');

    // Sin fecha: corrige la clasificación vigente.
    await submit(element, harness);
    expect(fake.lastDraft).toMatchObject({ financialProduct: 'lowAmountDeposit', productEffectiveFrom: null });
  });

  it('sends the effective date of a product change', async () => {
    const { harness, element } = await open('/accounts/12/edit');

    await choose(element, 'account-product', 'Low-amount deposit', harness);
    panelForm(harness).controls['productEffectiveFrom'].setValue('2026-12-01');
    await submit(element, harness);

    expect(fake.lastDraft).toMatchObject({ financialProduct: 'lowAmountDeposit', productEffectiveFrom: '2026-12-01' });
  });

  it('shows a backend product error beside the product field', async () => {
    const { harness, element } = await open('/accounts/12/edit');

    fake.failWith = new AccountError('Bad date', AccountErrorCode.ProductChangeDateInvalid);
    await choose(element, 'account-product', 'Low-amount deposit', harness);
    await submit(element, harness);

    expect(text(query(element, 'product-error'))).toContain('The product change effective date must be after');
  });

  it('shows the duplicate-institution warning after saving without blocking it', async () => {
    fake.nextWarnings = ['LOW_AMOUNT_DUPLICATE_INSTITUTION'];
    const { harness, element } = await open('/accounts/new');

    type(element, 'account-name', 'Nequi 2');
    await choose(element, 'account-product', 'Low-amount deposit', harness);
    await submit(element, harness);

    expect(query(element, 'account-panel')).toBeNull();
    expect(text(query(element, 'account-notice'))).toContain('Nequi 2');
    expect(text(query(element, 'account-warnings'))).toBe(
      'You have another low-amount deposit at the same institution; the rule allows one per holder at each institution. Check the classification.',
    );
  });
});
