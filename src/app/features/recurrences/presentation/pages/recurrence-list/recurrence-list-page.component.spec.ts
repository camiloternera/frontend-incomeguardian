import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import {
  FakeRecurrenceRepository,
  fakeRecurrencesRoutes,
  sampleRecurring,
} from '../../recurrence-repository.fake';

describe('RecurrenceListPageComponent', () => {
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

  it('shows each rule with its next date and the counts the API returns', async () => {
    fake.items = [
      sampleRecurring({ overdueCount: 2 }),
      sampleRecurring({ id: 8, name: 'Gym', status: 'paused', nextDate: null }),
    ];
    const { element } = await open('/recurrences');

    const rows = element.querySelectorAll('[data-testid="recurrence-row"]');
    expect(rows).toHaveLength(2);
    expect(text(rows[0] as HTMLElement)).toContain('Arriendo');
    expect(text(query(rows[0] as HTMLElement, 'recurrence-overdue'))).toBe('2 overdue');
    expect(query(rows[1] as HTMLElement, 'recurrence-paused')).not.toBeNull();
    expect(rows[0].querySelector('a')?.getAttribute('href')).toBe('/recurrences/7');
  });

  it('explains how to start when there are no rules', async () => {
    fake.items = [];
    const { element } = await open('/recurrences');

    expect(query(element, 'recurrence-list-empty')).not.toBeNull();
    expect(query(element, 'recurrence-new')?.getAttribute('href')).toBe('/recurrences/new');
  });
});
