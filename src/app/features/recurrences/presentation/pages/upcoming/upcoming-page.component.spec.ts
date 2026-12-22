import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import {
  FakeRecurrenceRepository,
  fakeRecurrencesRoutes,
  sampleOccurrence,
} from '../../recurrence-repository.fake';

describe('UpcomingPageComponent', () => {
  let fake: FakeRecurrenceRepository;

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

  function query(element: HTMLElement, testId: string): HTMLElement | null {
    return element.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function text(element: HTMLElement | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  beforeEach(async () => {
    localStorage.clear();
    fake = new FakeRecurrenceRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakeRecurrencesRoutes(fake))],
    }).compileComponents();
  });

  it('groups overdue, today and upcoming occurrences with the flags of the API', async () => {
    fake.upcoming = [
      sampleOccurrence({ id: 1, isOverdue: true, daysUntil: -2 }),
      sampleOccurrence({ id: 2, isDueToday: true, daysUntil: 0 }),
      sampleOccurrence({ id: 3 }),
    ];
    const { element } = await open('/recurrences/upcoming');

    expect(fake.calls[0]).toEqual({ action: 'occurrences', args: { status: 'pending', days: 30 } });
    expect(
      query(element, 'upcoming-group-overdue')?.querySelectorAll('[data-testid="occurrence"]'),
    ).toHaveLength(1);
    expect(
      query(element, 'upcoming-group-today')?.querySelectorAll('[data-testid="occurrence"]'),
    ).toHaveLength(1);
    expect(
      query(element, 'upcoming-group-upcoming')?.querySelectorAll('[data-testid="occurrence"]'),
    ).toHaveLength(1);
  });

  it('filters by the account of the query string', async () => {
    await open('/recurrences/upcoming?account=2');

    expect(fake.calls[0]).toEqual({
      action: 'occurrences',
      args: { status: 'pending', days: 30, accountId: 2 },
    });
  });

  it('announces the confirmation, links the movement and reloads', async () => {
    const { harness, element } = await open('/recurrences/upcoming');

    query(element, 'occurrence-confirm')!.click();
    await settle(harness);

    expect(text(query(element, 'upcoming-confirmed'))).toContain('“Arriendo” was recorded.');
    expect(query(element, 'upcoming-confirmed')?.querySelector('a')?.getAttribute('href')).toBe(
      '/transactions/900',
    );
    expect(fake.calls.filter((call) => call.action === 'occurrences')).toHaveLength(2);
  });

  it('shows an empty state for the next 30 days', async () => {
    fake.upcoming = [];
    const { element } = await open('/recurrences/upcoming');

    expect(text(query(element, 'upcoming-empty'))).toContain('30 days');
  });

  it('looks as far as the longest reminder when it opens a linked occurrence', async () => {
    await open('/recurrences/upcoming?occurrence=7');

    expect(fake.calls[0]).toEqual({ action: 'occurrences', args: { status: 'pending', days: 60 } });
  });
});
