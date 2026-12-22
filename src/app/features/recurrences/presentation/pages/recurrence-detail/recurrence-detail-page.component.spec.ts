import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { RecurrenceError, RecurrenceErrorCode } from '../../../domain/recurrence-error';
import {
  FakeRecurrenceRepository,
  fakeRecurrencesRoutes,
  sampleOccurrence,
  sampleRecurring,
} from '../../recurrence-repository.fake';

describe('RecurrenceDetailPageComponent', () => {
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

  it('pauses and resumes the rule', async () => {
    const { harness, element } = await open('/recurrences/7');

    query(element, 'recurrence-toggle-pause')!.click();
    await settle(harness);

    expect(fake.calls).toContainEqual({ action: 'pause', args: 7 });
    expect(query(element, 'recurrence-detail-paused')).not.toBeNull();
  });

  it('offers to pause instead when the rule has history and cannot be deleted', async () => {
    const { harness, element } = await open('/recurrences/7');

    query(element, 'recurrence-delete')!.click();
    await settle(harness);
    fake.failWith = new RecurrenceError(
      'This recurring movement has history.',
      RecurrenceErrorCode.HasHistory,
    );
    query(element, 'recurrence-delete-yes')!.click();
    await settle(harness);

    expect(text(query(element, 'recurrence-action-error'))).toContain('has history');
    query(element, 'recurrence-pause-instead')!.click();
    await settle(harness);
    expect(fake.calls).toContainEqual({ action: 'pause', args: 7 });
  });

  it('shows the occurrence history from the newest', async () => {
    fake.items = [
      sampleRecurring({
        occurrences: [
          sampleOccurrence({
            id: 1,
            expectedDate: '2026-10-25',
            status: 'confirmed',
            transactionId: 80,
          }),
          sampleOccurrence({ id: 2, expectedDate: '2026-11-25', status: 'skipped' }),
        ],
      }),
    ];
    const { element } = await open('/recurrences/7');

    const cards = element.querySelectorAll('[data-testid="occurrence"]');
    expect(cards).toHaveLength(2);
    expect(text(query(cards[0] as HTMLElement, 'occurrence-status'))).toBe('Skipped');
  });
});
