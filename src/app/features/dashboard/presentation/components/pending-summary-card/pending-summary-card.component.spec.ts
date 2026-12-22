import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { pendingSummaryItem } from '../../pending-summary-repository.fake';
import {
  PendingSummaryCardComponent,
  PendingSummaryLoad,
  pendingSummaryLink,
} from './pending-summary-card.component';

describe('PendingSummaryCardComponent', () => {
  let fixture: ComponentFixture<PendingSummaryCardComponent>;
  let element: HTMLElement;

  async function render(load: PendingSummaryLoad, amountsHidden = false): Promise<void> {
    fixture = TestBed.createComponent(PendingSummaryCardComponent);
    fixture.componentRef.setInput('load', load);
    fixture.componentRef.setInput('amountsHidden', amountsHidden);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function query(testId: string): HTMLElement | null {
    return element.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function text(testId: string): string {
    return query(testId)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('shows the total, the high priority ones and the top items linked to their origin', async () => {
    await render({
      status: 'ready',
      summary: {
        total: 5,
        high: 2,
        top: [
          pendingSummaryItem(),
          pendingSummaryItem({
            kind: 'cardInterest',
            key: 'card:9',
            targetType: 'cardStatement',
            targetId: 9,
            title: 'Visa',
            amount: 30_000,
          }),
          pendingSummaryItem({
            kind: 'uncategorized',
            key: 'tx:4',
            targetType: 'transaction',
            targetId: 4,
            optional: true,
            amount: null,
          }),
        ],
      },
    });

    expect(text('pending-summary-total')).toContain('5 pending items need action');
    expect(text('pending-summary-high')).toBe('2 high priority');
    const links = [...element.querySelectorAll('[data-testid="pending-summary-item"] a')].map(
      (link) => link.getAttribute('href'),
    );
    expect(links).toEqual([
      '/recurrences/upcoming?occurrence=101',
      '/accounts/9/statement',
      '/transactions/4',
    ]);
    expect(query('pending-summary-open')?.getAttribute('href')).toBe('/pending');
  });

  it('hides the amounts when the person asked to', async () => {
    await render(
      { status: 'ready', summary: { total: 1, high: 1, top: [pendingSummaryItem()] } },
      true,
    );

    expect(text('pending-summary-item')).toContain('•••••');
    expect(text('pending-summary-item')).not.toContain('4,500,000');
  });

  it('says when there is nothing pending and when it could not load', async () => {
    await render({ status: 'ready', summary: { total: 0, high: 0, top: [] } });
    expect(query('pending-summary-empty')).not.toBeNull();

    fixture.componentRef.setInput('load', { status: 'error', message: 'x' });
    fixture.detectChanges();
    expect(query('pending-summary-error')).not.toBeNull();
  });

  it('opens the GMF month and the account of a reconciliation', () => {
    expect(
      pendingSummaryLink(pendingSummaryItem({ targetType: 'gmf', date: '2026-11-03' })),
    ).toEqual({
      commands: ['/accounts', 'gmf'],
      queryParams: { month: '2026-11' },
    });
    expect(
      pendingSummaryLink(pendingSummaryItem({ targetType: 'reconciliation', accountId: 4 })),
    ).toEqual({ commands: ['/accounts', 4, 'edit'] });
  });
});
