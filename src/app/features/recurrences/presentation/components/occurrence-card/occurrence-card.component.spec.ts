import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { OccurrenceConfirmation, RecurringOccurrence, todayInColombia } from '../../../domain/recurrence';
import { RecurrenceError, RecurrenceErrorCode } from '../../../domain/recurrence-error';
import {
  FAKE_RECURRENCE_ACCOUNTS,
  FakeRecurrenceLinkCandidatesRepository,
  FakeRecurrenceRepository,
  provideFakeRecurrences,
  sampleOccurrence,
} from '../../recurrence-repository.fake';
import { OccurrenceCardComponent } from './occurrence-card.component';

describe('OccurrenceCardComponent', () => {
  let fake: FakeRecurrenceRepository;
  let candidates: FakeRecurrenceLinkCandidatesRepository;
  let fixture: ComponentFixture<OccurrenceCardComponent>;
  let element: HTMLElement;
  let confirmed: OccurrenceConfirmation[];
  let changed: RecurringOccurrence[];

  async function render(occurrence: RecurringOccurrence = sampleOccurrence()): Promise<void> {
    fixture = TestBed.createComponent(OccurrenceCardComponent);
    fixture.componentRef.setInput('occurrence', occurrence);
    fixture.componentRef.setInput('accounts', FAKE_RECURRENCE_ACCOUNTS);
    fixture.componentInstance.confirmed.subscribe((value) => confirmed.push(value));
    fixture.componentInstance.changed.subscribe((value) => changed.push(value));
    element = fixture.nativeElement as HTMLElement;
    await settle();
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function query(testId: string): HTMLElement | null {
    return element.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function text(testId: string): string {
    return query(testId)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  async function click(testId: string): Promise<void> {
    query(testId)!.click();
    await settle();
  }

  async function type(testId: string, value: string): Promise<void> {
    const field = query(testId) as HTMLInputElement;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    field.dispatchEvent(new Event('blur'));
    await settle();
  }

  async function submit(testId: string): Promise<void> {
    query(testId)!.dispatchEvent(new Event('submit'));
    await settle();
  }

  beforeEach(async () => {
    localStorage.clear();
    fake = new FakeRecurrenceRepository();
    candidates = new FakeRecurrenceLinkCandidatesRepository();
    confirmed = [];
    changed = [];
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter([]), ...provideFakeRecurrences(fake, candidates)],
    }).compileComponents();
  });

  it('shows the amount and the days left that the API computed', async () => {
    await render();

    expect(text('occurrence-amount')).toContain('1,500,000');
    expect(text('occurrence-when')).toContain('in 3 days');
    expect(query('occurrence-late-income')).toBeNull();
  });

  it('offers to reuse the kept movement of a reopened occurrence instead of confirming with one tap', async () => {
    await render(
      sampleOccurrence({
        unlinkReason: 'unlinked',
        previousMovement: { transactionId: 55, amount: 1_480_000, date: '2026-12-20' },
      }),
    );

    expect(text('occurrence-previous')).toContain('1,480,000');
    expect(query('occurrence-confirm')).toBeNull();
    expect(query('occurrence-edit-confirm')).toBeNull();

    await click('occurrence-reuse-previous');

    expect(fake.calls.at(-1)).toEqual({
      action: 'link',
      args: { occurrenceId: 101, transactionId: 55 },
    });
    expect(changed).toHaveLength(1);
  });

  it('records another movement only after the explicit choice', async () => {
    await render(
      sampleOccurrence({
        previousMovement: { transactionId: 55, amount: 1_480_000, date: '2026-12-20' },
      }),
    );

    await click('occurrence-create-another');
    expect(query('occurrence-another-warning')).not.toBeNull();
    await submit('occurrence-confirm-form');

    expect(fake.calls.at(-1)).toMatchObject({
      action: 'confirm',
      args: { occurrenceId: 101, draft: { createAnother: true } },
    });
    expect(confirmed).toHaveLength(1);
  });

  it('confirms with one tap sending no body, so the backend uses the expected values', async () => {
    await render();

    await click('occurrence-confirm');

    expect(fake.calls.at(-1)).toEqual({
      action: 'confirm',
      args: { occurrenceId: 101, draft: null },
    });
    expect(confirmed[0]).toEqual(expect.objectContaining({ transactionId: 900, replayed: false }));
  });

  it('opens the form instead of confirming a variable occurrence without an amount', async () => {
    await render(sampleOccurrence({ expectedAmount: null, amountMode: 'variable' }));

    expect(query('occurrence-edit-confirm')).toBeNull();
    await click('occurrence-confirm');

    expect(query('occurrence-confirm-form')).not.toBeNull();
    expect(fake.calls.some((call) => call.action === 'confirm')).toBe(false);

    await submit('occurrence-confirm-form');
    expect(text('occurrence-error')).toBe('Enter the real amount to confirm.');
    expect(fake.calls.some((call) => call.action === 'confirm')).toBe(false);

    await type('occurrence-confirm-amount', '230000');
    await submit('occurrence-confirm-form');

    expect(fake.calls.at(-1)).toEqual({
      action: 'confirm',
      args: {
        occurrenceId: 101,
        draft: expect.objectContaining({
          amount: 230_000,
          date: todayInColombia(),
          fromAccountId: null,
          categoryId: null,
          withoutCategory: false,
        }),
      },
    });
    expect(confirmed).toHaveLength(1);
  });

  it('sends only what changed when confirming from the expanded form', async () => {
    await render();

    await click('occurrence-edit-confirm');
    await type('occurrence-confirm-amount', '1480000');
    await submit('occurrence-confirm-form');

    expect(fake.calls.at(-1)?.args).toEqual({
      occurrenceId: 101,
      draft: {
        amount: 1_480_000,
        date: todayInColombia(),
        fromAccountId: null,
        toAccountId: null,
        categoryId: null,
        description: null,
        withoutCategory: false,
      },
    });
  });

  it('skips with a note and has no financial effect beyond the status change', async () => {
    await render();

    await click('occurrence-skip');
    await submit('occurrence-skip-form');

    expect(fake.calls.at(-1)).toEqual({
      action: 'setStatus',
      args: { occurrenceId: 101, status: 'skipped', note: null },
    });
    expect(changed[0].status).toBe('skipped');
  });

  it('cancels when the person says it no longer applies', async () => {
    await render();

    await click('occurrence-skip');
    await click('occurrence-skip-cancelled');
    await submit('occurrence-skip-form');

    expect(fake.calls.at(-1)?.args).toEqual(expect.objectContaining({ status: 'cancelled' }));
  });

  it('requires a date to snooze and can clear the snooze', async () => {
    await render(sampleOccurrence({ snoozedUntil: '2026-12-24' }));

    expect(text('occurrence-snoozed')).toContain('Reminder snoozed until');
    await click('occurrence-snooze');
    await click('occurrence-snooze-clear');

    expect(fake.calls.at(-1)).toEqual({
      action: 'snooze',
      args: { occurrenceId: 101, until: null },
    });
  });

  it('adjusts only the fields that changed', async () => {
    await render();

    await click('occurrence-adjust');
    await type('occurrence-adjust-amount', '1600000');
    await submit('occurrence-adjust-form');

    expect(fake.calls.at(-1)).toEqual({
      action: 'adjust',
      args: {
        occurrenceId: 101,
        adjustment: { expectedDate: null, expectedAmount: 1_600_000, note: null },
      },
    });
  });

  it('lists movements of the same type near the expected date and links the chosen one', async () => {
    await render();

    await click('occurrence-link');

    expect(candidates.requests[0]).toEqual({ from: '2026-12-10', to: '2027-01-09', accountId: 1 });
    const options = element.querySelectorAll('[data-testid="occurrence-link-candidate"]');
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toContain('Pago arriendo');

    options[0].querySelector('input')!.click();
    await settle();
    await submit('occurrence-link-form');

    expect(fake.calls.at(-1)).toEqual({
      action: 'link',
      args: { occurrenceId: 101, transactionId: 700 },
    });
  });

  it('shows the confirmed amount difference and lets the person unlink it', async () => {
    await render(
      sampleOccurrence({
        status: 'confirmed',
        transactionId: 900,
        actualAmount: 1_480_000,
        actualDate: '2026-12-24',
        amountDifference: -20_000,
      }),
    );

    expect(query('occurrence-confirm')).toBeNull();
    expect(text('occurrence-difference')).toContain('20,000');
    expect(query('occurrence-open-transaction')?.getAttribute('href')).toBe('/transactions/900');

    await click('occurrence-reopen');
    expect(fake.calls.at(-1)).toEqual({
      action: 'setStatus',
      args: { occurrenceId: 101, status: 'pending', note: null },
    });
  });

  it('marks an overdue income as late, not as received', async () => {
    await render(
      sampleOccurrence({
        type: 'income',
        projectionRole: 'income',
        isOverdue: true,
        daysUntil: -2,
        expectedDate: '2026-12-20',
      }),
    );

    expect(query('occurrence-late-income')).not.toBeNull();
    expect(text('occurrence-when')).toContain('2 days ago');
  });

  it('shows the translated API error and keeps the card usable', async () => {
    await render();
    fake.failWith = new RecurrenceError(
      'This expected movement is no longer pending.',
      RecurrenceErrorCode.OccurrenceNotPending,
    );

    await click('occurrence-confirm');

    expect(text('occurrence-error')).toBe('This expected movement is no longer pending.');
    expect(confirmed).toHaveLength(0);
  });

  it('asks for the real date of an overdue occurrence, proposing today and keeping the expected one', async () => {
    await render(sampleOccurrence({ isOverdue: true, daysUntil: -3, expectedDate: '2026-01-25' }));

    await click('occurrence-confirm');
    expect(fake.calls.some((call) => call.action === 'confirm')).toBe(false);
    expect(query('occurrence-confirm-form')).not.toBeNull();
    await submit('occurrence-confirm-form');
    expect(fake.calls.at(-1)?.args).toMatchObject({ draft: { date: todayInColombia() } });
  });

  it('can record an overdue occurrence on its expected date', async () => {
    await render(sampleOccurrence({ isOverdue: true, daysUntil: -3, expectedDate: '2026-01-25' }));

    await click('occurrence-confirm');
    await click('occurrence-use-expected-date');
    expect(query('occurrence-use-expected-date')).toBeNull();
    await submit('occurrence-confirm-form');
    expect(fake.calls.at(-1)?.args).toMatchObject({ draft: { date: '2026-01-25' } });
  });
});
