import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject } from 'rxjs';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { Transaction, TransactionDraft } from '../../../domain/transaction';
import { TransactionError, TransactionErrorCode } from '../../../domain/transaction-error';
import { TransactionFakes, fakeTransactionsRoutes } from '../../transaction-repository.fake';
import { SUGGESTION_DEBOUNCE_MS } from './quick-entry.component';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('QuickEntryComponent', () => {
  let fakes: TransactionFakes;

  afterEach(() => vi.useRealTimers());

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    // Reloj controlado que avanza solo: las esperas de la app dependen de él y no de la carga del equipo.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fakes = new TransactionFakes();
    // Una tarjeta para el registro rápido a cuotas.
    fakes.accounts.accounts.push({
      id: 20,
      name: 'Visa',
      currency: 'COP',
      currentBalance: -100000,
      isActive: true,
      isCreditCard: true,
      availableCredit: 5000000,
      nextStatementDate: '2026-11-15',
    });
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakeTransactionsRoutes(fakes))],
    }).compileComponents();
  });

  async function open(url = '/transactions/quick') {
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

  function type(element: HTMLElement, testId: string, value: string): void {
    const field = query<HTMLInputElement>(element, testId)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
  }

  function choose(element: HTMLElement, testId: string, label: string, harness: RouterTestingHarness): void {
    element.querySelector<HTMLButtonElement>(`[data-testid="${testId}"] [data-testid="select-trigger"]`)!.click();
    harness.detectChanges();
    [...element.querySelectorAll<HTMLElement>(`[data-testid="${testId}"] [role="option"]`)]
      .find((option) => option.textContent?.includes(label))!
      .click();
    harness.detectChanges();
  }

  function selectedLabel(element: HTMLElement, testId: string): string {
    return element.querySelector(`[data-testid="${testId}"] [data-testid="select-trigger"]`)!.textContent!.trim();
  }

  async function waitSuggestion(harness: RouterTestingHarness): Promise<void> {
    // Dos rondas: la primera respuesta (plan, tasa) puede cambiar el pedido y reiniciar la espera.
    for (let round = 0; round < 2; round++) {
      await settle(harness);
      await vi.advanceTimersByTimeAsync(SUGGESTION_DEBOUNCE_MS + 50);
    }

    await settle(harness);
  }

  it('caso 1: registra un gasto con la cuenta sugerida, sin categoría y con fecha de hoy', async () => {
    fakes.transactions.last = { incomeAccountId: null, expenseAccountId: 3, transferFromAccountId: null, transferToAccountId: null };
    const { harness, element } = await open();

    expect(selectedLabel(element, 'quick-account')).toContain('Nequi');
    type(element, 'quick-amount', '35000');
    query(element, 'quick-submit')!.click();
    await settle(harness);

    const draft = fakes.transactions.lastDraft as Extract<TransactionDraft, { type: 'expense' }>;
    expect(draft.type).toBe('expense');
    expect(draft.amount).toBe(35000);
    expect(draft.fromAccountId).toBe(3);
    expect(draft.categoryId).toBeNull();
    expect(draft.installments).toBe(1);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
    expect(draft.date.slice(0, 10)).toBe(today);
    expect(fakes.transactions.idempotencyKeys[0]).toMatch(UUID);
    expect(query(element, 'quick-saved')!.textContent).toContain('Nequi');
  });

  it('«Registrar otro» deja la misma cuenta y usa una clave nueva: dos compras iguales no son un reintento', async () => {
    fakes.transactions.last = { incomeAccountId: null, expenseAccountId: 3, transferFromAccountId: null, transferToAccountId: null };
    const { harness, element } = await open();

    type(element, 'quick-amount', '35000');
    query(element, 'quick-submit')!.click();
    await settle(harness);
    query(element, 'quick-another')!.click();
    await settle(harness);

    expect(query<HTMLInputElement>(element, 'quick-amount')!.value).toBe('');
    expect(selectedLabel(element, 'quick-account')).toContain('Nequi');
    type(element, 'quick-amount', '35000');
    query(element, 'quick-submit')!.click();
    await settle(harness);

    const [first, second] = fakes.transactions.idempotencyKeys;
    expect(second).toMatch(UUID);
    expect(second).not.toBe(first);
    expect(fakes.transactions.transactions.filter((item) => item.amount === 35000)).toHaveLength(2);
  });

  it('reintenta con la misma clave si el envío falló, y no envía dos veces mientras espera', async () => {
    const pending = new Subject<Transaction>();
    const keys: (string | undefined)[] = [];
    let calls = 0;
    fakes.transactions.create = (_draft: TransactionDraft, key?: string): Observable<Transaction> => {
      keys.push(key);
      calls++;
      return calls === 1
        ? new Observable<Transaction>((subscriber) => subscriber.error(new TransactionError('Sin conexión')))
        : pending;
    };
    fakes.transactions.last = { incomeAccountId: null, expenseAccountId: 2, transferFromAccountId: null, transferToAccountId: null };
    const { harness, element } = await open();

    type(element, 'quick-amount', '35000');
    query(element, 'quick-submit')!.click();
    await settle(harness);
    expect(query(element, 'quick-error')!.textContent).toContain('Sin conexión');

    query(element, 'quick-submit')!.click();
    await settle(harness);
    expect(query<HTMLButtonElement>(element, 'quick-submit')!.disabled).toBe(true);
    // Otro clic o Enter mientras espera no envía nada.
    query(element, 'quick-submit')!.click();
    query<HTMLFormElement>(element, 'quick-amount')!.closest('form')!.dispatchEvent(new Event('submit'));
    await settle(harness);

    expect(calls).toBe(2);
    expect(keys[1]).toBe(keys[0]);
    pending.complete();
  });

  it('con un conflicto de idempotencia, el siguiente envío usa una clave nueva', async () => {
    fakes.transactions.last = { incomeAccountId: null, expenseAccountId: 2, transferFromAccountId: null, transferToAccountId: null };
    const { harness, element } = await open();
    // Después de abrir: el listado de fondo también consulta el falso.
    fakes.transactions.failWith = new TransactionError('Conflicto', TransactionErrorCode.IdempotencyConflict);

    type(element, 'quick-amount', '1000');
    query(element, 'quick-submit')!.click();
    await settle(harness);
    query(element, 'quick-submit')!.click();
    await settle(harness);

    const [first, second] = fakes.transactions.idempotencyKeys;
    expect(second).not.toBe(first);
  });

  it('no sugiere una cuenta que ya no está disponible y pide elegir otra', async () => {
    fakes.transactions.last = { incomeAccountId: null, expenseAccountId: 10, transferFromAccountId: null, transferToAccountId: null };
    const { harness, element } = await open();

    expect(query(element, 'quick-account-unavailable')).not.toBeNull();
    type(element, 'quick-amount', '35000');
    query(element, 'quick-submit')!.click();
    await settle(harness);

    expect(fakes.transactions.lastDraft).toBeNull();
    expect(query(element, 'quick-account-error')).not.toBeNull();
  });

  it('sugiere la cuenta de ingresos al pasar a ingreso, sin reutilizar la de gastos', async () => {
    fakes.transactions.last = { incomeAccountId: 8, expenseAccountId: 3, transferFromAccountId: null, transferToAccountId: null };
    const { harness, element } = await open();

    query(element, 'quick-type-income')!.click();
    await settle(harness);

    expect(selectedLabel(element, 'quick-account')).toContain('Wise');
  });

  it('caso 4: sugiere la categoría del historial; se puede usar, cambiar o descartar', async () => {
    fakes.transactions.suggestion = { categoryId: 1, categoryName: 'Mercado', uses: 2 };
    fakes.transactions.last = { incomeAccountId: null, expenseAccountId: 2, transferFromAccountId: null, transferToAccountId: null };
    const { harness, element } = await open();

    type(element, 'quick-description', '  D1 ');
    await waitSuggestion(harness);

    expect(fakes.transactions.suggestedFor.at(-1)).toEqual({ type: 'expense', description: 'd1' });
    expect(query(element, 'quick-suggestion')!.textContent).toContain('Mercado');
    // Nunca se aplica sola.
    expect(selectedLabel(element, 'quick-category')).not.toContain('Mercado');

    query(element, 'quick-suggestion-use')!.click();
    await settle(harness);
    expect(selectedLabel(element, 'quick-category')).toContain('Mercado');
    expect(query(element, 'quick-suggestion')).toBeNull();

    choose(element, 'quick-category', 'Transporte', harness);
    type(element, 'quick-amount', '85000');
    query(element, 'quick-submit')!.click();
    await settle(harness);

    expect(fakes.transactions.lastDraft!.categoryId).toBe(3);
  });

  it('descartar la sugerencia la oculta y el movimiento queda sin categoría', async () => {
    fakes.transactions.suggestion = { categoryId: 1, categoryName: 'Mercado', uses: 2 };
    fakes.transactions.last = { incomeAccountId: null, expenseAccountId: 2, transferFromAccountId: null, transferToAccountId: null };
    const { harness, element } = await open();

    type(element, 'quick-description', 'D1');
    await waitSuggestion(harness);
    query(element, 'quick-suggestion-dismiss')!.click();
    await settle(harness);
    expect(query(element, 'quick-suggestion')).toBeNull();

    type(element, 'quick-amount', '85000');
    query(element, 'quick-submit')!.click();
    await settle(harness);

    expect(fakes.transactions.lastDraft!.categoryId).toBeNull();
  });

  it('caso 8: con tarjeta ofrece cuotas y, sin tasa, pide confirmar «Registrar sin intereses» antes de enviarlas', async () => {
    const { harness, element } = await open();

    expect(query(element, 'quick-installments')).toBeNull();
    choose(element, 'quick-account', 'Visa', harness);
    await settle(harness);
    const select = query<HTMLSelectElement>(element, 'quick-installments')!;
    select.value = select.options[1].value;
    select.dispatchEvent(new Event('change'));
    type(element, 'quick-amount', '600000');
    query(element, 'quick-submit')!.click();
    await settle(harness);

    // Fase 06: no se asume en silencio que la compra a cuotas no tiene intereses.
    expect(fakes.transactions.lastDraft).toBeNull();
    const prompt = query(element, 'quick-no-interest-prompt')!;
    expect(prompt.getAttribute('role')).toBe('alert');
    expect(prompt.textContent).toContain('3');
    query(element, 'quick-confirm-no-interest')!.click();
    await settle(harness);

    const draft = fakes.transactions.lastDraft as Extract<TransactionDraft, { type: 'expense' }>;
    expect(draft.fromAccountId).toBe(20);
    expect(draft.installments).toBe(3);
    expect(draft.annualInterestRate).toBeNull();
  });

  it('«Agregar la tasa» abre el formulario completo con «Con interés» elegido (fase 06)', async () => {
    const { harness, element } = await open();

    choose(element, 'quick-account', 'Visa', harness);
    await settle(harness);
    const select = query<HTMLSelectElement>(element, 'quick-installments')!;
    select.value = select.options[1].value;
    select.dispatchEvent(new Event('change'));
    type(element, 'quick-amount', '600000');
    query(element, 'quick-submit')!.click();
    await settle(harness);

    query(element, 'quick-add-rate')!.click();
    await settle(harness);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/transactions/new/expense');
    const panel = harness.routeNativeElement as HTMLElement;
    expect(query(panel, 'with-interest')!.getAttribute('aria-pressed')).toBe('true');
    expect(query(panel, 'transaction-interest-rate')).toBeTruthy();
  });

  it('una sola cuota con tarjeta no pide confirmar intereses (fase 06)', async () => {
    const { harness, element } = await open();

    choose(element, 'quick-account', 'Visa', harness);
    type(element, 'quick-amount', '50000');
    query(element, 'quick-submit')!.click();
    await settle(harness);

    expect(query(element, 'quick-no-interest-prompt')).toBeNull();
    expect(fakes.transactions.lastDraft).toMatchObject({ installments: 1 });
  });

  it('caso 7: guarda un borrador sin registrar ningún movimiento', async () => {
    const before = fakes.transactions.transactions.length;
    const { harness, element } = await open();

    type(element, 'quick-amount', '100000');
    type(element, 'quick-description', 'Mercado del mes');
    query(element, 'quick-save-draft')!.click();
    await settle(harness);

    expect(fakes.transactions.transactions).toHaveLength(before);
    expect(fakes.drafts.drafts).toHaveLength(1);
    expect(fakes.drafts.drafts[0]).toMatchObject({ type: 'expense', amount: 100000, description: 'Mercado del mes' });
    expect(query(element, 'quick-saved')).not.toBeNull();
  });

  it('«Más opciones» abre el formulario completo con lo ya escrito', async () => {
    fakes.transactions.last = { incomeAccountId: null, expenseAccountId: 3, transferFromAccountId: null, transferToAccountId: null };
    const { harness, element } = await open();

    type(element, 'quick-amount', '35000');
    type(element, 'quick-description', 'Almuerzo');
    query(element, 'quick-more')!.click();
    await settle(harness);
    await settle(harness);

    expect(TestBed.inject(Router).url).toBe('/transactions/new/expense');
    const panel = harness.routeNativeElement as HTMLElement;
    expect(query<HTMLInputElement>(panel, 'transaction-amount')!.value.replace(/\D/g, '')).toBe('35000');
    expect(query<HTMLInputElement>(panel, 'transaction-description')!.value).toBe('Almuerzo');
    expect(panel.querySelector('[data-testid="transaction-account"] [data-testid="select-trigger"]')!.textContent).toContain(
      'Nequi',
    );
  });

  it('sin respuesta conserva la clave y la fecha del envío, y las pasa a «Más opciones» (fase 10.1)', async () => {
    fakes.transactions.last = { incomeAccountId: null, expenseAccountId: 3, transferFromAccountId: null, transferToAccountId: null };
    const sent: { draft: TransactionDraft; key?: string }[] = [];
    fakes.transactions.create = (draft: TransactionDraft, key?: string): Observable<Transaction> => {
      sent.push({ draft, key });
      return new Observable<Transaction>((subscriber) => subscriber.error(new TransactionError('x', null, null, true)));
    };
    vi.setSystemTime(new Date('2026-11-09T04:59:00Z'));
    const { harness, element } = await open();
    type(element, 'quick-amount', '35000');
    query(element, 'quick-submit')!.click();
    await settle(harness);
    expect(query(element, 'quick-error')!.textContent).toContain("won't be duplicated");
    expect(JSON.parse(sessionStorage.getItem('income-guardian.unconfirmed-transactions')!)).toHaveLength(1);

    // Pasó la medianoche en Colombia: el reintento sigue siendo el mismo movimiento.
    vi.setSystemTime(new Date('2026-11-09T05:01:00Z'));
    query(element, 'quick-submit')!.click();
    await settle(harness);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0].draft.date.slice(0, 10)).toBe('2026-11-08');

    query(element, 'quick-more')!.click();
    await settle(harness);
    await settle(harness);
    (harness.routeNativeElement as HTMLElement)
      .querySelector('[data-testid="transaction-panel"] form')!
      .dispatchEvent(new Event('submit'));
    await settle(harness);
    expect(sent[2].key).toBe(sent[0].key);
    expect(sent[2].draft.date).toBe(sent[0].draft.date);
  });
});
