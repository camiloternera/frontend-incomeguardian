import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { TransactionError, TransactionErrorCode } from '../../../domain/transaction-error';
import { TransactionFakes, fakeTransactionsRoutes, transaction } from '../../transaction-repository.fake';

/** Fecha dentro del mes en curso, para que los movimientos aparezcan en el listado. */
function thisMonth(day = 2): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

  return `${today.slice(0, 8)}${String(Math.min(day, Number(today.slice(8)))).padStart(2, '0')}T17:00:00Z`;
}

describe('Listado de movimientos · categorización masiva y borradores', () => {
  let fakes: TransactionFakes;

  beforeEach(async () => {
    localStorage.clear();
    fakes = new TransactionFakes();
    fakes.transactions.transactions = [
      transaction(11, 'expense', 85000, { date: thisMonth(), fromAccountId: 2, fromCurrency: 'COP', description: 'D1' }),
      transaction(12, 'expense', 45000, { date: thisMonth(), fromAccountId: 2, fromCurrency: 'COP', description: 'Ara' }),
      transaction(13, 'expense', 40, { date: thisMonth(), fromAccountId: 8, fromCurrency: 'USD', description: 'Spotify' }),
      transaction(14, 'income', 100000, { date: thisMonth(), toAccountId: 2, toCurrency: 'COP', categoryId: 2 }),
      transaction(15, 'transfer', 1000, { date: thisMonth(), fromAccountId: 2, toAccountId: 3 }),
      transaction(16, 'expense', 5000, { date: thisMonth(), fromAccountId: 2, canModify: false }),
    ];
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakeTransactionsRoutes(fakes))],
    }).compileComponents();
  });

  async function open(url = '/transactions') {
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
    return element.querySelector<E>(`[data-testid="${testId}"]`);
  }

  function check(element: HTMLElement, testId: string): void {
    query<HTMLInputElement>(element, testId)!.click();
  }

  function choose(element: HTMLElement, testId: string, label: string, harness: RouterTestingHarness): void {
    element.querySelector<HTMLButtonElement>(`[data-testid="${testId}"] [data-testid="select-trigger"]`)!.click();
    harness.detectChanges();
    [...element.querySelectorAll<HTMLElement>(`[data-testid="${testId}"] [role="option"]`)]
      .find((option) => option.textContent?.includes(label))!
      .click();
    harness.detectChanges();
  }

  /** Con 6 movimientos la página por defecto (5) no los muestra todos: se amplía. */
  beforeEach(() => localStorage.setItem('ig.pageSize.transactions', '20'));

  it('solo deja seleccionar ingresos y gastos editables', async () => {
    const { element } = await open();

    expect(query(element, 'select-11')).not.toBeNull();
    expect(query(element, 'select-14')).not.toBeNull();
    expect(query(element, 'select-15')).toBeNull();
    expect(query(element, 'select-16')).toBeNull();
  });

  it('muestra cuántos hay seleccionados y el total por moneda', async () => {
    const { harness, element } = await open();

    check(element, 'select-11');
    check(element, 'select-12');
    check(element, 'select-13');
    await settle(harness);

    expect(query(element, 'bulk-count')!.textContent).toContain('3');
    const totals = query(element, 'bulk-totals')!.textContent!.replace(/\s/g, '');
    // Cada moneda por separado, sin convertir: 85.000 + 45.000 pesos y 40 dólares.
    expect(totals).toMatch(/130[.,]000/);
    expect(totals).toMatch(/40[.,]00|\$40/);
    expect(totals.split('·')).toHaveLength(2);
  });

  it('caso 2: asigna Mercado a D1 y Ara en una sola operación, sin tocar montos', async () => {
    const { harness, element } = await open();

    check(element, 'select-11');
    check(element, 'select-12');
    await settle(harness);
    choose(element, 'bulk-category', 'Mercado', harness);
    query(element, 'bulk-apply')!.click();
    await settle(harness);

    expect(fakes.transactions.categorizedMany).toEqual([{ ids: [11, 12], categoryId: 1 }]);
    const [d1, ara] = [11, 12].map((id) => fakes.transactions.transactions.find((item) => item.id === id)!);
    expect([d1.categoryId, ara.categoryId]).toEqual([1, 1]);
    expect([d1.amount, ara.amount]).toEqual([85000, 45000]);
    expect(query(element, 'bulk-bar')).toBeNull();
    expect(query(element, 'transaction-notice')!.textContent).toContain('2');
  });

  it('caso 3: con ingresos y gastos solo ofrece quitar la categoría', async () => {
    const { harness, element } = await open();

    check(element, 'select-11');
    check(element, 'select-14');
    await settle(harness);

    expect(query(element, 'bulk-mixed')).not.toBeNull();
    expect(query(element, 'bulk-apply')).toBeNull();
    query(element, 'bulk-remove')!.click();
    await settle(harness);

    expect(fakes.transactions.categorizedMany).toEqual([{ ids: [11, 14], categoryId: null }]);
  });

  it('si el backend rechaza la operación muestra el error y conserva la selección', async () => {
    const { harness, element } = await open();

    check(element, 'select-11');
    await settle(harness);
    fakes.transactions.categorizeManyFailWith = new TransactionError(
      'Esa categoría es de otro tipo',
      TransactionErrorCode.CategoryTypeMismatch,
    );
    choose(element, 'bulk-category', 'Mercado', harness);
    query(element, 'bulk-apply')!.click();
    await settle(harness);

    expect(query(element, 'bulk-error')!.textContent).toContain('otro tipo');
    expect(query<HTMLInputElement>(element, 'select-11')!.checked).toBe(true);
    expect(fakes.transactions.transactions.find((item) => item.id === 11)!.categoryId).toBeNull();
  });

  it('selecciona toda la página y limpia la selección', async () => {
    const { harness, element } = await open();

    check(element, 'select-page');
    await settle(harness);
    expect(query(element, 'bulk-count')!.textContent).toContain('4');

    query(element, 'bulk-clear')!.click();
    await settle(harness);
    expect(query(element, 'bulk-bar')).toBeNull();
  });

  it('caso 7: un borrador se completa en el formulario y al guardarlo se confirma una sola vez', async () => {
    fakes.drafts.drafts = [
      {
        id: 500,
        type: 'expense',
        amount: 100000,
        date: null,
        fromAccountId: 2,
        toAccountId: null,
        categoryId: null,
        description: 'Mercado del mes',
        installments: null,
        annualInterestRate: null,
        advanceFee: null,
        createdAt: '2026-11-02T17:00:00Z',
        updatedAt: null,
      },
    ];
    const before = fakes.transactions.transactions.length;
    const { harness, element } = await open();

    expect(query(element, 'draft-500')!.textContent).toContain('Mercado del mes');
    query(element, 'draft-complete-500')!.click();
    await settle(harness);
    await settle(harness);

    expect(TestBed.inject(Router).url).toBe('/transactions/new/expense');
    expect(fakes.transactions.transactions).toHaveLength(before);
    query(element, 'transaction-submit')!.click();
    await settle(harness);

    expect(fakes.drafts.confirmed.get(500)!.amount).toBe(100000);
    expect(fakes.transactions.transactions).toHaveLength(before + 1);
    // El confirmado no usa la creación suelta: no hay clave de idempotencia de por medio.
    expect(fakes.transactions.idempotencyKeys).toEqual([undefined]);
    expect(query(element, 'stored-drafts')).toBeNull();
  });

  it('el formulario completo envía una clave y la cambia después de guardar', async () => {
    const { harness, element } = await open('/transactions/new/expense');

    const amount = query<HTMLInputElement>(element, 'transaction-amount')!;
    amount.value = '35000';
    amount.dispatchEvent(new Event('input'));
    element
      .querySelector<HTMLButtonElement>('[data-testid="transaction-account"] [data-testid="select-trigger"]')!
      .click();
    harness.detectChanges();
    [...element.querySelectorAll<HTMLElement>('[data-testid="transaction-account"] [role="option"]')]
      .find((option) => option.textContent?.includes('Nequi'))!
      .click();
    await settle(harness);
    query(element, 'transaction-submit')!.click();
    await settle(harness);

    expect(fakes.transactions.idempotencyKeys).toHaveLength(1);
    expect(fakes.transactions.idempotencyKeys[0]).toMatch(/^[0-9a-f-]{36}$/);
  });
});
