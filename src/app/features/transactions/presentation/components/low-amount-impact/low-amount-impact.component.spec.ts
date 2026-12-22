import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { LowAmountImpactItem } from '../../../domain/low-amount-impact';
import { TransactionFakes, fakeTransactionsRoutes } from '../../transaction-repository.fake';
import { LOW_AMOUNT_IMPACT_DEBOUNCE_MS } from './low-amount-impact.component';

/** Un débito que dejaría el acumulado del mes por encima del límite. */
function item(overrides: Partial<LowAmountImpactItem> = {}): LowAmountImpactItem {
  return {
    accountId: 3,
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
    balanceUsage: { limit: 11024727, used: 4400000, remaining: 6624727, excess: 0, usedPercent: 39.91, level: 'normal' },
    isEstimated: false,
    warnings: [{ code: 'LOW_AMOUNT_DEBITS_WOULD_EXCEED', level: 'exceeded', message: 'Texto del backend' }],
    ...overrides,
  };
}

describe('Low-amount impact notice in the transaction forms', () => {
  let fakes: TransactionFakes;

  afterEach(() => vi.useRealTimers());

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    // Reloj controlado que avanza solo: las esperas de la app dependen de él y no de la carga del equipo.
    vi.useFakeTimers({ shouldAdvanceTime: true });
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

  async function waitForImpact(harness: RouterTestingHarness): Promise<void> {
    // Dos rondas: la primera respuesta (plan, tasa) puede cambiar el pedido y reiniciar la espera.
    for (let round = 0; round < 2; round++) {
      await settle(harness);
      await vi.advanceTimersByTimeAsync(LOW_AMOUNT_IMPACT_DEBOUNCE_MS + 60);
    }

    await settle(harness);
  }

  function query<E extends HTMLElement = HTMLElement>(element: ParentNode, testId: string): E | null {
    return element.querySelector<E>(`[data-testid="${testId}"]`);
  }

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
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

  it('warns in the full form that a debit would exceed the monthly limit and still lets it be saved', async () => {
    fakes.lowAmountImpact.items = [item()];
    const { harness, element } = await open('/transactions/new/expense');

    // Bancolombia tiene saldo suficiente: así solo el aviso podría impedir guardar, y no lo hace.
    type(element, 'transaction-amount', '600000');
    choose(element, 'transaction-account', 'Bancolombia', harness);
    choose(element, 'transaction-category', 'Mercado', harness);
    await waitForImpact(harness);

    const request = fakes.lowAmountImpact.requests.at(-1)!;
    expect(request).toMatchObject({ type: 'expense', fromAccountId: 2, toAccountId: null, amount: 600000, excludeTransactionId: null });
    expect(request.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const notice = query(element, 'low-amount-impact')!;
    expect(text(query(notice, 'low-amount-impact-note'))).toContain('you can save the transaction anyway');
    const account = query(notice, 'low-amount-impact-3-2026-12')!;
    expect(account.getAttribute('data-tone')).toBe('danger');
    expect(text(query(account, 'low-amount-impact-debits'))).toMatch(
      /^December 2026 debits: COP.10,800,000 \+ COP.600,000 → COP.11,400,000 of COP.11,024,727 \(103\.4%\); over by COP.375,273\. · Limit exceeded$/,
    );
    expect(text(query(account, 'low-amount-impact-balance'))).toContain('(39.91%)');
    expect(text(account)).toContain("This transaction would exceed the product's monthly debit limit.");

    expect(query<HTMLButtonElement>(element, 'transaction-submit')!.disabled).toBe(false);
    element.querySelector('[data-testid="transaction-panel"] form')!.dispatchEvent(new Event('submit'));
    await settle(harness);
    expect(fakes.transactions.lastDraft).toMatchObject({ type: 'expense', amount: 600000, fromAccountId: 2 });
  });

  it('shows the backend text for a warning code the app does not know', async () => {
    fakes.lowAmountImpact.items = [item({ warnings: [{ code: 'LOW_AMOUNT_SOMETHING_NEW', level: 'info', message: 'Aviso nuevo' }] })];
    const { harness, element } = await open('/transactions/new/expense');

    type(element, 'transaction-amount', '600000');
    choose(element, 'transaction-account', 'Nequi', harness);
    await waitForImpact(harness);

    expect(text(query(element, 'low-amount-impact-warning-LOW_AMOUNT_SOMETHING_NEW-0'))).toBe('Aviso nuevo');
  });

  it('asks for income and own transfers too', async () => {
    const { harness, element } = await open('/transactions/new/transfer');

    type(element, 'transaction-amount', '400000');
    choose(element, 'transaction-from', 'Nequi', harness);
    choose(element, 'transaction-to', 'Bancolombia', harness);
    await waitForImpact(harness);

    expect(fakes.lowAmountImpact.requests.at(-1)).toMatchObject({ type: 'transfer', fromAccountId: 3, toAccountId: 2, amount: 400000 });
  });

  it('excludes the original transaction when editing', async () => {
    const { harness } = await open('/transactions/1/edit');
    await waitForImpact(harness);

    expect(fakes.lowAmountImpact.requests.at(-1)).toMatchObject({ type: 'expense', fromAccountId: 2, amount: 52300, excludeTransactionId: 1 });
  });

  it('asks from the quick entry without a date (today) and never blocks saving', async () => {
    fakes.lowAmountImpact.items = [item()];
    const { harness, element } = await open('/transactions/quick');

    type(element, 'quick-amount', '35000');
    choose(element, 'quick-account', 'Nequi', harness);
    await waitForImpact(harness);

    const request = fakes.lowAmountImpact.requests.at(-1)!;
    expect(request).toEqual({ type: 'expense', fromAccountId: 3, toAccountId: null, amount: 35000, date: null, excludeTransactionId: null });
    expect(query(element, 'low-amount-impact')).toBeTruthy();
    expect(query<HTMLButtonElement>(element, 'quick-submit')!.disabled).toBe(false);
  });

  it('shows nothing when the query fails or no low-amount account is involved', async () => {
    fakes.lowAmountImpact.failWith = new Error('offline');
    const { harness, element } = await open('/transactions/new/expense');

    type(element, 'transaction-amount', '600000');
    choose(element, 'transaction-account', 'Bancolombia', harness);
    await waitForImpact(harness);

    expect(fakes.lowAmountImpact.requests.length).toBeGreaterThan(0);
    expect(query(element, 'low-amount-impact')).toBeNull();
  });
});
