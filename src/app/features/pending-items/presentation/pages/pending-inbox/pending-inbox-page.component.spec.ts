import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { PendingError, PendingErrorCode } from '../../../domain/pending-error';
import {
  FakePendingRepository,
  fakePendingRoutes,
  samplePendingItem,
} from '../../pending-repository.fake';
import { pendingLink } from '../../pending-link';

describe('PendingInboxPageComponent', () => {
  let fake: FakePendingRepository;

  async function open(url = '/pending') {
    const harness = await RouterTestingHarness.create(url);
    await settle(harness);

    return { harness, element: harness.routeNativeElement as HTMLElement };
  }

  async function settle(harness: RouterTestingHarness): Promise<void> {
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  function query(element: HTMLElement | null, testId: string): HTMLElement | null {
    return element?.querySelector<HTMLElement>(`[data-testid="${testId}"]`) ?? null;
  }

  function text(element: HTMLElement | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function items(element: HTMLElement): HTMLElement[] {
    return [...element.querySelectorAll<HTMLElement>('[data-testid="pending-item"]')];
  }

  beforeEach(async () => {
    localStorage.clear();
    fake = new FakePendingRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakePendingRoutes(fake))],
    }).compileComponents();
  });

  it('lists the items in the order of the API, sorted by priority by default', async () => {
    const { element } = await open();

    expect(fake.queries[0]).toEqual({ types: [], accountId: null, sort: 'priority' });
    expect(items(element).map((item) => item.dataset['kind'])).toEqual([
      'recurringOverdue',
      'draft',
      'uncategorized',
    ]);
    expect(text(query(items(element)[0], 'pending-priority'))).toBe('High');
    expect(text(query(items(element)[0], 'pending-when'))).toContain('2 days ago');
  });

  it('counts only what needs action and marks uncategorized as optional', async () => {
    const { element } = await open();

    expect(text(query(element, 'pending-total'))).toContain('2 pending items need action');
    expect(query(items(element)[2], 'pending-optional')).not.toBeNull();
    expect(query(items(element)[0], 'pending-optional')).toBeNull();
    expect(text(query(element, 'pending-uncategorized-total'))).toContain('12');
  });

  it('links each item to the screen of its origin', async () => {
    const { element } = await open();

    expect(items(element)[0].querySelector('a')?.getAttribute('href')).toBe(
      '/recurrences/upcoming?occurrence=101',
    );
    expect(items(element)[1].querySelector('a')?.getAttribute('href')).toBe('/transactions');
    expect(items(element)[2].querySelector('a')?.getAttribute('href')).toBe('/transactions/44');
  });

  it('filters by type, account and sort through the query string', async () => {
    const { harness, element } = await open('/pending?types=draft,gmf&account=2&sort=date');

    expect(fake.queries.at(-1)).toEqual({ types: ['draft', 'gmf'], accountId: 2, sort: 'date' });
    expect(query(element, 'pending-filter-draft')?.getAttribute('aria-pressed')).toBe('true');

    query(element, 'pending-filter-draft')!.click();
    await settle(harness);
    expect(TestBed.inject(Router).url).toBe('/pending?types=gmf&account=2&sort=date');
    expect(fake.queries.at(-1)?.types).toEqual(['gmf']);
  });

  it('ignores unknown types and sorts in the query string', async () => {
    await open('/pending?types=draft,unknown&sort=random');

    expect(fake.queries.at(-1)).toEqual({ types: ['draft'], accountId: null, sort: 'priority' });
  });

  it('shows the empty state', async () => {
    fake.result = { items: [], counts: [], uncategorizedTotal: 0 };
    const { element } = await open();

    expect(query(element, 'pending-empty')).not.toBeNull();
  });

  it('shows the translated error', async () => {
    fake.failWith = new PendingError(
      "The pending item type isn't valid.",
      PendingErrorCode.TypeInvalid,
    );
    const { element } = await open();

    expect(text(query(element, 'pending-error'))).toContain("The pending item type isn't valid.");
  });
});

describe('pendingLink', () => {
  it('opens the origin of every target type', () => {
    expect(pendingLink(samplePendingItem({ targetType: 'cardStatement', targetId: 9 }))).toEqual({
      commands: ['/accounts', 9, 'statement'],
    });
    expect(
      pendingLink(samplePendingItem({ targetType: 'gmf', targetId: 12, date: '2026-11-03' })),
    ).toEqual({
      commands: ['/accounts', 'gmf'],
      queryParams: { month: '2026-11' },
    });
    expect(
      pendingLink(samplePendingItem({ targetType: 'reconciliation', targetId: 31, accountId: 4 })),
    ).toEqual({
      commands: ['/accounts', 4, 'edit'],
    });
  });
});
