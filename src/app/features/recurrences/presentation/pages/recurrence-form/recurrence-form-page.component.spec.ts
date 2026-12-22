import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { FakeRecurrenceRepository, fakeRecurrencesRoutes } from '../../recurrence-repository.fake';

describe('RecurrenceFormPageComponent', () => {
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

  async function type(
    harness: RouterTestingHarness,
    field: HTMLElement,
    value: string,
  ): Promise<void> {
    (field as HTMLInputElement).value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
    await settle(harness);
  }

  beforeEach(async () => {
    localStorage.clear();
    fake = new FakeRecurrenceRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakeRecurrencesRoutes(fake))],
    }).compileComponents();
  });

  it('validates the name and the amount before saving', async () => {
    const { harness, element } = await open('/recurrences/new');

    query(element, 'recurrence-form')!.dispatchEvent(new Event('submit'));
    await settle(harness);

    expect(query(element, 'recurrence-name-error')).not.toBeNull();
    expect(query(element, 'recurrence-amount-error')).not.toBeNull();
    expect(fake.calls.some((call) => call.action === 'create')).toBe(false);
  });

  it('creates the rule and opens its detail', async () => {
    const { harness, element } = await open('/recurrences/new');

    await type(harness, query(element, 'recurrence-name')!, 'Arriendo');
    await type(harness, query(element, 'recurrence-amount')!, '1500000');
    query(element, 'recurrence-form')!.dispatchEvent(new Event('submit'));
    await settle(harness);
    await settle(harness);

    const call = fake.calls.find((item) => item.action === 'create');
    expect(call?.args).toEqual(
      expect.objectContaining({
        name: 'Arriendo',
        type: 'expense',
        expectedAmount: 1_500_000,
        frequency: 'monthly',
        toAccountId: null,
      }),
    );
    expect(TestBed.inject(Router).url).toBe('/recurrences/50');
  });

  it('converts a movement asking only what the movement does not define', async () => {
    const { harness, element } = await open('/recurrences/new?fromTransaction=55&type=income');

    expect(query(element, 'recurrence-from')).toBeNull();
    expect(query(element, 'recurrence-amount')).toBeNull();
    expect(query(element, 'recurrence-obligation')).toBeNull();
    expect(query(element, 'recurrence-horizon')).not.toBeNull();

    query(element, 'recurrence-form')!.dispatchEvent(new Event('submit'));
    await settle(harness);

    expect(fake.calls.find((item) => item.action === 'fromTransaction')?.args).toEqual({
      transactionId: 55,
      draft: expect.objectContaining({
        name: null,
        expectedDay: null,
        reminderDaysBefore: 0,
        frequency: 'monthly',
      }),
    });
  });
});
