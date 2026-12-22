import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject, throwError } from 'rxjs';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { LanguageService } from '@core/i18n/language.service';
import { periodYear } from '@features/periods/testing';
import { TransactionError, TransactionErrorCode } from '../../../domain/transaction-error';
import { BudgetImpact, dayOf, StoredDraft, Transaction, TransactionPrefill } from '../../../domain/transaction';
import { TransactionFakes, fakeTransactionsRoutes, transaction } from '../../transaction-repository.fake';
import { PREFILL_STATE_KEY } from '../../idempotency-key';

/** Impacto de una cuota en el presupuesto, con valores por defecto de un mes con límite holgado. */
function impact(overrides: Partial<BudgetImpact>): BudgetImpact {
  return {
    year: 2026,
    month: 12,
    dueDate: '2026-12-05',
    installmentNumber: 1,
    categoryId: 1,
    currencyId: 1,
    currency: 'COP',
    budgetAmount: 800000,
    currentSpent: 0,
    installmentAmount: 100000,
    projectedSpent: 100000,
    projectedAvailable: 700000,
    percentUsed: 12.5,
    overrun: 0,
    ...overrides,
  };
}

/** Estado de un mes del cierre, tal como lo arma `periodYear`. */
type PeriodMonthStatus = Parameters<typeof periodYear>[1][number];

describe('TransactionPanelComponent', () => {
  let fakes: TransactionFakes;

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    fakes = new TransactionFakes();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakeTransactionsRoutes(fakes))],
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

  function query<E extends HTMLElement = HTMLElement>(element: HTMLElement, testId: string): E | null {
    const scope = testId.startsWith('date-picker-')
      ? element.querySelector<HTMLElement>('[data-testid="transaction-date"]')
      : element;
    return scope?.querySelector<E>(`[data-testid="${testId}"]`) ?? null;
  }

  function type(element: HTMLElement, testId: string, value: string): void {
    const field = query<HTMLInputElement>(element, testId)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
  }

  /** Abre el selector compartido y elige la opción con ese texto. */
  function choose(element: HTMLElement, testId: string, label: string, harness: RouterTestingHarness): void {
    element.querySelector<HTMLButtonElement>(`[data-testid="${testId}"] [data-testid="select-trigger"]`)!.click();
    harness.detectChanges();
    [...element.querySelectorAll<HTMLElement>(`[data-testid="${testId}"] [role="option"]`)]
      .find((option) => option.textContent?.includes(label))!
      .click();
    harness.detectChanges();
  }

  /** Abre el selector, lee sus opciones y lo vuelve a cerrar. */
  function optionLabels(element: HTMLElement, testId: string, harness: RouterTestingHarness): string[] {
    const trigger = element.querySelector<HTMLButtonElement>(`[data-testid="${testId}"] [data-testid="select-trigger"]`)!;
    trigger.click();
    harness.detectChanges();
    const labels = [...element.querySelectorAll(`[data-testid="${testId}"] [role="option"]`)].map(
      (option) => option.textContent!.trim(),
    );
    trigger.click();
    harness.detectChanges();

    return labels;
  }

  /** `href` del enlace fijo al pie del selector, que solo existe con la lista abierta. */
  function footerHref(element: HTMLElement, testId: string, linkId: string, harness: RouterTestingHarness): string | null {
    const trigger = element.querySelector<HTMLButtonElement>(`[data-testid="${testId}"] [data-testid="select-trigger"]`)!;
    trigger.click();
    harness.detectChanges();
    const href = query(element, linkId)?.getAttribute('href') ?? null;
    trigger.click();
    harness.detectChanges();

    return href;
  }

  /** Fecha (`YYYY-MM-DD`) que tiene el selector de fecha. */
  function dateValue(element: HTMLElement): string {
    return query(element, 'date-picker-trigger')!.getAttribute('data-value')!;
  }

  /** La fecha `days` días antes o después de `date` (`YYYY-MM-DD`). */
  function shiftDate(date: string, days: number): string {
    const [year, month, day] = date.split('-').map(Number);

    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
  }

  /** Abre el calendario, retrocede mes a mes hasta ver la fecha y la elige. */
  function pickDate(element: HTMLElement, date: string, harness: RouterTestingHarness): void {
    query(element, 'date-picker-trigger')!.click();
    harness.detectChanges();

    for (let months = 0; months < 24 && !element.querySelector(`[data-date="${date}"]`); months++) {
      click(element, 'date-picker-previous');
      harness.detectChanges();
    }

    element.querySelector<HTMLButtonElement>(`[data-date="${date}"]`)!.click();
    harness.detectChanges();
  }

  function click(element: HTMLElement, testId: string): void {
    query(element, testId)!.click();
  }

  function submit(element: HTMLElement): void {
    element.querySelector('[data-testid="transaction-panel"] form')!.dispatchEvent(new Event('submit'));
  }

  function submitButton(element: HTMLElement): HTMLButtonElement {
    return query<HTMLButtonElement>(element, 'transaction-submit')!;
  }

  it('review A1: saves the selected Colombian day independently of the browser timezone', async () => {
    // Run with TZ=Asia/Tokyo to exercise a browser east of Colombia.
    const { harness, element } = await open('/transactions/1/edit');
    expect(dateValue(element)).toBe('2026-11-02');
    type(element, 'transaction-description', 'Date preservation');
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastUpdate).not.toBeNull();
    expect(dayOf(fakes.transactions.lastUpdate!.draft.date)).toBe('2026-11-02');
  });

  it('creates a new transaction instead of confirming a draft after changing its type', async () => {
    const draft: StoredDraft = {
      id: 501,
      type: 'expense',
      amount: 1000,
      date: '2026-11-02T17:00:00Z',
      fromAccountId: 3,
      toAccountId: null,
      categoryId: 1,
      description: 'Draft expense',
      installments: null,
      annualInterestRate: null,
      advanceFee: null,
      createdAt: '2026-11-02T17:00:00Z',
      updatedAt: null,
    };
    const prefill: TransactionPrefill = {
      type: draft.type,
      amount: draft.amount,
      fromAccountId: draft.fromAccountId,
      toAccountId: draft.toAccountId,
      categoryId: draft.categoryId,
      description: draft.description,
      installments: draft.installments,
      annualInterestRate: draft.annualInterestRate,
      day: '2026-11-02',
      draftId: draft.id,
    };
    fakes.drafts.drafts = [draft];

    const { harness, element } = await open('/transactions');
    await TestBed.inject(Router).navigateByUrl('/transactions/new/expense', {
      state: { [PREFILL_STATE_KEY]: prefill },
    });
    await settle(harness);

    await TestBed.inject(Router).navigateByUrl('/transactions/new/income', { state: {} });
    await settle(harness);
    choose(element, 'transaction-account', 'Bancolombia', harness);
    choose(element, 'transaction-category', 'Salario', harness);
    submit(element);
    await settle(harness);

    expect(fakes.drafts.confirmed.has(draft.id)).toBe(false);
    expect(fakes.transactions.lastDraft).toMatchObject({ type: 'income', toAccountId: 2 });
  });

  it('switches transaction type instead of reapplying the previous navigation prefill', async () => {
    const prefill: TransactionPrefill = {
      type: 'expense',
      amount: 1000,
      fromAccountId: 3,
      toAccountId: null,
      categoryId: 1,
      description: 'Quick entry',
      installments: null,
      annualInterestRate: null,
      day: null,
      draftId: null,
    };
    const { harness, element } = await open('/transactions');
    await TestBed.inject(Router).navigateByUrl('/transactions/new/expense', {
      state: { [PREFILL_STATE_KEY]: prefill },
    });
    await settle(harness);

    query<HTMLAnchorElement>(element, 'type-income')!.click();
    await settle(harness);

    expect(optionLabels(element, 'transaction-category', harness)).toContain('Salario');
  });

  it('review A2: ignores an invalid hidden rate after choosing no interest', async () => {
    fakes.accounts.accounts.push({
      id: 20, name: 'Visa', currency: 'COP', currentBalance: -300000,
      isActive: true, isCreditCard: true, availableCredit: 1700000, nextStatementDate: '2026-11-15',
    });
    const { harness, element } = await open('/transactions/new/expense');
    type(element, 'transaction-amount', '1000');
    choose(element, 'transaction-account', 'Visa', harness);
    choose(element, 'transaction-category', 'Mercado', harness);
    click(element, 'installments-6');
    await settle(harness);
    click(element, 'with-interest');
    await settle(harness);
    type(element, 'transaction-interest-rate', '201');
    await settle(harness);
    expect(query(element, 'interest-rate-error')).not.toBeNull();
    click(element, 'without-interest');
    await settle(harness);
    expect(query(element, 'transaction-interest-rate')).toBeNull();
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toMatchObject({ installments: 6, annualInterestRate: null });
  });

  it('review A2b: ignores invalid custom installments after choosing a regular account', async () => {
    fakes.accounts.accounts.push({
      id: 20, name: 'Visa', currency: 'COP', currentBalance: -300000,
      isActive: true, isCreditCard: true, availableCredit: 1700000, nextStatementDate: '2026-11-15',
    });
    const { harness, element } = await open('/transactions/new/expense');
    type(element, 'transaction-amount', '1000');
    choose(element, 'transaction-account', 'Visa', harness);
    choose(element, 'transaction-category', 'Mercado', harness);
    await settle(harness);
    type(element, 'installments-custom', '49');
    await settle(harness);
    expect(query(element, 'installments-error')).not.toBeNull();
    choose(element, 'transaction-account', 'Nequi', harness);
    await settle(harness);
    expect(query(element, 'installments-custom')).toBeNull();
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toMatchObject({ installments: 1, annualInterestRate: null });
  });

  it('review A3: does not update the previous route after an out-of-order edit response', async () => {
    const first = new Subject<Transaction>();
    const second = new Subject<Transaction>();
    const a = transaction(1, 'expense', 1000, { fromAccountId: 3, categoryId: 1, description: 'A' });
    const b = transaction(2, 'expense', 2000, { fromAccountId: 3, categoryId: 1, description: 'B' });
    vi.spyOn(fakes.transactions, 'get').mockImplementation((id) => id === 1 ? first : second);
    const { harness, element } = await open('/transactions/1/edit');
    await harness.navigateByUrl('/transactions/2/edit');
    await settle(harness);
    second.next(b);
    second.complete();
    await settle(harness);
    expect(query<HTMLInputElement>(element, 'transaction-description')!.value).toBe('B');
    first.next(a);
    first.complete();
    await settle(harness);
    type(element, 'transaction-description', 'Edited B');
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastUpdate).toMatchObject({ id: 2, draft: { amount: 2000 } });
  });

  it('asks again for the GMF charge action after a rejected choice, so another option can be picked', async () => {
    fakes.transactions.transactions.unshift(transaction(41, 'expense', 1000, { fromAccountId: 3, categoryId: 1, description: 'Pago' }));
    const realUpdate = fakes.transactions.update.bind(fakes.transactions);
    const update = vi
      .spyOn(fakes.transactions, 'update')
      .mockImplementationOnce(() => throwError(() => new TransactionError('Elige', TransactionErrorCode.GmfChargeActionRequired)))
      .mockImplementationOnce(() => throwError(() => new TransactionError('Tiene reintegros', TransactionErrorCode.GmfChargeHasRefunds)))
      .mockImplementationOnce(() => throwError(() => new TransactionError('Elige', TransactionErrorCode.GmfChargeActionRequired)))
      .mockImplementation(realUpdate);
    const { harness, element } = await open('/transactions/41/edit');
    type(element, 'transaction-description', 'Pago editado');

    submit(element);
    await settle(harness);
    query<HTMLButtonElement>(element, 'panel-gmf-remove')!.click();
    await settle(harness);
    // El backend rechazó «eliminar»: la decisión se olvida y el próximo guardado vuelve a preguntar.
    expect(query(element, 'panel-gmf-keep')).toBeNull();
    submit(element);
    await settle(harness);
    query<HTMLButtonElement>(element, 'panel-gmf-keep')!.click();
    await settle(harness);

    expect(update.mock.calls.map(([, draft]) => draft.gmfChargeAction ?? null)).toEqual([null, 'remove', null, 'keep']);
  });

  it('review A4: preserves the stored amount when only the description changes', async () => {
    fakes.transactions.transactions.unshift(
      transaction(31, 'expense', 120.456, { fromAccountId: 8, categoryId: 1 }),
    );
    const { harness, element } = await open('/transactions/31/edit');
    type(element, 'transaction-description', 'Description only');
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastUpdate).toMatchObject({ id: 31, draft: { amount: 120.456 } });
  });

  it('opens beside the list with the type selector and only the usable accounts', async () => {
    const { harness, element } = await open('/transactions/new/expense');

    expect(query(element, 'transaction-list-page')).toBeTruthy();
    expect(query(element, 'type-expense')?.getAttribute('aria-current')).toBe('page');
    expect(query(element, 'type-income')?.getAttribute('href')).toBe('/transactions/new/income');
    expect(submitButton(element).textContent).toContain('Save expense');
    // Revolut (EUR) y Davivienda (desactivada) no se ofrecen.
    expect(optionLabels(element, 'transaction-account', harness)).toEqual([
      'Bancolombia · COP',
      'Nequi · COP',
      'Wise · USD',
    ]);
    expect(fakes.categories.lastType).toBe('expense');
    // Desde el selector se puede ir a crear una cuenta, como con el tipo de cuenta.
    expect(footerHref(element, 'transaction-account', 'create-account', harness)).toBe('/accounts/new');
  });

  it('redirects an unknown type back to the list', async () => {
    await RouterTestingHarness.create('/transactions/new/loan');

    expect(TestBed.inject(Router).url).toBe('/transactions');
  });

  it('validates locally before calling the backend', async () => {
    const { harness, element } = await open('/transactions/new/expense');

    type(element, 'transaction-amount', '0');
    submit(element);
    harness.detectChanges();

    expect(query(element, 'amount-error')?.textContent).toContain('The amount must be greater than zero.');
    expect(query(element, 'account-error')?.textContent).toContain('Pick the account the money comes out of.');
    expect(fakes.transactions.lastDraft).toBeNull();
  });

  it('groups the thousands of the amount while typing and cuts the extra decimals', async () => {
    const { element } = await open('/transactions/new/expense');
    const field = query<HTMLInputElement>(element, 'transaction-amount')!;

    type(element, 'transaction-amount', '1500000.5');
    expect(field.value).toBe('1,500,000.5');

    // En en-US la coma es de miles: se ignora y se reagrupa.
    type(element, 'transaction-amount', '12,3456');
    expect(field.value).toBe('123,456');

    type(element, 'transaction-amount', '12.3456');
    expect(field.value).toBe('12.34');
    expect(query(element, 'amount-error')).toBeNull();

    // Un gasto no admite signo.
    type(element, 'transaction-amount', '-500');
    expect(field.value).toBe('500');
  });

  it('creates an income with the chosen category and returns to the list with a notice', async () => {
    TestBed.inject(LanguageService).setLanguage('es-CO');
    const { harness, element } = await open('/transactions/new/income');

    expect(query(element, 'amount-prefix')?.textContent).toContain('+');
    type(element, 'transaction-amount', '4.500.000');
    choose(element, 'transaction-account', 'Bancolombia', harness);
    expect(query(element, 'account-balance')?.textContent).toContain('1.250.000');
    // Fase 03: la categoría es opcional; «Sin categoría» va primero y viene elegida.
    expect(optionLabels(element, 'transaction-category', harness)).toEqual(['Sin categoría', 'Salario']);
    expect(query(element, 'transaction-category')?.textContent).toContain('Sin categoría');
    expect(query(element, 'category-help')?.textContent).toContain('Opcional.');
    choose(element, 'transaction-category', 'Salario', harness);
    type(element, 'transaction-description', '  Salario noviembre ');
    pickDate(element, '2026-11-01', harness);
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toEqual({
      type: 'income',
      amount: 4500000,
      date: new Date(2026, 10, 1, 12).toISOString(),
      categoryId: 2,
      description: 'Salario noviembre',
      toAccountId: 2,
    });
    expect(fakes.transactions.lastDraft!.date.endsWith('Z')).toBe(true);
    expect(TestBed.inject(Router).url).toBe('/transactions');
    expect(query(element, 'transaction-notice')?.textContent).toContain('Ingreso registrado');
    expect(query(element, 'transaction-notice')?.textContent).toContain('4.500.000');
    expect(fakes.transactions.lastQuery).toMatchObject({ page: 1, pageSize: 5 });
  });

  it('saves an expense without a category (phase 03, acceptance case 1)', async () => {
    const { harness, element } = await open('/transactions/new/expense');

    type(element, 'transaction-amount', '50000');
    choose(element, 'transaction-account', 'Nequi', harness);
    submit(element);
    await settle(harness);

    expect(query(element, 'category-error')).toBeNull();
    expect(fakes.transactions.lastDraft).toMatchObject({
      type: 'expense',
      amount: 50000,
      categoryId: null,
      fromAccountId: 3,
    });
    expect(TestBed.inject(Router).url).toBe('/transactions');
  });

  it('saves an income without a category (acceptance case 3)', async () => {
    const { harness, element } = await open('/transactions/new/income');

    type(element, 'transaction-amount', '1000');
    choose(element, 'transaction-account', 'Nequi', harness);
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toMatchObject({ type: 'income', amount: 1000, categoryId: null });
  });

  it('can go back to «No category» after choosing one', async () => {
    const { harness, element } = await open('/transactions/new/expense');

    type(element, 'transaction-amount', '1000');
    choose(element, 'transaction-account', 'Nequi', harness);
    choose(element, 'transaction-category', 'Mercado', harness);
    choose(element, 'transaction-category', 'No category', harness);
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toMatchObject({ categoryId: null });
  });

  it('creates a category without leaving the form and selects it (acceptance case 7)', async () => {
    const { harness, element } = await open('/transactions/new/expense');
    type(element, 'transaction-amount', '52300');
    choose(element, 'transaction-account', 'Nequi', harness);
    type(element, 'transaction-description', 'Concentrado');

    // Se abre desde el pie del selector.
    element.querySelector<HTMLButtonElement>('[data-testid="transaction-category"] [data-testid="select-trigger"]')!.click();
    harness.detectChanges();
    click(element, 'create-category');
    await settle(harness);
    expect(query(element, 'new-category')).not.toBeNull();
    expect(document.activeElement).toBe(query(element, 'new-category-name'));

    type(element, 'new-category-name', '  Mascotas ');
    click(element, 'new-category-save');
    await settle(harness);

    expect(fakes.categories.created).toEqual([{ type: 'expense', name: 'Mascotas' }]);
    expect(query(element, 'new-category')).toBeNull();
    // Queda elegida y el resto del formulario sigue igual.
    expect(query(element, 'transaction-category')?.textContent).toContain('Mascotas');
    expect(query<HTMLInputElement>(element, 'transaction-amount')!.value).toBe('52,300');
    expect(query<HTMLInputElement>(element, 'transaction-description')!.value).toBe('Concentrado');
    expect(fakes.transactions.lastDraft).toBeNull();

    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toMatchObject({
      type: 'expense',
      amount: 52300,
      categoryId: 6,
      description: 'Concentrado',
      fromAccountId: 3,
    });
  });

  it('pressing Enter in the new category name creates it instead of saving the movement', async () => {
    const { harness, element } = await open('/transactions/new/income');
    type(element, 'transaction-amount', '1000');
    click(element, 'create-category-inline');
    await settle(harness);

    type(element, 'new-category-name', 'Bonos');
    query(element, 'new-category-name')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle(harness);

    expect(fakes.categories.created).toEqual([{ type: 'income', name: 'Bonos' }]);
    expect(fakes.transactions.lastDraft).toBeNull();
    expect(query(element, 'transaction-category')?.textContent).toContain('Bonos');
  });

  it('shows why the new category was rejected and keeps the form', async () => {
    const { harness, element } = await open('/transactions/new/expense');
    type(element, 'transaction-amount', '1000');
    fakes.categories.createFailWith = new TransactionError('Taken', TransactionErrorCode.CategoryNameAlreadyExists);
    click(element, 'create-category-inline');
    await settle(harness);

    click(element, 'new-category-save');
    await settle(harness);
    expect(query(element, 'new-category-error')?.textContent).toContain('Enter the category name.');
    expect(fakes.categories.created).toEqual([]);

    type(element, 'new-category-name', 'Mercado');
    click(element, 'new-category-save');
    await settle(harness);

    expect(query(element, 'new-category-error')?.textContent).toContain('You already have a category with that name.');
    expect(query(element, 'new-category-error')?.getAttribute('role')).toBe('alert');
    expect(query<HTMLInputElement>(element, 'transaction-amount')!.value).toBe('1,000');

    click(element, 'new-category-cancel');
    await settle(harness);
    expect(query(element, 'new-category')).toBeNull();
  });

  it('lets the person create the first category of a type from the form', async () => {
    fakes.categories.categories = fakes.categories.categories.filter((category) => category.type !== 'income');
    const { harness, element } = await open('/transactions/new/income');

    expect(optionLabels(element, 'transaction-category', harness)).toEqual(['No category']);
    expect(query(element, 'no-categories')).toBeNull();

    type(element, 'transaction-amount', '1000');
    choose(element, 'transaction-account', 'Nequi', harness);
    submit(element);
    await settle(harness);

    // Sin categorías también se puede guardar.
    expect(fakes.transactions.lastDraft).toMatchObject({ type: 'income', categoryId: null });
  });

  it('allows a normal transfer without a category', async () => {
    fakes.categories.categories = fakes.categories.categories.filter((category) => category.type !== 'transfer');
    const { harness, element } = await open('/transactions/new/transfer');

    type(element, 'transaction-amount', '1000');
    choose(element, 'transaction-from', 'Bancolombia', harness);
    choose(element, 'transaction-to', 'Nequi', harness);
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toMatchObject({ type: 'transfer', categoryId: null });
  });

  it('shows the backend category requirement next to the category', async () => {
    const { harness, element } = await open('/transactions/new/expense');
    fakes.transactions.failWith = new TransactionError('Required', TransactionErrorCode.CategoryRequired);

    type(element, 'transaction-amount', '1000');
    choose(element, 'transaction-account', 'Nequi', harness);
    choose(element, 'transaction-category', 'Mercado', harness);
    submit(element);
    await settle(harness);

    expect(query(element, 'category-error')?.textContent).toContain('Pick a category to save the transaction.');
    expect(query(element, 'form-error')).toBeNull();
  });

  it('transfers between accounts in the same currency without a conversion', async () => {
    const { harness, element } = await open('/transactions/new/transfer');

    // Las transferencias normales ofrecen sus categorías y también «Sin categoría».
    expect(fakes.categories.lastType).toBe('transfer');
    expect(optionLabels(element, 'transaction-category', harness)).toEqual(['No category', 'Ahorro']);
    choose(element, 'transaction-category', 'Ahorro', harness);
    type(element, 'transaction-amount', '100000');
    choose(element, 'transaction-from', 'Bancolombia', harness);
    // El origen no se ofrece como destino.
    expect(optionLabels(element, 'transaction-to', harness)).toEqual(['Nequi · COP', 'Wise · USD']);
    choose(element, 'transaction-to', 'Nequi', harness);
    await settle(harness);

    expect(query(element, 'to-balance')?.textContent).toContain('85,000');
    expect(query(element, 'conversion')).toBeNull();
    expect(submitButton(element).textContent).toContain('Transfer');

    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toMatchObject({
      type: 'transfer',
      amount: 100000,
      categoryId: 4,
      fromAccountId: 2,
      toAccountId: 3,
    });
    expect(fakes.rates.requestedDates).toEqual([]);
  });

  it('shows the read-only amount that arrives in a COP to USD transfer', async () => {
    TestBed.inject(LanguageService).setLanguage('es-CO');
    const { harness, element } = await open('/transactions/new/transfer');

    choose(element, 'transaction-from', 'Bancolombia', harness);
    choose(element, 'transaction-to', 'Wise', harness);
    type(element, 'transaction-amount', '400.000');
    choose(element, 'transaction-category', 'Ahorro', harness);
    await settle(harness);

    // La TRM se pide para la fecha elegida, que por defecto es hoy.
    expect(fakes.rates.requestedDates).toEqual([dateValue(element)]);
    const output = query(element, 'destination-amount')!;
    expect(output.tagName).toBe('OUTPUT');
    expect(output.textContent).toContain('US$');
    expect(output.textContent).toContain('101,27');
    expect(query(element, 'conversion')?.textContent).toContain('Calculado');
    expect(query(element, 'rate-value')?.textContent).toContain('3.950');
    expect(query(element, 'rate-formula')?.textContent).toContain('÷');

    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toMatchObject({ type: 'transfer', amount: 400000, fromAccountId: 2, toAccountId: 8 });
    expect(query(element, 'transaction-notice')?.textContent).toContain('llegaron');
    expect(query(element, 'transaction-notice')?.textContent).toContain('101,27');
  });

  it('does not offer deactivated categories', async () => {
    const { harness, element } = await open('/transactions/new/expense');

    expect(optionLabels(element, 'transaction-category', harness)).not.toContain('Arriendo viejo');
  });

  it('asks for the rate of the date picked in the calendar, never a future one', async () => {
    const { harness, element } = await open('/transactions/new/transfer');

    choose(element, 'transaction-from', 'Bancolombia', harness);
    choose(element, 'transaction-to', 'Wise', harness);
    const today = dateValue(element);
    const lastWeek = shiftDate(today, -7);
    pickDate(element, lastWeek, harness);
    await settle(harness);

    expect(dateValue(element)).toBe(lastWeek);
    expect(fakes.rates.requestedDates.at(-1)).toBe(lastWeek);

    query(element, 'date-picker-trigger')!.click();
    harness.detectChanges();
    const tomorrow = element.querySelector<HTMLButtonElement>(`[data-date="${shiftDate(today, 1)}"]`);
    // Mañana puede caer en el mes siguiente, que no se muestra; si se muestra, no se puede elegir.
    expect(tomorrow === null || tomorrow.disabled).toBe(true);
  });

  it('closes the calendar with Escape without closing the panel', async () => {
    const { harness, element } = await open('/transactions/new/expense');

    query(element, 'date-picker-trigger')!.click();
    harness.detectChanges();
    query(element, 'date-picker-popover')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle(harness);

    expect(query(element, 'date-picker-popover')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/transactions/new/expense');
  });

  it('blocks the transfer when the exchange rate fails and lets the user retry', async () => {
    fakes.rates.failWith = new TransactionError(
      'The exchange rate is not available right now.',
      TransactionErrorCode.ExchangeRateUnavailable,
    );
    const { harness, element } = await open('/transactions/new/transfer');

    type(element, 'transaction-amount', '400000');
    choose(element, 'transaction-from', 'Bancolombia', harness);
    choose(element, 'transaction-to', 'Wise', harness);
    await settle(harness);

    expect(query(element, 'rate-error')?.textContent).toContain('not available');
    expect(submitButton(element).disabled).toBe(true);
    expect(query(element, 'destination-amount')).toBeNull();

    click(element, 'rate-retry');
    await settle(harness);

    expect(query(element, 'destination-amount')?.textContent).toContain('101.27');
    expect(submitButton(element).disabled).toBe(false);
  });

  it('shows a backend field error next to its field', async () => {
    const { harness, element } = await open('/transactions/new/expense');
    // Se fija después de abrir: el listado de fondo también consulta el repositorio.
    fakes.transactions.failWith = new TransactionError('Inactive', TransactionErrorCode.AccountInactive);

    type(element, 'transaction-amount', '1000');
    choose(element, 'transaction-account', 'Nequi', harness);
    choose(element, 'transaction-category', 'Mercado', harness);
    submit(element);
    await settle(harness);

    expect(query(element, 'account-error')?.textContent).toContain('That account is deactivated.');
    expect(query(element, 'form-error')).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/transactions/new/expense');
  });

  it('shows errors that belong to no field at the form level', async () => {
    const { harness, element } = await open('/transactions/new/expense');
    fakes.transactions.failWith = new TransactionError('Something broke.');

    type(element, 'transaction-amount', '1000');
    choose(element, 'transaction-account', 'Nequi', harness);
    choose(element, 'transaction-category', 'Mercado', harness);
    submit(element);
    await settle(harness);

    expect(query(element, 'form-error')?.textContent).toContain('Something broke.');
  });

  it('closes with Escape while nothing changed', async () => {
    const { harness, element } = await open('/transactions/new/expense');

    query(element, 'transaction-panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle(harness);

    expect(TestBed.inject(Router).url).toBe('/transactions');
  });
  describe('with an amount over the available balance', () => {
    function amountError(element: HTMLElement): string | null {
      return query(element, 'amount-error')?.textContent?.trim() ?? null;
    }

    it('blocks an expense over the account balance as soon as the amount is typed', async () => {
      const { harness, element } = await open('/transactions/new/expense');
      choose(element, 'transaction-account', 'Nequi', harness);
      choose(element, 'transaction-category', 'Mercado', harness);
      const field = query<HTMLInputElement>(element, 'transaction-amount')!;
      // Sin blur: el error sale mientras se escribe.
      field.value = '100000';
      field.dispatchEvent(new Event('input'));
      await settle(harness);

      expect(amountError(element)).toContain('The amount is more than the account balance. You have COP\u00A085,000 available.');
      expect(query(element, 'transaction-amount')?.getAttribute('aria-describedby')).toBe('transaction-amount-error');
      expect(submitButton(element).disabled).toBe(true);

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastDraft).toBeNull();
    });

    it('allows an expense for exactly the account balance', async () => {
      const { harness, element } = await open('/transactions/new/expense');
      type(element, 'transaction-amount', '85000');
      choose(element, 'transaction-account', 'Nequi', harness);
      choose(element, 'transaction-category', 'Mercado', harness);
      await settle(harness);

      expect(amountError(element)).toBeNull();
      expect(submitButton(element).disabled).toBe(false);
    });

    it('checks the balance again when the account changes', async () => {
      const { harness, element } = await open('/transactions/new/expense');
      type(element, 'transaction-amount', '100000');
      choose(element, 'transaction-account', 'Nequi', harness);
      await settle(harness);
      expect(amountError(element)).toContain('COP\u00A085,000 available');

      choose(element, 'transaction-account', 'Bancolombia', harness);
      await settle(harness);

      expect(amountError(element)).toBeNull();
    });

    it('blocks a transfer over the balance of the source account', async () => {
      const { harness, element } = await open('/transactions/new/transfer');
      type(element, 'transaction-amount', '100000');
      choose(element, 'transaction-from', 'Nequi', harness);
      await settle(harness);
      choose(element, 'transaction-to', 'Bancolombia', harness);
      await settle(harness);

      expect(amountError(element)).toContain('The amount is more than the account balance. You have COP\u00A085,000 available.');
      expect(submitButton(element).disabled).toBe(true);
    });

    it('does not check the balance of an income', async () => {
      const { harness, element } = await open('/transactions/new/income');
      type(element, 'transaction-amount', '5000000');
      choose(element, 'transaction-account', 'Nequi', harness);
      await settle(harness);

      expect(amountError(element)).toBeNull();
    });

    it('says nothing while the account balance is unknown', async () => {
      fakes.accounts.accounts = fakes.accounts.accounts.map((account) =>
        account.id === 3 ? { ...account, currentBalance: null } : account,
      );
      const { harness, element } = await open('/transactions/new/expense');
      type(element, 'transaction-amount', '100000');
      choose(element, 'transaction-account', 'Nequi', harness);
      await settle(harness);

      expect(amountError(element)).toBeNull();
    });

    it('counts the original amount as available when editing from the same account', async () => {
      // El movimiento 1 es un gasto de 52.300 desde Bancolombia, que tiene 1.250.000 de saldo.
      const { harness, element } = await open('/transactions/1/edit');

      type(element, 'transaction-amount', '1302300');
      await settle(harness);

      expect(amountError(element)).toBeNull();
      expect(submitButton(element).disabled).toBe(false);

      type(element, 'transaction-amount', '1302301');
      await settle(harness);

      expect(amountError(element)).toContain('You have COP\u00A01,302,300 available.');
      expect(submitButton(element).disabled).toBe(true);
    });

    it('lets an overdrawn account keep or lower the amount of an edited expense, but not raise it', async () => {
      // Bancolombia quedó sobregirada: -100.000. Con el gasto original de 52.300 devuelto, el
      // disponible sigue siendo negativo (-47.700), pero lo que sale no aumenta.
      fakes.accounts.accounts = fakes.accounts.accounts.map((account) =>
        account.id === 2 ? { ...account, currentBalance: -100000 } : account,
      );
      const { harness, element } = await open('/transactions/1/edit');

      expect(amountError(element)).toBeNull();
      expect(submitButton(element).disabled).toBe(false);

      type(element, 'transaction-amount', '40000');
      await settle(harness);

      expect(amountError(element)).toBeNull();
      expect(submitButton(element).disabled).toBe(false);

      type(element, 'transaction-amount', '52301');
      await settle(harness);

      // El disponible negativo se muestra como cero.
      expect(amountError(element)).toContain('You have COP\u00A00 available.');
      expect(submitButton(element).disabled).toBe(true);

      type(element, 'transaction-amount', '52300');
      await settle(harness);
      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastUpdate).toMatchObject({ id: 1, draft: { amount: 52300 } });
    });

    it('blocks an overdrawn account when the edit moves the expense to it', async () => {
      fakes.accounts.accounts = fakes.accounts.accounts.map((account) =>
        account.id === 3 ? { ...account, currentBalance: -1000 } : account,
      );
      const { harness, element } = await open('/transactions/1/edit');

      // Mismo monto que el original, pero desde otra cuenta: no se devuelve nada.
      choose(element, 'transaction-account', 'Nequi', harness);
      await settle(harness);

      expect(amountError(element)).toContain('You have COP\u00A00 available.');
      expect(submitButton(element).disabled).toBe(true);
    });

    it('does not add the original amount when the edit moves it to another account', async () => {
      const { harness, element } = await open('/transactions/1/edit');

      choose(element, 'transaction-account', 'Nequi', harness);
      type(element, 'transaction-amount', '100000');
      await settle(harness);

      expect(amountError(element)).toContain('You have COP\u00A085,000 available.');
      expect(submitButton(element).disabled).toBe(true);
    });

    it('shows the insufficient funds error from the server next to the amount', async () => {
      const { harness, element } = await open('/transactions/new/expense');
      fakes.transactions.failWith = new TransactionError('Insufficient', TransactionErrorCode.InsufficientFunds);

      type(element, 'transaction-amount', '1000');
      choose(element, 'transaction-account', 'Nequi', harness);
      choose(element, 'transaction-category', 'Mercado', harness);
      submit(element);
      await settle(harness);

      expect(amountError(element)).toContain("The amount is more than the account balance or the card’s available credit.");
      expect(query(element, 'form-error')).toBeNull();
      expect(TestBed.inject(Router).url).toBe('/transactions/new/expense');

      // Al cambiar el monto, el error del servidor se va.
      type(element, 'transaction-amount', '900');
      await settle(harness);

      expect(amountError(element)).toBeNull();
    });

    it('reloads the accounts after the server says the funds are short, and validates with the fresh balance', async () => {
      const { harness, element } = await open('/transactions/new/expense');
      type(element, 'transaction-amount', '50000');
      choose(element, 'transaction-account', 'Nequi', harness);
      choose(element, 'transaction-category', 'Mercado', harness);
      await settle(harness);
      expect(query(element, 'account-balance')?.textContent?.trim()).toBe('Current balance: COP\u00A085,000');

      // Otro dispositivo gastó: el backend ya ve Nequi en 30.000.
      fakes.accounts.accounts = fakes.accounts.accounts.map((account) =>
        account.id === 3 ? { ...account, currentBalance: 30000 } : account,
      );
      const list = vi.spyOn(fakes.accounts, 'list');
      fakes.transactions.failWith = new TransactionError('Insufficient', TransactionErrorCode.InsufficientFunds);

      submit(element);
      await settle(harness);

      expect(list).toHaveBeenCalledTimes(1);
      expect(amountError(element)).toContain('The amount is more than the account balance or the card’s available credit.');
      expect(query(element, 'account-balance')?.textContent?.trim()).toBe('Current balance: COP\u00A030,000');
      // La cuenta elegida se conserva tras recargar.
      expect(query(element, 'transaction-account')?.textContent).toContain('Nequi');

      // Al tocar el monto, manda la validación local con el saldo nuevo.
      type(element, 'transaction-amount', '40000');
      await settle(harness);

      expect(amountError(element)).toContain('You have COP\u00A030,000 available.');
      expect(submitButton(element).disabled).toBe(true);
    });

    it('does not reload the accounts for an invalid amount from the server', async () => {
      const { harness, element } = await open('/transactions/new/expense');
      const list = vi.spyOn(fakes.accounts, 'list');
      fakes.transactions.failWith = new TransactionError('Invalid', TransactionErrorCode.AmountInvalid);

      type(element, 'transaction-amount', '1000');
      choose(element, 'transaction-account', 'Nequi', harness);
      choose(element, 'transaction-category', 'Mercado', harness);
      submit(element);
      await settle(harness);

      expect(amountError(element)).toContain('The amount must be greater than zero with up to 2 decimals.');
      expect(list).not.toHaveBeenCalled();
    });

    it('writes the balance error in Spanish', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { harness, element } = await open('/transactions/new/expense');
      type(element, 'transaction-amount', '100000');
      choose(element, 'transaction-account', 'Nequi', harness);
      await settle(harness);

      expect(amountError(element)).toContain('85.000');
    });
  });

  describe('with a date in a closed month', () => {
    /** Cierra todos los meses anteriores al de `today` (este año y el pasado). */
    function closeMonthsBefore(today: string): void {
      const [year, month] = today.split('-').map(Number);

      for (const each of [year - 1, year]) {
        fakes.periods.years[each] = periodYear(
          each,
          Array.from({ length: 12 }, (_, index) =>
            each < year || index + 1 < month ? 'closed' : index + 1 === month ? 'current' : 'future',
          ),
        );
      }
    }

    /** Abre el formulario de gasto con monto y cuenta, y elige una fecha de hace 40 días. */
    async function openWithClosedDate() {
      const today = new Date();
      closeMonthsBefore(
        `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`,
      );
      const opened = await open('/transactions/new/expense');
      const { harness, element } = opened;
      const closedDate = shiftDate(dateValue(element), -40);
      type(element, 'transaction-amount', '52300');
      choose(element, 'transaction-account', 'Nequi', harness);
      pickDate(element, closedDate, harness);
      await settle(harness);

      return { ...opened, closedDate };
    }

    it('does not show the note while the date is in an open month', async () => {
      const { element } = await open('/transactions/new/expense');

      expect(query(element, 'locked-date-note')).toBeNull();
      expect(submitButton(element).disabled).toBe(false);
    });

    it('explains the closed month and blocks saving until the date changes', async () => {
      const { harness, element } = await openWithClosedDate();

      expect(query(element, 'locked-date-note')?.textContent).toContain('is closed');
      expect(query(element, 'locked-date-note')?.textContent).toContain('To save this expense');
      expect(query(element, 'date-picker-trigger')?.getAttribute('aria-describedby')).toContain('transaction-date-locked');
      expect(submitButton(element).disabled).toBe(true);

      click(element, 'locked-date-today');
      await settle(harness);

      expect(query(element, 'locked-date-note')).toBeNull();
      expect(submitButton(element).disabled).toBe(false);
    });

    it('reopens the month from the note and offers to keep recording', async () => {
      const { harness, element, closedDate } = await openWithClosedDate();
      const [year, month] = closedDate.split('-').map(Number);

      click(element, 'locked-date-reopen');
      await settle(harness);
      expect(query(element, 'reopen-dialog')?.textContent).toContain('Reopen');

      query(element, 'reopen-dialog')!.querySelector('form')!.dispatchEvent(new Event('submit'));
      await settle(harness);

      expect(fakes.periods.lastReopen).toEqual({ period: { year, month }, request: { recloseMode: 'auto', reason: null } });
      expect(query(element, 'locked-date-note')).toBeNull();
      expect(submitButton(element).disabled).toBe(false);
      expect(query(element, 'period-notice')?.textContent).toContain('It closes on its own tomorrow.');

      click(element, 'period-notice-keep-going');
      await settle(harness);

      expect(query(element, 'period-notice')).toBeNull();
      expect(TestBed.inject(Router).url).toBe('/transactions/new/expense');
    });

    it('locks the date when the backend says another device closed the month', async () => {
      const { harness, element } = await open('/transactions/new/expense');
      const [year] = dateValue(element).split('-').map(Number);
      const loads = fakes.periods.count(`year ${year}`);
      fakes.transactions.failWith = new TransactionError('Closed.', TransactionErrorCode.PeriodClosed);

      type(element, 'transaction-amount', '1000');
      choose(element, 'transaction-account', 'Nequi', harness);
      choose(element, 'transaction-category', 'Mercado', harness);
      submit(element);
      await settle(harness);

      expect(query(element, 'locked-date-note')?.textContent).toContain('is closed');
      expect(query(element, 'form-error')).toBeNull();
      expect(submitButton(element).disabled).toBe(true);
      // Se vuelve a consultar el año para traer el cierre hecho en el otro dispositivo.
      expect(fakes.periods.count(`year ${year}`)).toBe(loads + 1);
    });
  });
  describe('with a date before the first account', () => {
    // Hoy es 8 de noviembre de 2026 en Bogotá, fijo para no depender del reloj ni de la zona del equipo.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-08T15:00:00Z'));
    });

    afterEach(() => vi.useRealTimers());

    /**
     * Deja 2026 «sin actividad» hasta el mes `last` (incluido): la primera cuenta es del mes
     * siguiente. `status` es el estado con el que el backend devuelve `last` tras guardar.
     */
    function firstActivityAfter(last: number, status: PeriodMonthStatus = 'noActivity'): void {
      const statuses = Array.from({ length: 12 }, (_, index): PeriodMonthStatus =>
        index + 1 < last ? 'noActivity' : index + 1 === last ? status : index + 1 === 11 ? 'current' : 'future',
      );
      fakes.periods.years[2026] = periodYear(2026, statuses, { firstActivity: `2026-${String(last + 1).padStart(2, '0')}` });
    }

    async function saveExpense(element: HTMLElement, harness: RouterTestingHarness): Promise<void> {
      type(element, 'transaction-amount', '1000');
      choose(element, 'transaction-account', 'Nequi', harness);
      choose(element, 'transaction-category', 'Mercado', harness);
      submit(element);
      await settle(harness);
    }

    it('does not show the note when the date is after the first account', async () => {
      const { element } = await open('/transactions/new/expense');

      expect(dateValue(element)).toBe('2026-11-08');
      expect(query(element, 'early-date-note')).toBeNull();
    });

    it('explains under the date that saving opens the month, without blocking saving', async () => {
      firstActivityAfter(11);
      const { element } = await open('/transactions/new/expense');

      const note = query(element, 'early-date-note');
      expect(note?.id).toBe('transaction-date-early');
      expect(note?.textContent).toContain('Saving opens November 2026 so you can close it.');
      expect(query(element, 'locked-date-note')).toBeNull();
      expect(submitButton(element).disabled).toBe(false);
    });

    it('follows the picked date and names every month that saving opens', async () => {
      firstActivityAfter(10);
      const { harness, element } = await open('/transactions/new/expense');
      expect(query(element, 'early-date-note')).toBeNull();

      pickDate(element, '2026-09-15', harness);
      await settle(harness);

      expect(query(element, 'early-date-note')?.textContent).toContain(
        'Saving opens the months from September 2026 to October 2026 so you can close them.',
      );
    });

    it('offers to close the opened month once the new transaction is saved', async () => {
      firstActivityAfter(11);
      const { harness, element } = await open('/transactions/new/expense');
      // Tras guardar, el backend ya devuelve el mes abierto y pendiente de cierre.
      firstActivityAfter(11, 'pending');

      await saveExpense(element, harness);

      expect(TestBed.inject(Router).url).toBe('/transactions');
      expect(query(element, 'period-opened')?.textContent).toContain('November 2026 is now open');

      click(element, 'period-opened-close');
      await settle(harness);

      expect(query(element, 'period-opened')).toBeNull();
      expect(element.querySelector<HTMLDialogElement>('dialog[data-testid="close-panel"]')?.open).toBe(true);
      expect(fakes.periods.calls).toContain('review 2026-11');
    });

    it('announces the whole range of the picked date after saving', async () => {
      firstActivityAfter(10);
      const { harness, element } = await open('/transactions/new/expense');
      pickDate(element, '2026-09-15', harness);
      await settle(harness);
      firstActivityAfter(10, 'pending');

      await saveExpense(element, harness);

      expect(query(element, 'period-opened')?.textContent).toContain('2 months are now open, from September 2026 to October 2026');

      click(element, 'period-opened-close');
      await settle(harness);

      // Se cierra el último mes abierto; la cascada cierra también los anteriores.
      expect(fakes.periods.calls).toContain('review 2026-10');
    });

    it('says nothing after saving a transaction that opens no months', async () => {
      const { harness, element } = await open('/transactions/new/expense');

      await saveExpense(element, harness);

      expect(TestBed.inject(Router).url).toBe('/transactions');
      expect(query(element, 'period-opened')).toBeNull();
    });

    it('does not announce anything when saving fails', async () => {
      firstActivityAfter(11);
      const { harness, element } = await open('/transactions/new/expense');
      firstActivityAfter(11, 'pending');
      fakes.transactions.failWith = new TransactionError('Something broke.');

      await saveExpense(element, harness);

      expect(query(element, 'form-error')?.textContent).toContain('Something broke.');
      expect(query(element, 'period-opened')).toBeNull();
    });

    it('also offers to close the opened month after editing a transaction', async () => {
      // El movimiento 1 es del 2 de noviembre de 2026; la primera cuenta, de diciembre.
      firstActivityAfter(11);
      const { harness, element } = await open('/transactions/1/edit?month=2026-11');

      expect(query(element, 'early-date-note')?.textContent).toContain('Saving opens November 2026 so you can close it.');

      firstActivityAfter(11, 'pending');
      type(element, 'transaction-description', 'Mercado del mes');
      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastUpdate?.id).toBe(1);
      expect(query(element, 'period-opened')?.textContent).toContain('November 2026 is now open');
    });

    it('holds a single close panel and reopen dialog, from the list page', async () => {
      const { element } = await open('/transactions/new/expense');

      expect(element.querySelectorAll('dialog[data-testid="close-panel"]').length).toBe(1);
      expect(element.querySelectorAll('[data-testid="reopen-dialog"]').length).toBe(1);
      expect(query(element, 'transaction-panel')?.querySelector('app-period-overlays')).toBeNull();
    });
  });

  describe('a credit card expense', () => {
    // Reloj controlado que avanza solo: las esperas no dependen de la carga del equipo.
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    /** Espera el debounce del plan de cuotas (300 ms) y la respuesta del falso. */
    async function waitForPlan(harness: RouterTestingHarness): Promise<void> {
      await settle(harness);
      await vi.advanceTimersByTimeAsync(350);
      await settle(harness);
    }

    beforeEach(() => {
      fakes.accounts.accounts.push({
        id: 20,
        name: 'Visa',
        currency: 'COP',
        currentBalance: -300000,
        isActive: true,
        isCreditCard: true,
        availableCredit: 1700000,
        nextStatementDate: '2026-11-15',
      });
    });

    /** Gasto con la tarjeta, el monto y la categoría Mercado. */
    async function openCardExpense(amount = '300000') {
      const opened = await open('/transactions/new/expense');
      const { harness, element } = opened;
      type(element, 'transaction-amount', amount);
      choose(element, 'transaction-account', 'Visa', harness);
      choose(element, 'transaction-category', 'Mercado', harness);
      await settle(harness);

      return opened;
    }

    it('offers installments only with a credit card', async () => {
      const { harness, element } = await open('/transactions/new/expense');
      choose(element, 'transaction-account', 'Nequi', harness);
      await settle(harness);
      expect(query(element, 'installments')).toBeNull();

      choose(element, 'transaction-account', 'Visa', harness);
      await settle(harness);

      expect(query(element, 'installments')).toBeTruthy();
      for (const count of [1, 3, 6, 12, 24]) {
        expect(query(element, `installments-${count}`)).toBeTruthy();
      }
      expect(query(element, 'installments-1')?.getAttribute('aria-checked')).toBe('true');
      expect(query(element, 'installments-custom')).toBeTruthy();
    });

    it('does not offer installments in an income or a transfer', async () => {
      const { harness, element } = await open('/transactions/new/income');
      choose(element, 'transaction-account', 'Visa', harness);
      await settle(harness);

      expect(query(element, 'installments')).toBeNull();
    });

    it('asks the backend for the plan after the debounce and shows it', async () => {
      const { harness, element } = await openCardExpense();

      click(element, 'installments-3');
      await settle(harness);
      // Antes del debounce no se pide nada.
      expect(fakes.transactions.lastPreview).toBeNull();

      await waitForPlan(harness);

      expect(fakes.transactions.lastPreview).toEqual({
        fromAccountId: 20,
        amount: 300000,
        date: expect.stringMatching(/Z$/),
        installments: 3,
        annualInterestRate: null,
        categoryId: 1,
        isAdvance: false,
        financing: { rateKind: 'zero', rateSource: null, rateType: null, amortizationMethod: null, promotion: null },
      });
      expect(query(element, 'installments-plan')?.textContent).toContain('3 ×');
      expect(query(element, 'installments-plan')?.querySelectorAll('li')).toHaveLength(3);
      expect(query(element, 'installments-total')?.textContent).toContain('300,000');
    });

    it('describes a single installment', async () => {
      const { harness, element } = await openCardExpense();
      await waitForPlan(harness);

      expect(query(element, 'installments-plan')).toBeNull();
      expect(query(element, 'installments-single')?.textContent).toContain('A single installment of');
      expect(query(element, 'installments-single')?.textContent).toContain('on the November 2026 statement (closes Nov 15).');
    });

    it('accepts another number of installments from 1 to 48', async () => {
      const { harness, element } = await openCardExpense();

      type(element, 'installments-custom', '49');
      await settle(harness);
      expect(query(element, 'installments-error')?.textContent).toContain('between 1 and 48');

      type(element, 'installments-custom', '18');
      await waitForPlan(harness);

      expect(query(element, 'installments-error')).toBeNull();
      expect(fakes.transactions.lastPreview?.installments).toBe(18);
      expect(query(element, 'installments-12')?.getAttribute('aria-checked')).toBe('false');
    });

    it('requires a rate from 0 to 200 when the purchase has interest', async () => {
      const { harness, element } = await openCardExpense();
      click(element, 'installments-6');
      await settle(harness);

      click(element, 'with-interest');
      await settle(harness);
      expect(submitButton(element).disabled).toBe(true);

      type(element, 'transaction-interest-rate', '');
      await settle(harness);
      expect(query(element, 'interest-rate-error')?.textContent).toContain('Enter the effective annual rate');

      type(element, 'transaction-interest-rate', '250');
      await settle(harness);
      expect(query(element, 'interest-rate-error')?.textContent).toContain('between 0 and 200');

      type(element, 'transaction-interest-rate', '28,5');
      await waitForPlan(harness);

      expect(query(element, 'interest-rate-error')).toBeNull();
      expect(submitButton(element).disabled).toBe(false);
      expect(fakes.transactions.lastPreview?.annualInterestRate).toBe(28.5);
    });

    it('sends the installments and the rate when saving', async () => {
      const { harness, element } = await openCardExpense();
      click(element, 'installments-12');
      await settle(harness);
      click(element, 'with-interest');
      await settle(harness);
      type(element, 'transaction-interest-rate', '24');
      await settle(harness);

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastDraft).toMatchObject({
        type: 'expense',
        fromAccountId: 20,
        installments: 12,
        annualInterestRate: 24,
      });
    });

    it('asks to confirm «Record without interest» before saving installments without a rate (phase 06)', async () => {
      const { harness, element } = await openCardExpense();
      click(element, 'installments-3');
      await settle(harness);

      submit(element);
      await settle(harness);

      // No se asume en silencio que la compra a cuotas no tiene intereses.
      expect(fakes.transactions.lastDraft).toBeNull();
      const prompt = query(element, 'no-interest-prompt')!;
      expect(prompt.getAttribute('role')).toBe('alert');
      expect(prompt.textContent).toContain("You're about to record a purchase in 3 installments with no interest.");

      click(element, 'confirm-no-interest');
      await settle(harness);

      expect(fakes.transactions.lastDraft).toMatchObject({ installments: 3, annualInterestRate: null });
    });

    it('«Add the rate» chooses with interest and keeps the purchase unsaved until the rate is written (phase 06)', async () => {
      const { harness, element } = await openCardExpense();
      click(element, 'installments-3');
      await settle(harness);
      submit(element);
      await settle(harness);

      click(element, 'add-interest-rate');
      await settle(harness);

      expect(query(element, 'no-interest-prompt')).toBeNull();
      expect(query(element, 'with-interest')!.getAttribute('aria-pressed')).toBe('true');
      expect(query(element, 'transaction-interest-rate')).toBeTruthy();
      expect(fakes.transactions.lastDraft).toBeNull();
    });

    it('does not ask again when «Without interest» was chosen on purpose, nor for a single installment (phase 06)', async () => {
      const { harness, element } = await openCardExpense();
      submit(element);
      await settle(harness);
      expect(query(element, 'no-interest-prompt')).toBeNull();
      expect(fakes.transactions.lastDraft).toMatchObject({ installments: 1 });
    });

    it('shows the principal, the estimated interest and the projected total of the plan (phase 06)', async () => {
      fakes.transactions.previewResult = {
        installmentAmount: 112000,
        totalInterest: 36000,
        totalAmount: 336000,
        principal: 300000,
        estimatedInterest: 36000,
        projectedTotal: 336000,
        interestIsEstimated: true,
        withoutInterest: false,
        schedule: [
          { number: 1, year: 2026, month: 11, statementDate: '2026-11-15', principal: 100000, interest: 12000, amount: 112000 },
          { number: 2, year: 2026, month: 12, statementDate: '2026-12-15', principal: 100000, interest: 12000, amount: 112000 },
          { number: 3, year: 2027, month: 1, statementDate: '2027-01-15', principal: 100000, interest: 12000, amount: 112000 },
        ],
        budgetImpact: [],
      };
      const { harness, element } = await openCardExpense();
      click(element, 'installments-3');
      await waitForPlan(harness);

      expect(query(element, 'installments-principal')?.textContent).toContain('300,000');
      expect(query(element, 'installments-count')?.textContent?.trim()).toBe('3');
      expect(query(element, 'installments-interest')?.textContent).toContain('36,000');
      expect(query(element, 'installments-interest-estimated')?.textContent?.trim()).toBe('Estimated');
      expect(query(element, 'installments-total')?.textContent).toContain('336,000');
      expect(query(element, 'installments-estimate-note')?.textContent).toContain('The interest is an IncomeGuardian estimate');
    });

    it('says the plan has no interest when there is no rate (phase 06)', async () => {
      const { harness, element } = await openCardExpense();
      click(element, 'installments-3');
      await waitForPlan(harness);

      expect(query(element, 'installments-interest-estimated')).toBeNull();
      expect(query(element, 'installments-estimate-note')?.textContent).toContain('No rate: this plan includes no interest.');
    });

    it('drops the rate when going back to no interest', async () => {
      const { harness, element } = await openCardExpense();
      click(element, 'installments-3');
      await settle(harness);
      click(element, 'with-interest');
      await settle(harness);
      type(element, 'transaction-interest-rate', '24');
      click(element, 'without-interest');
      await settle(harness);

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastDraft).toMatchObject({ installments: 3, annualInterestRate: null });
    });

    it('shows the projected budget impact per due month without changing any limit', async () => {
      // Caso 1 y 2: límite 400.000; una cuota cabe y la otra lo excede.
      fakes.transactions.previewResult = {
        installmentAmount: 200000,
        totalInterest: 0,
        totalAmount: 400000,
        principal: 400000,
        estimatedInterest: 0,
        projectedTotal: 400000,
        interestIsEstimated: true,
        withoutInterest: true,
        schedule: [
          { number: 1, year: 2026, month: 11, statementDate: '2026-11-15', principal: 200000, interest: 0, amount: 200000 },
          { number: 2, year: 2026, month: 12, statementDate: '2026-12-15', principal: 200000, interest: 0, amount: 200000 },
        ],
        budgetImpact: [
          impact({ year: 2026, month: 12, dueDate: '2026-12-05', installmentNumber: 1, budgetAmount: 400000, currentSpent: 0, projectedSpent: 200000, projectedAvailable: 200000, percentUsed: 50, overrun: 0 }),
          impact({ year: 2027, month: 1, dueDate: '2027-01-05', installmentNumber: 2, budgetAmount: 400000, currentSpent: 250000, projectedSpent: 450000, projectedAvailable: -50000, percentUsed: 112.5, overrun: 50000 }),
        ],
      };
      const { harness, element } = await openCardExpense();
      click(element, 'installments-3');
      await waitForPlan(harness);

      const section = query(element, 'budget-impact')!;
      expect(section.textContent).toContain('Projected impact on the Mercado budget');
      expect(query(element, 'budget-impact-note')?.textContent).toContain('we never change any of your budget limits');
      expect(query(element, 'budget-adjustments')).toBeNull();

      const first = query(element, 'budget-impact-1')!;
      expect(first.textContent).toContain('Dec 2026');
      expect(first.querySelector('[data-testid="budget-impact-limit"]')?.textContent).toContain('400,000');
      expect(first.querySelector('[data-testid="budget-impact-projected"]')?.textContent).toContain('200,000');
      expect(first.querySelector('[data-testid="budget-impact-remaining"]')?.textContent).toContain('200,000');
      expect(first.querySelector('[data-testid="budget-impact-percent"]')?.textContent?.trim()).toBe('50 %');
      expect(first.querySelector('[data-testid="budget-impact-overrun"]')).toBeNull();

      const second = query(element, 'budget-impact-2')!;
      expect(second.querySelector('[data-testid="budget-impact-limit"]')?.textContent).toContain('400,000');
      expect(second.querySelector('[data-testid="budget-impact-projected"]')?.textContent).toContain('450,000');
      expect(second.querySelector('[data-testid="budget-impact-remaining"]')?.textContent).toContain('-');
      expect(second.querySelector('[data-testid="budget-impact-percent"]')?.textContent?.trim()).toBe('112.5 %');
      expect(second.querySelector('[data-testid="budget-impact-overrun"]')?.textContent).toContain('Would exceed the limit by COP\u00A050,000');
    });

    it('says when the category has no budget in a due month', async () => {
      fakes.transactions.previewResult = {
        installmentAmount: 100000,
        totalInterest: 0,
        totalAmount: 300000,
        principal: 300000,
        estimatedInterest: 0,
        projectedTotal: 300000,
        interestIsEstimated: true,
        withoutInterest: true,
        schedule: [{ number: 1, year: 2026, month: 11, statementDate: '2026-11-15', principal: 100000, interest: 0, amount: 100000 }],
        budgetImpact: [impact({ installmentNumber: 1, budgetAmount: null, projectedAvailable: null, percentUsed: null })],
      };
      const { harness, element } = await openCardExpense();
      click(element, 'installments-3');
      await waitForPlan(harness);

      const item = query(element, 'budget-impact-1')!;
      expect(item.querySelector('[data-testid="budget-impact-limit"]')?.textContent?.trim()).toBe('No budget');
      expect(item.querySelector('[data-testid="budget-impact-remaining"]')).toBeNull();
      expect(item.querySelector('[data-testid="budget-impact-percent"]')).toBeNull();
    });

    it('shows the first three months of the impact and expands to all of them', async () => {
      fakes.transactions.previewResult = {
        installmentAmount: 100000,
        totalInterest: 0,
        totalAmount: 500000,
        principal: 500000,
        estimatedInterest: 0,
        projectedTotal: 500000,
        interestIsEstimated: true,
        withoutInterest: true,
        schedule: [{ number: 1, year: 2026, month: 11, statementDate: '2026-11-15', principal: 100000, interest: 0, amount: 100000 }],
        budgetImpact: [1, 2, 3, 4, 5].map((number) => impact({ installmentNumber: number, month: number })),
      };
      const { harness, element } = await openCardExpense();
      click(element, 'installments-3');
      await waitForPlan(harness);

      expect(query(element, 'budget-impact-3')).not.toBeNull();
      expect(query(element, 'budget-impact-4')).toBeNull();
      const toggle = query(element, 'budget-impact-toggle')!;
      expect(toggle.textContent?.trim()).toBe('Show all 5 months');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');

      click(element, 'budget-impact-toggle');
      await settle(harness);

      expect(query(element, 'budget-impact-5')).not.toBeNull();
      expect(query(element, 'budget-impact-toggle')?.textContent?.trim()).toBe('Show less');
    });

    it('writes the first statement of the plan with the month in words', async () => {
      const { harness, element } = await openCardExpense();
      click(element, 'installments-3');
      await waitForPlan(harness);

      const summary = query(element, 'installments-interest')!.closest('dl')!.textContent ?? '';
      expect(summary).toContain('First installment on the statement of');
      expect(summary).toContain('Nov 15, 2026');
    });

    it('says how much is owed on the card instead of its balance', async () => {
      const { element } = await openCardExpense();

      expect(query(element, 'account-balance')?.textContent?.trim()).toBe('You owe on this card: COP\u00A0300,000');
    });

    it('says when the card has a credit balance', async () => {
      fakes.accounts.accounts = fakes.accounts.accounts.map((account) =>
        account.id === 20 ? { ...account, currentBalance: 50000 } : account,
      );
      const { element } = await openCardExpense();

      expect(query(element, 'account-balance')?.textContent?.trim()).toBe('Credit balance on this card: COP\u00A050,000');
    });

    it('keeps the current balance for a standard account', async () => {
      const { harness, element } = await open('/transactions/new/expense');
      choose(element, 'transaction-account', 'Nequi', harness);
      await settle(harness);

      expect(query(element, 'account-balance')?.textContent?.trim()).toBe('Current balance: COP\u00A085,000');
    });

    it('says how much is owed on the card in Spanish', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { harness, element } = await open('/transactions/new/expense');
      choose(element, 'transaction-account', 'Visa', harness);
      await settle(harness);

      expect(query(element, 'account-balance')?.textContent).toContain('Debes en la tarjeta:');
      expect(query(element, 'account-balance')?.textContent).toContain('300.000');
    });

    it('shows the available credit before and after the purchase', async () => {
      const { element } = await openCardExpense('2000000');
      const credit = query(element, 'credit-after')!.textContent ?? '';

      expect(credit).toContain('Available credit on Visa');
      expect(credit).toContain('1,700,000');
      expect(credit).toContain('-');
      expect(credit).toContain('300,000');
      // Ya no se puede guardar por encima del cupo: lo dice el error del monto.
      expect(credit).not.toContain('You can still save it');
      expect(query(element, 'amount-error')?.textContent).toContain(
        'The amount is more than the card limit. You have COP\u00A01,700,000 of credit available.',
      );
      expect(submitButton(element).disabled).toBe(true);
    });

    it('shows a closed installment month with the button to reopen it', async () => {
      const { harness, element } = await openCardExpense();
      click(element, 'installments-3');
      await settle(harness);
      const [year, month] = dateValue(element).split('-').map(Number);
      const later = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
      fakes.transactions.failWith = new TransactionError('Closed.', TransactionErrorCode.PeriodClosed, later);
      // Fase 06: a varias cuotas sin tasa se elige a propósito «Sin interés».
      click(element, 'without-interest');

      submit(element);
      await settle(harness);

      expect(query(element, 'installment-month-closed')?.textContent).toContain('which is closed');
      expect(query(element, 'installment-month-closed')?.querySelector('[data-testid="reopen-period"]')).toBeTruthy();
      expect(query(element, 'locked-date-note')).toBeNull();
      expect(query(element, 'form-error')).toBeNull();

      click(element, 'installments-1');
      await settle(harness);
      expect(query(element, 'installment-month-closed')).toBeNull();
    });

    it('locks the date when PERIOD_CLOSED brings the month of the date', async () => {
      const { harness, element } = await openCardExpense();
      const [year, month] = dateValue(element).split('-').map(Number);
      fakes.transactions.failWith = new TransactionError('Closed.', TransactionErrorCode.PeriodClosed, { year, month });

      submit(element);
      await settle(harness);

      expect(query(element, 'installment-month-closed')).toBeNull();
      expect(query(element, 'locked-date-note')?.textContent).toContain('is closed');
    });

    it('shows the installment errors of the backend beside the installments', async () => {
      const { harness, element } = await openCardExpense();
      fakes.transactions.failWith = new TransactionError('Out', TransactionErrorCode.InstallmentsOutOfRange);

      submit(element);
      await settle(harness);

      expect(query(element, 'installments-error')).toBeTruthy();
      expect(query(element, 'form-error')).toBeNull();
    });

    describe('financing terms (phase 07)', () => {
      /** La consulta de la tasa de referencia espera 200 ms y el plan 300 ms más. */
      async function waitForReferenceAndPlan(harness: RouterTestingHarness): Promise<void> {
        await settle(harness);
        await vi.advanceTimersByTimeAsync(250);
        await settle(harness);
        await waitForPlan(harness);
      }

      it('proposes the card reference rate of the purchase day and records it as such', async () => {
        fakes.referenceRates.result = { annualRate: 28.5, defaultAmortizationMethod: 'constantPrincipal' };
        const { harness, element } = await openCardExpense();
        click(element, 'installments-3');
        await waitForReferenceAndPlan(harness);

        expect(fakes.referenceRates.requests.at(-1)).toEqual({ cardId: 20, day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
        expect(query(element, 'rate-reference')?.getAttribute('aria-pressed')).toBe('true');
        expect((query(element, 'transaction-interest-rate') as HTMLInputElement).value).toBe('28.5');
        expect(query(element, 'reference-rate')?.textContent).toContain('28.5');
        // Sin elegir método se usa el de la tarjeta, y no se envía.
        expect(query(element, 'method-constantPrincipal')?.getAttribute('aria-pressed')).toBe('true');
        expect(fakes.transactions.lastPreview?.financing).toMatchObject({ rateKind: 'known', rateSource: 'cardReference' });

        submit(element);
        await settle(harness);

        expect(fakes.transactions.lastDraft).toMatchObject({
          installments: 3,
          annualInterestRate: 28.5,
          financing: { rateKind: 'known', rateSource: 'cardReference', amortizationMethod: null, promotion: null },
        });
      });

      it('records an edited reference rate as a manual rate and the method the person chose', async () => {
        fakes.referenceRates.result = { annualRate: 28.5, defaultAmortizationMethod: 'fixedPayment' };
        const { harness, element } = await openCardExpense();
        click(element, 'installments-3');
        await waitForReferenceAndPlan(harness);

        type(element, 'transaction-interest-rate', '30');
        click(element, 'method-constantPrincipal');
        await settle(harness);
        submit(element);
        await settle(harness);

        expect(fakes.transactions.lastDraft).toMatchObject({
          annualInterestRate: 30,
          financing: { rateKind: 'known', rateSource: 'manual', amortizationMethod: 'constantPrincipal' },
        });
      });

      it('records an unknown rate without a rate and without asking about no interest', async () => {
        const { harness, element } = await openCardExpense();
        click(element, 'installments-3');
        await settle(harness);
        click(element, 'rate-unknown');
        await settle(harness);

        expect(query(element, 'transaction-interest-rate')).toBeNull();
        submit(element);
        await settle(harness);

        expect(query(element, 'no-interest-prompt')).toBeNull();
        expect(fakes.transactions.lastDraft).toMatchObject({
          installments: 3,
          annualInterestRate: null,
          financing: { rateKind: 'unknown', rateSource: null },
        });
      });

      it('says the card has no reference rate and does not save the option without a rate', async () => {
        const { harness, element } = await openCardExpense();
        click(element, 'installments-3');
        await settle(harness);
        click(element, 'rate-reference');
        await settle(harness);
        await vi.advanceTimersByTimeAsync(250);
        await settle(harness);
        expect(query(element, 'reference-missing')?.textContent).toContain('no reference rate');
        // Sin tasa escrita, «Tasa de la tarjeta» no deja guardar.
        submit(element);
        await settle(harness);
        expect(fakes.transactions.lastDraft).toBeNull();
      });

      it('lets the no-interest prompt record the rate as unknown', async () => {
        const { harness, element } = await openCardExpense();
        click(element, 'installments-3');
        await settle(harness);
        submit(element);
        await settle(harness);
        click(element, 'confirm-unknown-rate');
        await settle(harness);

        expect(fakes.transactions.lastDraft).toMatchObject({ annualInterestRate: null, financing: { rateKind: 'unknown' } });
      });

      it('records a confirmed no-interest purchase as zero, not unknown', async () => {
        const { harness, element } = await openCardExpense();
        click(element, 'installments-3');
        await settle(harness);
        submit(element);
        await settle(harness);
        click(element, 'confirm-no-interest');
        await settle(harness);

        expect(fakes.transactions.lastDraft).toMatchObject({ annualInterestRate: null, financing: { rateKind: 'zero' } });
      });

      it('validates the installments of a promotion before saving it', async () => {
        const { harness, element } = await openCardExpense();
        click(element, 'installments-3');
        await settle(harness);
        click(element, 'promotion-interestFreeInstallments');
        await settle(harness);
        type(element, 'promotion-installments', '3');
        await settle(harness);
        submit(element);
        await settle(harness);

        expect(query(element, 'promotion-error')?.textContent).toContain('between 1 and 2');
        expect(fakes.transactions.lastDraft).toBeNull();

        type(element, 'promotion-installments', '2');
        click(element, 'with-interest');
        await settle(harness);
        type(element, 'transaction-interest-rate', '24');
        await settle(harness);
        submit(element);
        await settle(harness);

        expect(fakes.transactions.lastDraft).toMatchObject({
          financing: { rateKind: 'known', promotion: { kind: 'interestFreeInstallments', installments: 2 } },
        });
      });

      it('warns that the plan is incomplete when an installment has an unknown rate', async () => {
        fakes.transactions.previewResult = {
          installmentAmount: 100000,
          totalInterest: 0,
          totalAmount: 300000,
          principal: 300000,
          estimatedInterest: 0,
          projectedTotal: 300000,
          interestIsEstimated: false,
          withoutInterest: false,
          projectionIncomplete: true,
          referenceAnnualRate: null,
          financing: null,
          schedule: [
            { number: 1, year: 2026, month: 11, statementDate: '2026-11-15', principal: 100000, interest: 0, amount: 100000, annualRate: null, rateUnknown: true },
            { number: 2, year: 2026, month: 12, statementDate: '2026-12-15', principal: 100000, interest: 0, amount: 100000, annualRate: null, rateUnknown: true },
            { number: 3, year: 2027, month: 1, statementDate: '2027-01-15', principal: 100000, interest: 0, amount: 100000, annualRate: null, rateUnknown: true },
          ],
          budgetImpact: [],
        };
        const { harness, element } = await openCardExpense();
        click(element, 'installments-3');
        await settle(harness);
        click(element, 'rate-unknown');
        await waitForPlan(harness);

        expect(query(element, 'installments-incomplete')?.textContent).toContain('Incomplete projection');
        expect(query(element, 'installments-estimate-note')).toBeNull();
        expect(element.querySelectorAll('[data-testid="installment-rate-unknown"]')).toHaveLength(3);
        // Sin ninguna cuota con tasa conocida no se muestra $ 0, que parecería asumir 0 %.
        expect(query(element, 'installments-interest-not-projected')?.textContent).toContain('Not projected');
        expect(query(element, 'installments-interest-estimated')).toBeNull();
        expect(query(element, 'installments-total-partial')).toBeTruthy();
        expect(query(element, 'installments-plan-uniform')?.textContent).toContain('3 ×');
      });

      it('shows the range of installment values when they differ (constant principal)', async () => {
        fakes.transactions.previewResult = {
          installmentAmount: 126525.34,
          totalInterest: 50000,
          totalAmount: 350000,
          principal: 300000,
          estimatedInterest: 50000,
          projectedTotal: 350000,
          interestIsEstimated: true,
          withoutInterest: false,
          projectionIncomplete: false,
          referenceAnnualRate: 30,
          financing: null,
          schedule: [
            { number: 1, year: 2026, month: 11, statementDate: '2026-11-15', principal: 100000, interest: 6631.34, amount: 106631.34, annualRate: 30, rateUnknown: false },
            { number: 2, year: 2026, month: 12, statementDate: '2026-12-15', principal: 100000, interest: 4420.89, amount: 104420.89, annualRate: 30, rateUnknown: false },
            { number: 3, year: 2027, month: 1, statementDate: '2027-01-15', principal: 100000, interest: 2210.45, amount: 102210.45, annualRate: 30, rateUnknown: false },
          ],
          budgetImpact: [],
        };
        const { harness, element } = await openCardExpense();
        click(element, 'installments-3');
        await waitForPlan(harness);

        const range = query(element, 'installments-plan-range')?.textContent ?? '';
        expect(range).toContain('3 installments from');
        expect(range).toContain('102,210.45');
        expect(range).toContain('106,631.34');
        expect(query(element, 'installments-plan-uniform')).toBeNull();
        expect(query(element, 'installments-interest-not-projected')).toBeNull();
      });

      it('does not edit an existing card debt and points to the card financing', async () => {
        fakes.transactions.transactions.push(transaction(78, 'expense', 300000, { fromAccountId: 20, installments: 3, isPreexistingDebt: true }));
        const { element } = await open('/transactions/78/edit?month=2026-11');

        expect(query(element, 'edit-preexisting-debt')?.textContent).toContain('a debt the card already had');
        expect(query(element, 'edit-open-financing')?.getAttribute('href')).toBe('/accounts/20/financing');
        expect(query(element, 'transaction-amount')).toBeNull();
      });

      it('does not edit a card payment that funds prepayments and points to that card financing', async () => {
        fakes.transactions.transactions.push(
          transaction(79, 'transfer', 600000, { fromAccountId: 10, toAccountId: 20, canModify: false, hasPrepayments: true }),
        );
        const { element } = await open('/transactions/79/edit?month=2026-11');

        expect(query(element, 'edit-has-prepayments')?.textContent).toContain('recorded prepayments');
        expect(query(element, 'edit-prepayments-financing')?.getAttribute('href')).toBe('/accounts/20/financing');
        expect(query(element, 'transaction-amount')).toBeNull();
      });

      it('keeps the unknown rate of a stored purchase when editing it', async () => {
        fakes.transactions.transactions.push(
          transaction(77, 'expense', 300000, {
            fromAccountId: 20,
            installments: 3,
            financing: {
              rateKind: 'unknown',
              rateSource: null,
              rateType: null,
              amortizationMethod: 'constantPrincipal',
              promotion: null,
              promotionInstallments: null,
              promotionAnnualRate: null,
              projectionIncomplete: true,
              scheduleStatus: 'confirmed',
            },
          }),
        );
        const { harness, element } = await open('/transactions/77/edit?month=2026-11');
        await settle(harness);

        expect(query(element, 'rate-unknown')?.getAttribute('aria-pressed')).toBe('true');
        expect(query(element, 'method-constantPrincipal')?.getAttribute('aria-pressed')).toBe('true');
      });
    });
  });

  describe('a card advance', () => {
    // Reloj controlado que avanza solo: las esperas no dependen de la carga del equipo.
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    /** Espera el debounce del plan de cuotas (300 ms) y la respuesta del falso. */
    async function waitForPlan(harness: RouterTestingHarness): Promise<void> {
      await settle(harness);
      await vi.advanceTimersByTimeAsync(350);
      await settle(harness);
    }

    beforeEach(() => {
      fakes.accounts.accounts.push(
        {
          id: 20,
          name: 'Visa',
          currency: 'COP',
          currentBalance: -300000,
          isActive: true,
          isCreditCard: true,
          availableCredit: 1700000,
          nextStatementDate: '2026-11-15',
        },
        {
          id: 21,
          name: 'Mastercard',
          currency: 'COP',
          currentBalance: 0,
          isActive: true,
          isCreditCard: true,
          availableCredit: 500000,
          nextStatementDate: '2026-11-20',
        },
      );
      fakes.categories.categories.push(
        { id: 6, name: 'Avance', type: 'transfer', isActive: true, code: 'CARD_ADVANCE' },
        { id: 7, name: 'Pago tarjeta', type: 'transfer', isActive: true, code: 'CARD_PAYMENT' },
      );
    });

    function fieldText(element: HTMLElement, testId: string): string {
      return query(element, testId)!.textContent!.replace(/\s+/g, ' ').trim();
    }

    /** Transferencia nueva por ese monto entre esas dos cuentas. */
    async function openTransfer(from: string, to: string, amount = '600000') {
      const opened = await open('/transactions/new/transfer');
      const { harness, element } = opened;
      type(element, 'transaction-amount', amount);
      choose(element, 'transaction-from', from, harness);
      await settle(harness);
      choose(element, 'transaction-to', to, harness);
      await settle(harness);

      return opened;
    }

    /** Avance de la Visa a Bancolombia. */
    function openAdvance(amount = '600000') {
      return openTransfer('Visa', 'Bancolombia', amount);
    }

    it('turns a transfer from a card to a regular account into an advance', async () => {
      const { element } = await openAdvance();

      expect(fieldText(element, 'installments')).toContain('Cash advance');
      expect(fieldText(element, 'installments')).toContain('You take money out of the card and pay it on its statements');
      expect(query(element, 'installments-1')?.getAttribute('aria-checked')).toBe('true');
      expect(query(element, 'installments-6')).toBeTruthy();
      expect(query<HTMLInputElement>(element, 'transaction-advance-fee')!.value).toBe('');
      expect(element.textContent).toContain('Bank fee');
      expect(submitButton(element).textContent?.trim()).toBe('Save advance');
    });

    it('is not an advance between two cards', async () => {
      const cards = await openTransfer('Visa', 'Mastercard');

      expect(query(cards.element, 'installments')).toBeNull();
      expect(query(cards.element, 'transaction-advance-fee')).toBeNull();
      expect(query(cards.element, 'credit-after')).toBeNull();
      expect(submitButton(cards.element).textContent).not.toContain('advance');
    });

    it('is not an advance between regular accounts', async () => {
      const banks = await openTransfer('Bancolombia', 'Nequi');

      expect(query(banks.element, 'installments')).toBeNull();
      expect(query(banks.element, 'transaction-advance-fee')).toBeNull();
    });

    it('proposes the card advance category', async () => {
      const { element } = await openAdvance();

      expect(fieldText(element, 'transaction-category')).toContain('Card advance');
    });

    it('follows the route: card payment towards a card, advance from a card to an account', async () => {
      const { harness, element } = await openAdvance();

      // De tarjeta a tarjeta el backend exige la categoría de pago de tarjeta.
      choose(element, 'transaction-to', 'Mastercard', harness);
      await settle(harness);

      expect(fieldText(element, 'transaction-category')).toContain('Card payment');
      expect(optionLabels(element, 'transaction-category', harness)).toEqual(['Card payment']);

      choose(element, 'transaction-to', 'Bancolombia', harness);
      await settle(harness);

      expect(fieldText(element, 'transaction-category')).toContain('Card advance');
      expect(optionLabels(element, 'transaction-category', harness)).toEqual(['Card advance']);
    });

    it('drops the system category and hides it when the transfer is between regular accounts', async () => {
      const { harness, element } = await openAdvance();

      choose(element, 'transaction-from', 'Nequi', harness);
      await settle(harness);

      expect(fieldText(element, 'transaction-category')).not.toContain('Card advance');
      const labels = optionLabels(element, 'transaction-category', harness);
      expect(labels).toContain('Ahorro');
      expect(labels).not.toContain('Card advance');
      expect(labels).not.toContain('Card payment');
    });

    it('replaces a category chosen by the person with the one the route requires', async () => {
      const { harness, element } = await open('/transactions/new/transfer');
      choose(element, 'transaction-category', 'Ahorro', harness);
      choose(element, 'transaction-from', 'Visa', harness);
      await settle(harness);
      choose(element, 'transaction-to', 'Bancolombia', harness);
      await settle(harness);

      expect(fieldText(element, 'transaction-category')).toContain('Card advance');
    });

    it.each(['missing', 'inactive'])('review: drops a stale advance category when the payment category is %s', async (state) => {
      fakes.categories.categories = fakes.categories.categories.filter((category) => category.code !== 'CARD_PAYMENT');
      if (state === 'inactive') {
        fakes.categories.categories.push({
          id: 7, name: 'Pago tarjeta', type: 'transfer', isActive: false, code: 'CARD_PAYMENT',
        });
      }
      const { harness, element } = await openAdvance();
      expect(fieldText(element, 'transaction-category')).toContain('Card advance');

      choose(element, 'transaction-to', 'Mastercard', harness);
      await settle(harness);
      expect(query(element, 'transaction-category')).toBeNull();
      // Fase 03: no se envía la categoría de avance; el backend crea y asigna la de pago de tarjeta.
      expect(query(element, 'auto-category')?.textContent).toContain('Card payment');

      type(element, 'transaction-amount', '1000');
      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastDraft).toMatchObject({ type: 'transfer', categoryId: null });
    });

    it('review: drops a user category when the advance category is missing', async () => {
      fakes.categories.categories = fakes.categories.categories.filter((category) => category.code !== 'CARD_ADVANCE');
      const { harness, element } = await open('/transactions/new/transfer');
      type(element, 'transaction-amount', '600000');
      choose(element, 'transaction-category', 'Ahorro', harness);
      choose(element, 'transaction-from', 'Visa', harness);
      await settle(harness);
      choose(element, 'transaction-to', 'Bancolombia', harness);
      await settle(harness);
      expect(query(element, 'transaction-category')).toBeNull();
      expect(query(element, 'auto-category')?.textContent).toContain('Card advance');

      submit(element);
      await settle(harness);

      // La categoría del usuario no se envía: el backend asigna la de avance.
      expect(fakes.transactions.lastDraft).toMatchObject({ type: 'transfer', categoryId: null });
    });

    it('review: previews and saves interest on a one-installment advance', async () => {
      const { harness, element } = await openAdvance();
      click(element, 'with-interest');
      await settle(harness);
      type(element, 'transaction-interest-rate', '24,5');
      await waitForPlan(harness);

      expect(fakes.transactions.lastPreview).toMatchObject({
        installments: 1, annualInterestRate: 24.5, isAdvance: true,
      });
      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastDraft).toMatchObject({
        type: 'transfer', installments: 1, annualInterestRate: 24.5,
      });
    });

    it.each(['', '201'])('review: blocks a one-installment advance with an invalid interest rate "%s"', async (rate) => {
      const { harness, element } = await openAdvance();
      click(element, 'with-interest');
      await settle(harness);
      type(element, 'transaction-interest-rate', rate);
      await settle(harness);

      submit(element);
      await settle(harness);

      expect(submitButton(element).disabled).toBe(true);
      expect(fakes.transactions.lastDraft).toBeNull();
    });

    it('offers the interest rate on a one-installment advance and previews it as an advance', async () => {
      const { harness, element } = await openAdvance();

      expect(query(element, 'with-interest')).toBeTruthy();

      await waitForPlan(harness);

      expect(fakes.transactions.lastPreview).toMatchObject({ installments: 1, isAdvance: true });
    });

    it('asks for the plan without a category', async () => {
      const { harness, element } = await openAdvance();
      click(element, 'installments-3');
      await waitForPlan(harness);

      expect(fakes.transactions.lastPreview).toEqual({
        fromAccountId: 20,
        amount: 600000,
        date: expect.stringMatching(/Z$/),
        installments: 3,
        annualInterestRate: null,
        categoryId: null,
        isAdvance: true,
        financing: { rateKind: 'zero', rateSource: null, rateType: null, amortizationMethod: null, promotion: null },
      });
      expect(query(element, 'installments-plan')?.querySelectorAll('li')).toHaveLength(3);
    });

    it('validates the fee as an amount and leaves it optional', async () => {
      const { harness, element } = await openAdvance();

      // El signo menos ya no se deja escribir: «-5» queda en «5».
      type(element, 'transaction-advance-fee', '-5');
      await settle(harness);
      expect(query<HTMLInputElement>(element, 'transaction-advance-fee')!.value).toBe('5');
      expect(query(element, 'advance-fee-error')).toBeNull();

      type(element, 'transaction-advance-fee', '0');
      await settle(harness);

      expect(fieldText(element, 'advance-fee-error')).toBe('The fee must be greater than zero with up to 2 decimals.');
      expect(query(element, 'transaction-advance-fee')?.getAttribute('aria-invalid')).toBe('true');

      submit(element);
      await settle(harness);
      expect(fakes.transactions.lastDraft).toBeNull();

      type(element, 'transaction-advance-fee', '');
      await settle(harness);

      expect(query(element, 'advance-fee-error')).toBeNull();
    });

    it('adds the fee to the total of the plan', async () => {
      const { harness, element } = await openAdvance();
      click(element, 'installments-3');
      await waitForPlan(harness);

      expect(query(element, 'advance-total')).toBeNull();

      type(element, 'transaction-advance-fee', '15000');
      await settle(harness);

      expect(query(element, 'advance-fee-amount')?.textContent).toContain('15,000');
      expect(query(element, 'advance-total-amount')?.textContent).toContain('615,000');
      expect(query(element, 'advance-total')?.textContent).toContain(
        'The fee and the interest count as spending in Bank fees; the advance does not.',
      );
    });

    it('takes the amount and the fee from the available credit', async () => {
      const { harness, element } = await openAdvance();
      type(element, 'transaction-advance-fee', '15000');
      await settle(harness);

      const credit = fieldText(element, 'credit-after');
      expect(credit).toContain('Available credit on Visa');
      expect(credit).toContain('1,700,000');
      expect(credit).toContain('After this advance');
      expect(credit).toContain('1,085,000');
    });

    it('warns when the advance and its fee go over the limit', async () => {
      const { harness, element } = await openAdvance('1690000');
      type(element, 'transaction-advance-fee', '20000');
      await settle(harness);

      // 1.690.000 + 20.000 de comisión supera los 1.700.000 de cupo.
      expect(fieldText(element, 'credit-after')).not.toContain('You can still save it');
      expect(query(element, 'amount-error')?.textContent).toContain(
        'The amount is more than the card limit. You have COP\u00A01,700,000 of credit available.',
      );
      expect(submitButton(element).disabled).toBe(true);
    });

    it('lets an advance that fits the limit with its fee be saved', async () => {
      const { harness, element } = await openAdvance('1680000');
      type(element, 'transaction-advance-fee', '20000');
      await settle(harness);

      // Exactamente el cupo disponible: alcanza.
      expect(query(element, 'amount-error')).toBeNull();
      expect(submitButton(element).disabled).toBe(false);
    });

    it('names the installments in the submit button', async () => {
      const { harness, element } = await openAdvance();
      click(element, 'installments-6');
      await settle(harness);

      expect(submitButton(element).textContent?.trim()).toBe('Save advance in 6 installments');
    });

    it('sends the installments, the rate and the fee when saving', async () => {
      const { harness, element } = await openAdvance();
      click(element, 'installments-6');
      await settle(harness);
      click(element, 'with-interest');
      await settle(harness);
      type(element, 'transaction-interest-rate', '24,5');
      type(element, 'transaction-advance-fee', '15000');
      await settle(harness);

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastDraft).toMatchObject({
        type: 'transfer',
        amount: 600000,
        fromAccountId: 20,
        toAccountId: 2,
        categoryId: 6,
        installments: 6,
        annualInterestRate: 24.5,
        advanceFee: 15000,
      });
    });

    it('sends a one-installment advance without fee', async () => {
      const { harness, element } = await openAdvance();

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastDraft).toMatchObject({ installments: 1, annualInterestRate: null, advanceFee: null });
    });

    it('drops the installments and the fee when the transfer stops being an advance', async () => {
      const { harness, element } = await openAdvance();
      click(element, 'installments-6');
      await settle(harness);
      type(element, 'transaction-advance-fee', '15000');
      await settle(harness);

      choose(element, 'transaction-to', 'Mastercard', harness);
      await settle(harness);
      // De tarjeta a tarjeta la categoría pasa sola a la de pago de tarjeta.
      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastDraft).toMatchObject({
        type: 'transfer',
        fromAccountId: 20,
        toAccountId: 21,
        categoryId: 7,
        installments: 1,
        annualInterestRate: null,
        advanceFee: null,
      });
    });

    it('sends a transfer between regular accounts with one installment and no fee', async () => {
      const { harness, element } = await openTransfer('Bancolombia', 'Nequi');
      choose(element, 'transaction-category', 'Ahorro', harness);
      await settle(harness);

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastDraft).toMatchObject({ installments: 1, annualInterestRate: null, advanceFee: null });
    });

    it('speaks of the advance in Spanish', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { harness, element } = await openAdvance();

      expect(fieldText(element, 'installments')).toContain('Avance');
      expect(fieldText(element, 'installments')).toContain('Comisión del banco');
      expect(fieldText(element, 'transaction-category')).toContain('Avance de tarjeta');
      expect(submitButton(element).textContent?.trim()).toBe('Guardar avance');

      click(element, 'installments-6');
      await settle(harness);

      expect(submitButton(element).textContent?.trim()).toBe('Guardar avance a 6 cuotas');
    });

    it.each([
      [TransactionErrorCode.AdvanceFeeInvalid, 'The fee must be greater than zero with up to 2 decimals.'],
      [TransactionErrorCode.AdvanceFeeNotAllowed, 'A fee only applies to cash advances: from a credit card to a regular account.'],
    ])('shows %s from the backend under the fee', async (code, message) => {
      const { harness, element } = await openAdvance();
      type(element, 'transaction-advance-fee', '15000');
      await settle(harness);
      fakes.transactions.failWith = new TransactionError('Backend message.', code);

      submit(element);
      await settle(harness);

      expect(fieldText(element, 'advance-fee-error')).toBe(message);

      type(element, 'transaction-advance-fee', '16000');
      await settle(harness);

      expect(query(element, 'advance-fee-error')).toBeNull();
    });

    it('does not put a fee error under a field that is not there', async () => {
      const { harness, element } = await openTransfer('Bancolombia', 'Nequi');
      choose(element, 'transaction-category', 'Ahorro', harness);
      await settle(harness);
      fakes.transactions.failWith = new TransactionError('Backend message.', TransactionErrorCode.AdvanceFeeNotAllowed);

      submit(element);
      await settle(harness);

      expect(query(element, 'advance-fee-error')).toBeNull();
      expect(TestBed.inject(Router).url).toBe('/transactions/new/transfer');
    });

    describe('editing', () => {
      /** Reemplaza o agrega un movimiento en el falso. */
      function store(item: Transaction): void {
        fakes.transactions.transactions = [item, ...fakes.transactions.transactions.filter((other) => other.id !== item.id)];
      }

      const advance = (changes: Partial<Transaction> = {}) =>
        transaction(50, 'transfer', 600000, {
          fromAccountId: 20,
          toAccountId: 2,
          categoryId: 4,
          isCardAdvance: true,
          installments: 6,
          annualInterestRate: 24.5,
          advanceFee: 15000,
          feeTransactionId: 51,
          ...changes,
        });

      it('fills the installments, the rate and the fee, and moves it to the advance category', async () => {
        store(advance());
        const { element } = await open('/transactions/50/edit');

        expect(query(element, 'installments-6')?.getAttribute('aria-checked')).toBe('true');
        expect(query(element, 'with-interest')?.getAttribute('aria-pressed')).toBe('true');
        expect(query<HTMLInputElement>(element, 'transaction-interest-rate')!.value).toBe('24.5');
        expect(query<HTMLInputElement>(element, 'transaction-advance-fee')!.value).toBe('15,000');
        // El backend exige la categoría de avance: un avance antiguo con otra pasa a esa.
        expect(fieldText(element, 'transaction-category')).toContain('Card advance');
        expect(submitButton(element).textContent?.trim()).toBe('Save changes');
      });

      it('saves the advance with its installments and fee', async () => {
        store(advance());
        const { harness, element } = await open('/transactions/50/edit');

        type(element, 'transaction-advance-fee', '18000');
        await settle(harness);
        submit(element);
        await settle(harness);

        expect(fakes.transactions.lastUpdate).toMatchObject({
          id: 50,
          draft: { type: 'transfer', fromAccountId: 20, toAccountId: 2, categoryId: 6, installments: 6, annualInterestRate: 24.5, advanceFee: 18000 },
        });
      });

      it('removes the fee when it is cleared', async () => {
        store(advance());
        const { harness, element } = await open('/transactions/50/edit');

        type(element, 'transaction-advance-fee', '');
        await settle(harness);
        submit(element);
        await settle(harness);

        expect(fakes.transactions.lastUpdate?.draft).toMatchObject({ advanceFee: null });
      });

      it('fills an advance without fee', async () => {
        store(advance({ advanceFee: null, feeTransactionId: null, installments: 1, annualInterestRate: null }));
        const { element } = await open('/transactions/50/edit');

        expect(query<HTMLInputElement>(element, 'transaction-advance-fee')!.value).toBe('');
        expect(query(element, 'installments-1')?.getAttribute('aria-checked')).toBe('true');
      });

      it('sends the fee of an advance to be changed from the advance', async () => {
        store(transaction(51, 'expense', 15000, { fromAccountId: 20, categoryId: 1, canModify: false, parentTransactionId: 50 }));
        const { element } = await open('/transactions/51/edit?month=2026-11');

        expect(fieldText(element, 'edit-managed')).toContain(
          'This fee is part of a cash advance: change or delete it from the advance.',
        );
        expect(query(element, 'edit-open-advance')?.getAttribute('href')).toBe('/transactions/50/edit?month=2026-11');
        expect(fieldText(element, 'edit-open-advance')).toBe('Open advance');
        expect(query(element, 'edit-locked')).toBeNull();
        expect(element.querySelector('[data-testid="transaction-panel"] form')).toBeNull();
      });

      it('keeps the locked note for a locked transaction without a parent', async () => {
        store(transaction(52, 'expense', 15000, { fromAccountId: 2, categoryId: 1, canModify: false }));
        const { element } = await open('/transactions/52/edit');

        expect(query(element, 'edit-locked')).toBeTruthy();
        expect(query(element, 'edit-managed')).toBeNull();
      });
    });
  });

  describe('paying a card from its statement', () => {
    const PAY_URL = '/transactions/new/transfer?payCard=20&statement=2026-10&due=150000';

    beforeEach(() => {
      fakes.accounts.accounts.push(
        {
          id: 20,
          name: 'Visa',
          currency: 'COP',
          currentBalance: -300000,
          isActive: true,
          isCreditCard: true,
          availableCredit: 1700000,
          nextStatementDate: '2026-11-15',
        },
        {
          id: 21,
          name: 'Amex',
          currency: 'USD',
          currentBalance: -200,
          isActive: true,
          isCreditCard: true,
          availableCredit: null,
          nextStatementDate: '2026-11-20',
        },
      );
      fakes.categories.categories.push({ id: 7, name: 'Pago tarjeta', type: 'transfer', isActive: true, code: 'CARD_PAYMENT' });
    });

    function amount(element: HTMLElement): string {
      return query<HTMLInputElement>(element, 'transaction-amount')!.value;
    }

    it('fixes the card as destination, picks the card payment category and names the statement', async () => {
      const { element } = await open(PAY_URL);

      expect(element.querySelector('#transaction-panel-title')?.textContent).toContain('Pay Visa');
      expect(element.querySelector('#transaction-panel-title + p')?.textContent).toContain('October 2026 statement');
      expect(query(element, 'transaction-to')?.textContent).toContain('Visa');
      expect(query(element, 'transaction-category')?.textContent).toContain('Card payment');
      expect(query<HTMLTextAreaElement>(element, 'transaction-description')!.value).toBe('Statement payment October 2026');
    });

    it('does not offer the card being paid as the source', async () => {
      const { harness, element } = await open(PAY_URL);

      const labels = optionLabels(element, 'transaction-from', harness);
      expect(labels.some((label) => label.includes('Bancolombia'))).toBe(true);
      expect(labels.some((label) => label.includes('Visa'))).toBe(false);
    });

    it('drops the payment data from the type tabs', async () => {
      const { element } = await open(PAY_URL);

      expect(query(element, 'type-expense')?.getAttribute('href')).toBe('/transactions/new/expense');
      expect(query(element, 'type-transfer')?.getAttribute('href')).toBe('/transactions/new/transfer');
    });

    it('names the system category without warning of a missing translation', async () => {
      const warn = vi.spyOn(console, 'warn');
      const { element } = await open(PAY_URL);

      expect(query(element, 'transaction-category')?.textContent).toContain('Card payment');
      expect(warn.mock.calls.flat().join(' ')).not.toContain('CARD_PAYMENT');
      warn.mockRestore();
    });

    it('names the statement in Spanish', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = await open(PAY_URL);

      expect(query<HTMLTextAreaElement>(element, 'transaction-description')!.value).toBe('Pago extracto octubre 2026');
    });

    /** Abre el pago y elige Bancolombia como origen: el monto sugerido se escribe en su moneda. */
    async function openPayment(url = PAY_URL) {
      const opened = await open(url);
      choose(opened.element, 'transaction-from', 'Bancolombia', opened.harness);
      await settle(opened.harness);

      return opened;
    }

    it('does not write the suggested amount until the source account is chosen', async () => {
      const { element } = await open(PAY_URL);

      expect(query(element, 'pay-preset-statement')?.getAttribute('aria-pressed')).toBe('true');
      expect(amount(element)).toBe('');
    });

    it('offers the statement amount and the whole debt, starting with the statement', async () => {
      const { harness, element } = await openPayment();

      expect(query(element, 'pay-preset-statement')?.textContent).toContain('150,000');
      expect(query(element, 'pay-preset-statement')?.getAttribute('aria-pressed')).toBe('true');
      expect(query(element, 'pay-preset-all')?.textContent).toContain('300,000');
      expect(amount(element)).toBe('150,000');

      click(element, 'pay-preset-all');
      await settle(harness);

      expect(amount(element)).toBe('300,000');
      expect(query(element, 'pay-preset-all')?.getAttribute('aria-pressed')).toBe('true');
    });

    it('starts with the whole debt when the statement is not given', async () => {
      const { element } = await openPayment('/transactions/new/transfer?payCard=20');

      expect(query(element, 'pay-preset-statement')).toBeNull();
      expect(amount(element)).toBe('300,000');
    });

    it('lets go of the preset when another amount is typed', async () => {
      const { harness, element } = await openPayment();

      type(element, 'transaction-amount', '50000');
      await settle(harness);

      expect(query(element, 'pay-preset-statement')?.getAttribute('aria-pressed')).toBe('false');
      expect(query(element, 'pay-preset-all')?.getAttribute('aria-pressed')).toBe('false');
      expect(amount(element)).toBe('50,000');
    });

    it('converts the preset with the rate of the date when the currencies differ', async () => {
      const { harness, element } = await open('/transactions/new/transfer?payCard=21&statement=2026-10&due=150.25');
      choose(element, 'transaction-from', 'Bancolombia', harness);
      await settle(harness);

      // USD → COP multiplica por la TRM y redondea a 2 decimales: 150,25 × 3.950.
      expect(amount(element)).toBe('593,487.5');
      expect(fakes.rates.requestedDates.at(-1)).toBe(dateValue(element));

      click(element, 'pay-preset-all');
      await settle(harness);
      expect(amount(element)).toBe('790,000');
    });

    it('shows how the source account and the card debt end', async () => {
      const { harness, element } = await open(PAY_URL);
      choose(element, 'transaction-from', 'Bancolombia', harness);
      await settle(harness);

      const outcome = query(element, 'payment-outcome')!.textContent ?? '';
      expect(outcome).toContain('Bancolombia ends at');
      expect(outcome).toContain('1,100,000');
      expect(outcome).toContain('Visa debt ends at');
      expect(outcome).toContain('150,000');
    });

    it('sends the transfer to the card and goes back to the statement', async () => {
      const { harness, element } = await open(PAY_URL);
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
      choose(element, 'transaction-from', 'Bancolombia', harness);
      await settle(harness);

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastDraft).toMatchObject({
        type: 'transfer',
        amount: 150000,
        fromAccountId: 2,
        toAccountId: 20,
        categoryId: 7,
        description: 'Statement payment October 2026',
      });
      expect(navigate).toHaveBeenCalledWith(['/accounts', 20, 'statement'], { queryParams: { month: '2026-10' } });
    });

    it('closes back to the statement of the month', async () => {
      const { element } = await open(PAY_URL);

      expect(query(element, 'close-panel')?.getAttribute('href')).toBe('/accounts/20/statement?month=2026-10');
    });
  });
  it('keeps the filters of the list in the type tabs', async () => {
    const { element } = await open('/transactions/new/expense?month=2026-10');

    expect(query(element, 'type-income')?.getAttribute('href')).toBe('/transactions/new/income?month=2026-10');
  });

  describe('editing a transaction', () => {
    beforeEach(() => {
      fakes.accounts.accounts.push({
        id: 20,
        name: 'Visa',
        currency: 'COP',
        currentBalance: -300000,
        isActive: true,
        isCreditCard: true,
        availableCredit: 1700000,
        nextStatementDate: '2026-11-15',
      });
    });

    /** Reemplaza o agrega un movimiento en el falso. */
    function store(item: Transaction): void {
      fakes.transactions.transactions = [item, ...fakes.transactions.transactions.filter((other) => other.id !== item.id)];
    }

    function title(element: HTMLElement): string {
      // El primer h2 de la página es el del mes del listado: se lee el del panel.
      return query(element, 'transaction-panel')!.querySelector('h2')!.textContent!.replace(/\s+/g, ' ').trim();
    }

    function fieldText(element: HTMLElement, testId: string): string {
      return query(element, testId)!.textContent!.replace(/\s+/g, ' ').trim();
    }

    it('opens the same panel without type tabs, with the transaction filled in', async () => {
      const { element } = await open('/transactions/1/edit');

      expect(query(element, 'transaction-list-page')).toBeTruthy();
      expect(title(element)).toBe('Edit transaction');
      expect(element.textContent).toContain('Changes update your balances, budgets and Summary.');
      expect(query(element, 'type-expense')).toBeNull();
      expect(query(element, 'type-income')).toBeNull();
      expect(submitButton(element).textContent?.trim()).toBe('Save changes');
      expect(query<HTMLInputElement>(element, 'transaction-amount')!.value.replace(/\D/g, '')).toBe('52300');
      expect(fieldText(element, 'transaction-account')).toContain('Bancolombia');
      expect(fieldText(element, 'transaction-category')).toContain('Mercado');
      expect(query<HTMLInputElement>(element, 'transaction-description')!.value).toBe('Mercado semanal');
      expect(dateValue(element)).toBe('2026-11-02');
      expect(submitButton(element).disabled).toBe(false);
    });

    it('takes the day of the date in Colombian time', async () => {
      // 02:00 UTC del 3 son las 21:00 del 2 en Colombia.
      store(transaction(30, 'expense', 1000, { fromAccountId: 3, categoryId: 1, date: '2026-11-03T02:00:00Z' }));
      const { element } = await open('/transactions/30/edit');

      expect(dateValue(element)).toBe('2026-11-02');
    });

    it('rounds the amount to two decimals', async () => {
      store(transaction(31, 'expense', 120.456, { fromAccountId: 8, categoryId: 1 }));
      const { element } = await open('/transactions/31/edit');

      expect(query<HTMLInputElement>(element, 'transaction-amount')!.value).toMatch(/^120[.,]46$/);
    });

    it('fills an income with the account the money reached', async () => {
      const { element } = await open('/transactions/2/edit');

      expect(fieldText(element, 'transaction-account')).toContain('Bancolombia');
      expect(fieldText(element, 'transaction-category')).toContain('Salario');
      expect(query(element, 'amount-prefix')?.textContent).toContain('+');
    });

    it('fills both accounts of a transfer', async () => {
      store(transaction(32, 'transfer', 50000, { fromAccountId: 2, toAccountId: 3, categoryId: 4 }));
      const { element } = await open('/transactions/32/edit');

      expect(fieldText(element, 'transaction-from')).toContain('Bancolombia');
      expect(fieldText(element, 'transaction-to')).toContain('Nequi');
      expect(fieldText(element, 'transaction-category')).toContain('Ahorro');
    });

    it('leaves the form untouched, so Escape closes it', async () => {
      const { harness, element } = await open('/transactions/1/edit?month=2026-11');

      query(element, 'transaction-panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await settle(harness);

      expect(TestBed.inject(Router).url).toBe('/transactions?month=2026-11');
    });

    it('saves the changes with an update and confirms them in the list', async () => {
      const { harness, element } = await open('/transactions/1/edit?month=2026-11');

      type(element, 'transaction-description', '  Mercado del mes ');
      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastUpdate).toEqual({
        id: 1,
        draft: {
          type: 'expense',
          amount: 52300,
          date: new Date(2026, 10, 2, 12).toISOString(),
          fromAccountId: 2,
          categoryId: 1,
          description: 'Mercado del mes',
          financing: null,
          installments: 1,
          annualInterestRate: null,
        },
      });
      expect(fakes.transactions.lastDraft).toBeNull();
      expect(TestBed.inject(Router).url).toBe('/transactions?month=2026-11');
      expect(query(element, 'transaction-notice')?.textContent).toContain('Transaction updated');
      expect(fakes.transactions.lastQuery).toMatchObject({ page: 1 });
    });

    it('confirms the update in Spanish', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { harness, element } = await open('/transactions/1/edit');

      expect(title(element)).toBe('Editar movimiento');
      expect(submitButton(element).textContent?.trim()).toBe('Guardar cambios');

      submit(element);
      await settle(harness);

      expect(query(element, 'transaction-notice')?.textContent).toContain('Movimiento actualizado');
    });

    it('fills a card purchase in a listed number of installments without interest', async () => {
      store(transaction(33, 'expense', 300000, { fromAccountId: 20, categoryId: 1, installments: 6, annualInterestRate: 0 }));
      const { element } = await open('/transactions/33/edit');

      expect(query(element, 'installments-6')?.getAttribute('aria-checked')).toBe('true');
      expect(query<HTMLInputElement>(element, 'installments-custom')!.value).toBe('');
      expect(query(element, 'without-interest')?.getAttribute('aria-pressed')).toBe('true');
      expect(query(element, 'transaction-interest-rate')).toBeNull();
      // Guardar no habla de cuotas: siempre son cambios.
      expect(submitButton(element).textContent?.trim()).toBe('Save changes');
    });

    it('fills another number of installments and its rate, and sends them back', async () => {
      store(transaction(34, 'expense', 300000, { fromAccountId: 20, categoryId: 1, installments: 18, annualInterestRate: 24.5 }));
      const { harness, element } = await open('/transactions/34/edit');

      expect(query<HTMLInputElement>(element, 'installments-custom')!.value).toBe('18');
      expect(query(element, 'installments-12')?.getAttribute('aria-checked')).toBe('false');
      expect(query(element, 'with-interest')?.getAttribute('aria-pressed')).toBe('true');
      expect(query<HTMLInputElement>(element, 'transaction-interest-rate')!.value).toBe('24.5');
      expect(submitButton(element).textContent?.trim()).toBe('Save changes');

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastUpdate).toMatchObject({ id: 34, draft: { installments: 18, annualInterestRate: 24.5 } });
    });

    it('explains when the transaction does not exist', async () => {
      const { element } = await open('/transactions/999/edit');

      expect(fieldText(element, 'edit-not-found')).toBe('We could not find that transaction.');
      expect(element.querySelector('[data-testid="transaction-panel"] form')).toBeNull();
    });

    it('shows a load error and retries', async () => {
      // Falla solo la primera consulta del movimiento; el listado comparte el falso y no debe fallar.
      const get = fakes.transactions.get.bind(fakes.transactions);
      let failures = 1;
      fakes.transactions.get = (id: number) =>
        failures-- > 0 ? throwError(() => new TransactionError('The service is down.')) : get(id);
      const { harness, element } = await open('/transactions/1/edit');

      expect(fieldText(element, 'edit-error')).toBe('The service is down.');
      expect(element.querySelector('[data-testid="transaction-panel"] form')).toBeNull();

      query(element, 'edit-error')!.parentElement!.querySelector('button')!.click();
      await settle(harness);

      expect(query(element, 'edit-error')).toBeNull();
      expect(query<HTMLInputElement>(element, 'transaction-description')!.value).toBe('Mercado semanal');
    });

    it('does not offer the form for a transaction that cannot change', async () => {
      store(transaction(35, 'expense', 1000, { fromAccountId: 2, categoryId: 1, canModify: false }));
      const { element } = await open('/transactions/35/edit');

      expect(fieldText(element, 'edit-locked')).toContain('Can’t be edited or deleted');
      expect(element.querySelector('[data-testid="transaction-panel"] form')).toBeNull();
      expect(query(element, 'panel-delete')).toBeNull();
    });

    it('only opens numeric ids', async () => {
      await RouterTestingHarness.create('/transactions/abc/edit?month=2026-10');

      expect(TestBed.inject(Router).url).toBe('/transactions?month=2026-10');
    });

    it('deletes from the panel after confirming and closes it', async () => {
      const { harness, element } = await open('/transactions/1/edit?month=2026-11');

      click(element, 'panel-delete');
      await settle(harness);

      expect(query(element, 'panel-delete')).toBeNull();
      expect(fieldText(element, 'delete-confirmation')).toContain('Delete “Mercado semanal”?');

      click(element, 'cancel-delete');
      await settle(harness);

      expect(query(element, 'delete-confirmation')).toBeNull();
      expect(fakes.transactions.removed).toEqual([]);

      click(element, 'panel-delete');
      await settle(harness);
      click(element, 'confirm-delete');
      await settle(harness);

      expect(fakes.transactions.removed).toEqual([1]);
      expect(TestBed.inject(Router).url).toBe('/transactions?month=2026-11');
      expect(query(element, 'transaction-notice')?.textContent).toContain('Transaction deleted');
    });

    it('has no delete button when recording a new transaction', async () => {
      const { element } = await open('/transactions/new/expense');

      expect(query(element, 'panel-delete')).toBeNull();
    });

    it('keeps a deactivated account of an expense, marked as inactive, and saves with it', async () => {
      store(transaction(36, 'expense', 1000, { fromAccountId: 10, categoryId: 1 }));
      const { harness, element } = await open('/transactions/36/edit');

      expect(fieldText(element, 'transaction-account')).toContain('Davivienda · COP (inactive)');
      expect(optionLabels(element, 'transaction-account', harness)).toContain('Davivienda · COP (inactive)');
      expect(submitButton(element).disabled).toBe(false);

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastUpdate).toMatchObject({ id: 36, draft: { fromAccountId: 10, categoryId: 1 } });
    });

    it('keeps a deactivated account of an income', async () => {
      store(transaction(40, 'income', 1000, { toAccountId: 10, categoryId: 2 }));
      const { harness, element } = await open('/transactions/40/edit');

      expect(optionLabels(element, 'transaction-account', harness)).toContain('Davivienda · COP (inactive)');

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastUpdate).toMatchObject({ id: 40, draft: { toAccountId: 10 } });
    });

    it('does not offer other deactivated accounts', async () => {
      fakes.accounts.accounts.push({
        id: 11,
        name: 'AV Villas',
        currency: 'COP',
        currentBalance: 0,
        isActive: false,
        isCreditCard: false,
        availableCredit: null,
        nextStatementDate: null,
      });
      store(transaction(36, 'expense', 1000, { fromAccountId: 10, categoryId: 1 }));
      const { harness, element } = await open('/transactions/36/edit');

      const labels = optionLabels(element, 'transaction-account', harness);
      expect(labels).toContain('Davivienda · COP (inactive)');
      expect(labels.some((label) => label.includes('AV Villas'))).toBe(false);
    });

    it('does not offer a deactivated account when the transaction uses active ones', async () => {
      const { harness, element } = await open('/transactions/1/edit');

      expect(optionLabels(element, 'transaction-account', harness).some((label) => label.includes('Davivienda'))).toBe(false);
      expect(optionLabels(element, 'transaction-category', harness)).not.toContain('Arriendo viejo (inactive)');
    });

    it('keeps a deactivated destination only as the destination of the transfer', async () => {
      store(transaction(39, 'transfer', 1000, { fromAccountId: 2, toAccountId: 10, categoryId: 4 }));
      const { harness, element } = await open('/transactions/39/edit');

      expect(optionLabels(element, 'transaction-to', harness)).toContain('Davivienda · COP (inactive)');
      expect(optionLabels(element, 'transaction-from', harness).some((label) => label.includes('Davivienda'))).toBe(false);
      expect(submitButton(element).disabled).toBe(false);

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastUpdate).toMatchObject({ id: 39, draft: { fromAccountId: 2, toAccountId: 10 } });
    });

    it('keeps a deactivated source only as the source of the transfer', async () => {
      store(transaction(41, 'transfer', 1000, { fromAccountId: 10, toAccountId: 3, categoryId: 4 }));
      const { harness, element } = await open('/transactions/41/edit');

      expect(optionLabels(element, 'transaction-from', harness)).toContain('Davivienda · COP (inactive)');
      expect(optionLabels(element, 'transaction-to', harness).some((label) => label.includes('Davivienda'))).toBe(false);

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastUpdate).toMatchObject({ id: 41, draft: { fromAccountId: 10, toAccountId: 3 } });
    });

    it('keeps a deactivated category of the same type, marked as inactive, and saves with it', async () => {
      store(transaction(37, 'expense', 1000, { fromAccountId: 2, categoryId: 5 }));
      const { harness, element } = await open('/transactions/37/edit');

      expect(fieldText(element, 'transaction-category')).toContain('Arriendo viejo (inactive)');
      expect(optionLabels(element, 'transaction-category', harness)).toContain('Arriendo viejo (inactive)');
      expect(submitButton(element).disabled).toBe(false);

      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastUpdate).toMatchObject({ id: 37, draft: { categoryId: 5 } });
    });

    it('can still switch a kept deactivated choice to an active one', async () => {
      store(transaction(38, 'expense', 1000, { fromAccountId: 10, categoryId: 5 }));
      const { harness, element } = await open('/transactions/38/edit');

      choose(element, 'transaction-account', 'Nequi', harness);
      choose(element, 'transaction-category', 'Transporte', harness);
      await settle(harness);
      submit(element);
      await settle(harness);

      expect(fakes.transactions.lastUpdate).toMatchObject({ id: 38, draft: { fromAccountId: 3, categoryId: 3 } });
    });

    it('marks the kept deactivated choices in Spanish', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      store(transaction(38, 'expense', 1000, { fromAccountId: 10, categoryId: 5 }));
      const { element } = await open('/transactions/38/edit');

      expect(fieldText(element, 'transaction-account')).toContain('Davivienda · COP (inactiva)');
      expect(fieldText(element, 'transaction-category')).toContain('Arriendo viejo (inactiva)');
    });

    it('opens the form even if no account is active anymore', async () => {
      fakes.accounts.accounts = fakes.accounts.accounts.map((account) => ({ ...account, isActive: false }));
      store(transaction(36, 'expense', 1000, { fromAccountId: 10, categoryId: 1 }));
      const { harness, element } = await open('/transactions/36/edit');

      expect(query(element, 'accounts-error')).toBeNull();
      expect(element.querySelector('[data-testid="transaction-panel"] form')).toBeTruthy();
      expect(optionLabels(element, 'transaction-account', harness)).toEqual(['Davivienda · COP (inactive)']);
    });

    it('offers no deactivated account or category when recording a new transaction', async () => {
      const { harness, element } = await open('/transactions/new/expense');

      expect(optionLabels(element, 'transaction-account', harness).some((label) => label.includes('Davivienda'))).toBe(false);
      expect(optionLabels(element, 'transaction-category', harness).some((label) => label.includes('Arriendo viejo'))).toBe(false);
    });

    it('offers no deactivated account in either side of a new transfer', async () => {
      const { harness, element } = await open('/transactions/new/transfer');

      expect(optionLabels(element, 'transaction-from', harness).some((label) => label.includes('Davivienda'))).toBe(false);
      choose(element, 'transaction-from', 'Bancolombia', harness);
      await settle(harness);
      expect(optionLabels(element, 'transaction-to', harness).some((label) => label.includes('Davivienda'))).toBe(false);
    });

    it.each([
      [TransactionErrorCode.AccountInactive, 'account-error', 'That account is deactivated.'],
      [TransactionErrorCode.CategoryNotFound, 'category-error', 'That category is no longer available.'],
    ])('shows %s from the backend under its field', async (code, testId, message) => {
      store(transaction(38, 'expense', 1000, { fromAccountId: 10, categoryId: 5 }));
      const { harness, element } = await open('/transactions/38/edit');
      fakes.transactions.failWith = new TransactionError('Backend message.', code);

      submit(element);
      await settle(harness);

      expect(query(element, testId)?.textContent).toContain(message);
      expect(TestBed.inject(Router).url).toBe('/transactions/38/edit');
    });
  });

  describe('phase 10.1', () => {
    const base: TransactionPrefill = {
      type: 'expense',
      amount: 45000,
      fromAccountId: 2,
      toAccountId: null,
      categoryId: null,
      description: 'Uno',
      installments: null,
      annualInterestRate: null,
      day: null,
      draftId: null,
    };

    async function go(harness: RouterTestingHarness, prefill: TransactionPrefill): Promise<void> {
      await TestBed.inject(Router).navigate(['/transactions', 'new', prefill.type], {
        state: { [PREFILL_STATE_KEY]: prefill },
        onSameUrlNavigation: 'reload',
      });
      await settle(harness);
    }

    it('keeps the fee and the one-installment rate of a card advance draft', async () => {
      fakes.accounts.accounts.push({
        id: 20,
        name: 'Visa',
        currency: 'COP',
        currentBalance: 0,
        isActive: true,
        isCreditCard: true,
        availableCredit: 5000000,
        nextStatementDate: '2026-11-15',
      });
      const { harness, element } = await open('/transactions');
      await go(harness, { ...base, type: 'transfer', amount: 200000, fromAccountId: 20, toAccountId: 2, installments: 1, annualInterestRate: 28, advanceFee: 15000, draftId: null });
      expect(query<HTMLInputElement>(element, 'transaction-advance-fee')!.value.replace(/\D/g, '')).toBe('15000');

      query(element, 'transaction-save-draft')!.click();
      await settle(harness);
      expect(fakes.drafts.drafts.at(-1)).toMatchObject({ advanceFee: 15000, installments: 1, annualInterestRate: 28 });
    });

    it('opens another draft of the same type while the panel is already open', async () => {
      const { harness, element } = await open('/transactions');
      await go(harness, { ...base, draftId: 1 });
      await go(harness, { ...base, amount: 99000, description: 'Dos', draftId: 2 });

      expect(query<HTMLInputElement>(element, 'transaction-description')!.value).toBe('Dos');
      expect(query<HTMLInputElement>(element, 'transaction-amount')!.value.replace(/\D/g, '')).toBe('99000');
    });

    it('repeats a request without an answer with the same key, even after leaving the form', async () => {
      const { harness, element } = await open('/transactions/new/expense');
      type(element, 'transaction-amount', '45000');
      choose(element, 'transaction-account', 'Bancolombia', harness);
      const create = fakes.transactions.create.bind(fakes.transactions);
      const keys: (string | undefined)[] = [];
      let offline = true;
      fakes.transactions.create = (draft, key) => {
        keys.push(key);
        return offline ? throwError(() => new TransactionError('x', null, null, true)) : create(draft, key);
      };
      submit(element);
      await settle(harness);
      expect(query(element, 'form-error')!.textContent).toContain("won't be duplicated");
      // El propio formulario ya ofrece repetirlo.
      expect(query(element, 'unconfirmed-submission')).toBeNull();

      await harness.navigateByUrl('/transactions');
      await settle(harness);
      const list = harness.routeNativeElement as HTMLElement;
      expect(query(list, 'unconfirmed-submission')!.textContent).toContain('45,000');
      offline = false;
      query(list, 'unconfirmed-finish')!.click();
      await settle(harness);

      expect(keys).toHaveLength(2);
      expect(keys[1]).toBe(keys[0]);
      expect(query(list, 'unconfirmed-submission')).toBeNull();
      expect(sessionStorage.length).toBe(0);
    });
  });
});
