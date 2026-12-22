import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { throwError } from 'rxjs';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { GmfPreview } from '../../../domain/gmf-preview';
import { TransactionError, TransactionErrorCode } from '../../../domain/transaction-error';
import { TransactionFakes, fakeTransactionsRoutes, transaction } from '../../transaction-repository.fake';
import { GMF_PREVIEW_DEBOUNCE_MS } from './gmf-preview.component';

/** Transferencia gravada: 669.100 de base tras agotar la exención; GMF estimado 2.676,40. */
function preview(overrides: Partial<GmfPreview> = {}): GmfPreview {
  return {
    applies: true,
    status: 'estimated',
    operation: 'taxable',
    exemption: null,
    operationAmount: 1000000,
    remainingBefore: 330900,
    coveredByExemption: 330900,
    taxableAmount: 669100,
    rate: 0.004,
    estimatedGmf: 2676.4,
    upperBound: null,
    remainingAfter: 0,
    totalDebit: 1002676.4,
    balanceBefore: 5000000,
    balanceAfter: 3997323.6,
    thresholdMode: 'excessOnly',
    reasons: [],
    parametersAvailable: true,
    ...overrides,
  };
}

describe('GMF in the transaction forms', () => {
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
      providers: [provideRouter([...fakeTransactionsRoutes(fakes), { path: '**', children: [] }])],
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

  async function waitForPreview(harness: RouterTestingHarness): Promise<void> {
    // Dos rondas: la primera respuesta (plan, tasa) puede cambiar el pedido y reiniciar la espera.
    for (let round = 0; round < 2; round++) {
      await settle(harness);
      await vi.advanceTimersByTimeAsync(GMF_PREVIEW_DEBOUNCE_MS + 60);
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

  async function fillExpense(element: HTMLElement, harness: RouterTestingHarness): Promise<void> {
    type(element, 'transaction-amount', '1000000');
    choose(element, 'transaction-account', 'Bancolombia', harness);
    choose(element, 'transaction-category', 'Mercado', harness);
    await waitForPreview(harness);
  }

  function submit(element: HTMLElement): void {
    element.querySelector('[data-testid="transaction-panel"] form')!.dispatchEvent(new Event('submit'));
  }

  it('shows the estimated GMF, total debit and balances computed by the backend', async () => {
    fakes.gmfPreview.result = preview();
    const { harness, element } = await open('/transactions/new/expense');
    await fillExpense(element, harness);

    expect(fakes.gmfPreview.requests.at(-1)).toMatchObject({ type: 'expense', fromAccountId: 2, amount: 1000000, excludeTransactionId: null });
    expect(text(query(element, 'panel-gmf-preview-summary'))).toMatch(/Estimated GMF: COP.2,676\.40 \(4 per thousand\)\./);
    expect(text(query(element, 'panel-gmf-preview-taxable'))).toMatch(/669,100/);
    expect(text(query(element, 'panel-gmf-preview-covered'))).toMatch(/330,900/);
    expect(text(query(element, 'panel-gmf-preview-totalDebit'))).toMatch(/1,002,676\.40/);
    expect(text(query(element, 'panel-gmf-preview-balanceAfter'))).toMatch(/3,997,323\.60/);
  });

  it('saves without touching the GMF by default, leaving it estimated', async () => {
    fakes.gmfPreview.result = preview();
    const { harness, element } = await open('/transactions/new/expense');
    await fillExpense(element, harness);

    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft).toMatchObject({ type: 'expense', amount: 1000000 });
    expect(fakes.transactions.lastDraft!.gmf).toBeUndefined();
  });

  it('confirms the GMF charged by the bank when saving', async () => {
    fakes.gmfPreview.result = preview();
    const { harness, element } = await open('/transactions/new/expense');
    await fillExpense(element, harness);

    query(element, 'panel-gmf-mode-confirmed')!.click();
    await settle(harness);
    type(element, 'panel-gmf-confirm-amount', '2676');
    await settle(harness);
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft!.gmf).toEqual({ status: 'confirmed', amount: 2676 });
  });

  it('does not send a GMF confirmation from the previous amount while a new preview is pending', async () => {
    fakes.gmfPreview.result = preview();
    const { harness, element } = await open('/transactions/new/expense');
    await fillExpense(element, harness);

    query(element, 'panel-gmf-mode-confirmed')!.click();
    await settle(harness);
    type(element, 'transaction-amount', '900000');
    await settle(harness);
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft!.amount).toBe(900000);
    expect(fakes.transactions.lastDraft!.gmf).toBeUndefined();
  });

  it('marks the GMF as not charged when saving', async () => {
    fakes.gmfPreview.result = preview();
    const { harness, element } = await open('/transactions/new/expense');
    await fillExpense(element, harness);

    query(element, 'panel-gmf-mode-notCharged')!.click();
    await settle(harness);
    submit(element);
    await settle(harness);

    expect(fakes.transactions.lastDraft!.gmf).toEqual({ status: 'notCharged', amount: null });
  });

  it('shows an unknown GMF as incomplete information with its upper bound, never as zero', async () => {
    fakes.gmfPreview.result = preview({
      status: 'unknown',
      operation: 'treatmentUnknown',
      estimatedGmf: null,
      taxableAmount: null,
      totalDebit: null,
      balanceAfter: null,
      upperBound: 4000,
      coveredByExemption: 0,
      remainingAfter: null,
      reasons: ['treatmentUnknown', 'brandNewReason'],
    });
    const { harness, element } = await open('/transactions/new/expense');
    await fillExpense(element, harness);

    expect(text(query(element, 'panel-gmf-preview-summary'))).toContain('it is not zero');
    expect(text(query(element, 'panel-gmf-preview-upperBound'))).toMatch(/4,000/);
    expect(query(element, 'panel-gmf-preview-estimated')).toBeNull();
    const reasons = [...element.querySelectorAll('[data-testid="panel-gmf-preview-reason"]')].map((reason) => text(reason));
    expect(reasons).toContain('brandNewReason');
  });

  it('shows nothing when the query fails or the GMF does not apply', async () => {
    fakes.gmfPreview.failWith = new Error('offline');
    const { harness, element } = await open('/transactions/new/expense');
    await fillExpense(element, harness);
    expect(query(element, 'panel-gmf-preview')).toBeNull();

    fakes.gmfPreview.failWith = null;
    fakes.gmfPreview.result = preview({ applies: false, status: 'notApplicable', operation: 'cash' });
    type(element, 'transaction-amount', '1000001');
    await waitForPreview(harness);
    expect(query(element, 'panel-gmf-preview')).toBeNull();
    expect(query<HTMLButtonElement>(element, 'transaction-submit')!.disabled).toBe(false);
  });

  it('previews from the quick entry and sends the confirmation with the expense', async () => {
    fakes.gmfPreview.result = preview({ operationAmount: 35000, estimatedGmf: 140, taxableAmount: 35000, coveredByExemption: 0 });
    const { harness, element } = await open('/transactions/quick');

    type(element, 'quick-amount', '35000');
    choose(element, 'quick-account', 'Nequi', harness);
    await waitForPreview(harness);

    expect(fakes.gmfPreview.requests.at(-1)).toEqual({ type: 'expense', fromAccountId: 3, toAccountId: null, amount: 35000, date: null, excludeTransactionId: null });
    expect(query(element, 'quick-gmf-preview')).toBeTruthy();
    query(element, 'quick-gmf-mode-confirmed')!.click();
    await settle(harness);
    expect(query<HTMLInputElement>(element, 'quick-gmf-confirm-amount')!.value).toMatch(/140/);
  });

  it('asks whether to keep or remove the confirmed GMF when an edit changes the amount', async () => {
    const { harness, element } = await open('/transactions/1/edit');
    const original = fakes.transactions.update.bind(fakes.transactions);
    let calls = 0;
    fakes.transactions.update = (id, draft) => {
      calls += 1;
      return calls === 1
        ? throwError(() => new TransactionError('Decide', TransactionErrorCode.GmfChargeActionRequired))
        : original(id, draft);
    };

    type(element, 'transaction-amount', '60000');
    submit(element);
    await settle(harness);

    expect(query(element, 'panel-gmf-action')).toBeTruthy();
    query(element, 'panel-gmf-keep')!.click();
    await settle(harness);

    expect(calls).toBe(2);
    expect(fakes.transactions.lastUpdate!.draft.gmfChargeAction).toBe('keep');
  });

  it('asks what to do with a confirmed GMF before deleting', async () => {
    fakes.transactions.transactions = fakes.transactions.transactions.map((item) =>
      item.id === 1 ? { ...item, gmfConfirmedAmount: 209.2, gmfChargeTransactionId: 99 } : item,
    );
    const { harness, element } = await open('/transactions/1');

    query(element, 'detail-delete')!.click();
    await settle(harness);
    expect(query(element, 'delete-gmf-action')).toBeTruthy();
    expect(query<HTMLButtonElement>(element, 'confirm-delete')!.disabled).toBe(true);

    query(element, 'delete-gmf-detach')!.click();
    await settle(harness);
    query(element, 'confirm-delete')!.click();
    await settle(harness);

    expect(fakes.transactions.removedGmfActions).toEqual(['detach']);
  });

  it('asks for the GMF decision when the backend requires it on delete', async () => {
    const { harness, element } = await open('/transactions/1');
    const original = fakes.transactions.remove.bind(fakes.transactions);
    let calls = 0;
    fakes.transactions.remove = (id, gmfCharge) => {
      calls += 1;
      return calls === 1
        ? throwError(() => new TransactionError('Decide', TransactionErrorCode.GmfChargeActionRequired))
        : original(id, gmfCharge);
    };

    query(element, 'detail-delete')!.click();
    await settle(harness);
    query(element, 'confirm-delete')!.click();
    await settle(harness);

    expect(query(element, 'delete-error')).toBeNull();
    query(element, 'delete-gmf-remove')!.click();
    await settle(harness);
    query(element, 'confirm-delete')!.click();
    await settle(harness);

    expect(calls).toBe(2);
    expect(fakes.transactions.removedGmfActions.at(-1)).toBe('remove');
  });

  it('shows a GMF tax movement as managed by the GMF page and not editable', async () => {
    fakes.transactions.transactions.push(
      transaction(77, 'expense', 4000, { fromAccountId: 2, taxNature: 'gmfCharge', parentTransactionId: 1, canModify: false }),
    );
    const { element } = await open('/transactions/77');

    expect(text(query(element, 'detail-tax-managed'))).toContain('This is the GMF your bank charged.');
    expect(query(element, 'detail-open-gmf')!.getAttribute('href')).toBe('/accounts/gmf');
    expect(query(element, 'detail-edit')).toBeNull();
    expect(query(element, 'detail-delete')).toBeNull();
  });
});
