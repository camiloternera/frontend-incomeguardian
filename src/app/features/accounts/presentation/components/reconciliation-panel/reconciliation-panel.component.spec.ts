import { ComponentFixture, TestBed } from '@angular/core/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { RECONCILIATION_USE_CASES } from '../../../application/reconciliation-use-cases';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import { ReconciliationRepository } from '../../../domain/reconciliation.repository';
import {
  FakeReconciliationRepository,
  sampleReconciliation,
} from '../../reconciliation-repository.fake';
import { ReconciliationPanelComponent } from './reconciliation-panel.component';

describe('ReconciliationPanelComponent', () => {
  let fake: FakeReconciliationRepository;
  let fixture: ComponentFixture<ReconciliationPanelComponent>;
  let element: HTMLElement;

  async function render(readonly = false): Promise<void> {
    fixture = TestBed.createComponent(ReconciliationPanelComponent);
    fixture.componentRef.setInput('accountId', 12);
    fixture.componentRef.setInput('currency', 'COP');
    fixture.componentRef.setInput('readonly', readonly);
    element = fixture.nativeElement as HTMLElement;
    await settle();
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function query(testId: string, root: ParentNode = element): HTMLElement | null {
    return root.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function text(testId: string): string {
    return query(testId)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  async function click(testId: string): Promise<void> {
    query(testId)!.click();
    await settle();
  }

  async function type(field: HTMLElement, value: string): Promise<void> {
    (field as HTMLInputElement).value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
    await settle();
  }

  beforeEach(async () => {
    localStorage.clear();
    fake = new FakeReconciliationRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        ...RECONCILIATION_USE_CASES,
        { provide: ReconciliationRepository, useValue: fake },
      ],
    }).compileComponents();
  });

  it('asks the real balance and records it without touching the account balance', async () => {
    await render();

    expect(fake.calls[0]).toEqual({ action: 'list', args: 12 });
    await click('reconciliation-start');
    query('reconciliation-form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(query('reconciliation-balance-error')).not.toBeNull();
    expect(fake.calls.some((call) => call.action === 'create')).toBe(false);

    await type(query('reconciliation-balance')!, '1050000');
    query('reconciliation-form')!.dispatchEvent(new Event('submit'));
    await settle();

    expect(fake.calls.at(-1)).toEqual({
      action: 'create',
      args: {
        accountId: 12,
        referenceDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        observedBalance: 1_050_000,
        note: null,
      },
    });
    expect(query('reconciliation-active')).not.toBeNull();
  });

  it('shows the observed, calculated and difference figures the API returns and explains the difference', async () => {
    fake.items = [sampleReconciliation()];
    await render();

    expect(text('reconciliation-observed')).toContain('1,050,000');
    expect(text('reconciliation-calculated')).toContain('1,000,000');
    expect(text('reconciliation-difference')).toContain('50,000');
    expect(text('reconciliation-reading')).toMatch(
      /^Your bank shows .*50,000 more than the app\.$/,
    );
    expect(text('reconciliation-interval')).toContain('–');
  });

  it('recalculates by asking the API again and enables completing once there is no difference', async () => {
    fake.items = [sampleReconciliation()];
    await render();
    fake.next = sampleReconciliation({
      currentCalculatedBalance: 1_050_000,
      currentDifference: 0,
      canComplete: true,
    });

    await click('reconciliation-recalculate');

    expect(fake.calls.at(-1)).toEqual({ action: 'get', args: 31 });
    expect(text('reconciliation-reading')).toContain('match');
    expect(query('reconciliation-initial')).not.toBeNull();

    await type(query('reconciliation-resolution')!, 'Faltaba un ingreso');
    await click('reconciliation-complete');

    expect(fake.calls.at(-1)).toEqual({
      action: 'complete',
      args: { id: 31, note: 'Faltaba un ingreso' },
    });
    expect(query('reconciliation-active')).toBeNull();
    expect(query('reconciliation-history-item')?.textContent).toContain('Completed');
  });

  it('explains why it cannot be completed while there is a difference', async () => {
    fake.items = [sampleReconciliation()];
    await render();
    fake.failWith = new AccountError(
      'There is still a difference.',
      AccountErrorCode.ReconciliationDifferencePending,
    );

    await click('reconciliation-complete');

    expect(text('reconciliation-error')).toBe('There is still a difference.');
    expect(query('reconciliation-active')).not.toBeNull();
  });

  it('discards it, which is not completing it', async () => {
    fake.items = [sampleReconciliation()];
    await render();

    await click('reconciliation-discard');

    expect(fake.calls.at(-1)).toEqual({ action: 'discard', args: { id: 31, note: null } });
    expect(query('reconciliation-history-item')?.textContent).toContain('Discarded');
  });

  it('only shows the history of an inactive account', async () => {
    fake.items = [sampleReconciliation({ id: 30, status: 'completed' })];
    await render(true);

    expect(query('reconciliation-start')).toBeNull();
    expect(query('reconciliation-history-item')).not.toBeNull();
  });

  it('warns that a completed reconciliation no longer matches without changing its result', async () => {
    fake.items = [
      sampleReconciliation({
        status: 'completed',
        noLongerMatches: true,
        currentCalculatedBalance: 1_250_000,
        currentDifference: -200_000,
      }),
    ];
    await render();

    expect(query('reconciliation-history-item')?.textContent).toContain('1,050,000');
    expect(query('reconciliation-no-longer-matches')?.textContent).toContain('200,000');
  });
});
