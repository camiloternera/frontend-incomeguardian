import { Component, computed, inject, input, output, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Observable, finalize } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import {
  AdjustOccurrenceUseCase,
  ConfirmOccurrenceUseCase,
  LinkOccurrenceUseCase,
  ListLinkCandidatesUseCase,
  ListRecurrenceCategoriesUseCase,
  SetOccurrenceStatusUseCase,
  SnoozeOccurrenceUseCase,
} from '../../../application/recurrence-use-cases';
import {
  LinkCandidate,
  OccurrenceConfirmation,
  OccurrenceConfirmationDraft,
  RECURRING_NOTE_MAX_LENGTH,
  RecurrenceAccountOption,
  RecurrenceCategoryOption,
  RecurringOccurrence,
  accountsOf,
  plusDays,
  todayInColombia,
} from '../../../domain/recurrence';
import { RecurrenceError } from '../../../domain/recurrence-error';
import { formatAmount, formatDay } from '../../recurrence-format';

/** Acción abierta en la tarjeta: cada una despliega su propio formulario corto. */
type Mode = 'none' | 'confirm' | 'skip' | 'snooze' | 'adjust' | 'link';

/** Valor de la categoría elegida al confirmar: `''` deja la de la regla y `'none'` registra sin categoría. */
type CategoryChoice = '' | 'none' | number;

/**
 * Una ocurrencia (movimiento previsto) con sus acciones. Nada de lo que muestra cambia saldos: solo «Confirmar» registra
 * el movimiento real. Vencida, diferencia y días restantes llegan calculados del backend.
 */
@Component({
  selector: 'app-occurrence-card',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    DatePickerComponent,
    MoneyInputDirective,
  ],
  templateUrl: './occurrence-card.component.html',
  host: { class: 'block' },
})
export class OccurrenceCardComponent {
  private readonly confirmOccurrence = inject(ConfirmOccurrenceUseCase);
  private readonly setStatus = inject(SetOccurrenceStatusUseCase);
  private readonly snoozeOccurrence = inject(SnoozeOccurrenceUseCase);
  private readonly adjustOccurrence = inject(AdjustOccurrenceUseCase);
  private readonly linkOccurrence = inject(LinkOccurrenceUseCase);
  private readonly listCandidates = inject(ListLinkCandidatesUseCase);
  private readonly listCategories = inject(ListRecurrenceCategoriesUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly occurrence = input.required<RecurringOccurrence>();
  /** Cuentas activas para cambiar la cuenta al confirmar. */
  readonly accounts = input<readonly RecurrenceAccountOption[]>([]);
  /** Muestra el nombre de la regla (en el detalle de la regla sobra). */
  readonly showName = input(true);

  /** La ocurrencia cambió (omitida, pospuesta, ajustada, vinculada o reabierta). */
  readonly changed = output<RecurringOccurrence>();
  /** Se registró (o ya existía) el movimiento real. */
  readonly confirmed = output<OccurrenceConfirmation>();

  protected readonly locale = inject(LanguageService).language;
  protected readonly today = todayInColombia();
  protected readonly tomorrow = plusDays(this.today, 1);
  protected readonly noteMax = RECURRING_NOTE_MAX_LENGTH;

  protected readonly mode = signal<Mode>('none');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly categories = signal<RecurrenceCategoryOption[]>([]);
  protected readonly candidates = signal<LinkCandidate[] | null>(null);

  protected readonly confirmForm = this.fb.group({
    amount: [''],
    date: [''],
    fromAccountId: this.fb.control<number | null>(null),
    toAccountId: this.fb.control<number | null>(null),
    category: this.fb.control<CategoryChoice>(''),
    description: [''],
  });
  protected readonly skipForm = this.fb.group({
    status: this.fb.control<'skipped' | 'cancelled'>('skipped'),
    note: [''],
  });
  protected readonly snoozeForm = this.fb.group({ until: [''] });
  protected readonly adjustForm = this.fb.group({
    expectedDate: [''],
    expectedAmount: [''],
    note: [''],
  });
  protected readonly linkForm = this.fb.group({
    transactionId: this.fb.control<number | null>(null),
  });

  protected readonly fields = computed(() => accountsOf(this.occurrence().type));
  protected readonly pending = computed(() => this.occurrence().status === 'pending');
  /** Sin valor esperado (variable) no hay confirmación de un toque: el valor es obligatorio. */
  protected readonly needsAmount = computed(() => this.occurrence().expectedAmount === null);
  protected readonly activeAccounts = computed(() =>
    this.accounts().filter((account) => account.isActive),
  );

  protected money(amount: number): string {
    return formatAmount(amount, this.occurrence().currency, this.locale());
  }

  protected day(value: string): string {
    return formatDay(value, this.locale());
  }

  protected abs(value: number): number {
    return Math.abs(value);
  }

  protected open(mode: Mode): void {
    const occurrence = this.occurrence();
    this.error.set(null);

    if (this.mode() === mode) {
      this.mode.set('none');
      return;
    }

    switch (mode) {
      case 'confirm':
        this.confirmForm.reset({
          amount: occurrence.expectedAmount === null ? '' : String(occurrence.expectedAmount),
          // La fecha real propuesta es hoy; la esperada se conserva en la ocurrencia.
          date: this.today,
          fromAccountId: occurrence.fromAccountId,
          toAccountId: occurrence.toAccountId,
          category: '',
          description: '',
        });
        this.listCategories
          .execute(occurrence.type)
          .subscribe({
            next: (items) => this.categories.set(items),
            error: () => this.categories.set([]),
          });
        break;
      case 'skip':
        this.skipForm.reset({ status: 'skipped', note: '' });
        break;
      case 'snooze':
        this.snoozeForm.reset({ until: occurrence.snoozedUntil ?? '' });
        break;
      case 'adjust':
        this.adjustForm.reset({
          expectedDate: occurrence.expectedDate,
          expectedAmount:
            occurrence.expectedAmount === null ? '' : String(occurrence.expectedAmount),
          note: occurrence.note ?? '',
        });
        break;
      case 'link':
        this.linkForm.reset({ transactionId: null });
        this.candidates.set(null);
        this.listCandidates.execute(occurrence).subscribe({
          next: (items) => this.candidates.set(items),
          error: () => this.candidates.set([]),
        });
        break;
    }

    this.mode.set(mode);
  }

  /** Pone la fecha esperada como fecha real: el movimiento sí ocurrió ese día y se registra tarde. */
  protected useExpectedDate(): void {
    this.confirmForm.controls.date.setValue(this.occurrence().expectedDate);
  }

  /**
   * Confirmación de un toque con los valores de la ocurrencia. Atrasada, primero se muestra el formulario con la fecha
   * real: pudo ocurrir hoy (un salario que llegó tarde) o el día esperado, y eso solo lo sabe la persona.
   */
  protected quickConfirm(): void {
    if (this.needsAmount() || this.occurrence().isOverdue) {
      this.open('confirm');
      return;
    }

    this.run(this.confirmOccurrence.execute(this.occurrence().id), (result) =>
      this.confirmed.emit(result),
    );
  }

  /** Confirma con lo que la persona cambió; lo demás lo completa el backend con los valores de la ocurrencia. */
  protected submitConfirm(): void {
    const occurrence = this.occurrence();
    const value = this.confirmForm.getRawValue();
    const amount = value.amount === '' ? null : Number(value.amount);

    if (this.needsAmount() && (amount === null || !(amount > 0))) {
      this.error.set(this.transloco.translate('recurrences.occurrence.amountRequired'));
      return;
    }

    const draft: OccurrenceConfirmationDraft = {
      amount: amount !== null && amount !== occurrence.expectedAmount ? amount : null,
      date: value.date || null,
      fromAccountId: value.fromAccountId !== occurrence.fromAccountId ? value.fromAccountId : null,
      toAccountId: value.toAccountId !== occurrence.toAccountId ? value.toAccountId : null,
      categoryId: typeof value.category === 'number' ? value.category : null,
      description: value.description || null,
      withoutCategory: value.category === 'none',
      // Con un movimiento anterior, este formulario solo se abre desde «Registrar otro movimiento».
      ...(occurrence.previousMovement ? { createAnother: true } : {}),
    };

    this.run(this.confirmOccurrence.execute(occurrence.id, draft), (result) =>
      this.confirmed.emit(result),
    );
  }

  protected submitSkip(): void {
    const value = this.skipForm.getRawValue();
    this.run(this.setStatus.execute(this.occurrence().id, value.status, value.note), (result) =>
      this.changed.emit(result),
    );
  }

  protected reopen(): void {
    this.run(this.setStatus.execute(this.occurrence().id, 'pending'), (result) =>
      this.changed.emit(result),
    );
  }

  protected submitSnooze(clear = false): void {
    const until = clear ? null : this.snoozeForm.controls.until.value || null;

    if (!clear && !until) {
      this.error.set(this.transloco.translate('recurrences.occurrence.snoozeRequired'));
      return;
    }

    this.run(this.snoozeOccurrence.execute(this.occurrence().id, until), (result) =>
      this.changed.emit(result),
    );
  }

  protected submitAdjust(): void {
    const occurrence = this.occurrence();
    const value = this.adjustForm.getRawValue();
    const amount = value.expectedAmount === '' ? null : Number(value.expectedAmount);

    this.run(
      this.adjustOccurrence.execute(occurrence.id, {
        expectedDate:
          value.expectedDate && value.expectedDate !== occurrence.expectedDate
            ? value.expectedDate
            : null,
        expectedAmount: amount !== null && amount !== occurrence.expectedAmount ? amount : null,
        note: value.note,
      }),
      (result) => this.changed.emit(result),
    );
  }

  protected submitLink(): void {
    const transactionId = this.linkForm.controls.transactionId.value;

    if (transactionId === null) {
      this.error.set(this.transloco.translate('recurrences.occurrence.linkRequired'));
      return;
    }

    this.run(this.linkOccurrence.execute(this.occurrence().id, transactionId), (result) =>
      this.changed.emit(result),
    );
  }

  /** Vuelve a confirmar la ocurrencia reabierta con el movimiento real que ya existe: no crea otro. */
  protected reusePrevious(transactionId: number): void {
    this.run(this.linkOccurrence.execute(this.occurrence().id, transactionId), (result) =>
      this.changed.emit(result),
    );
  }

  private run<T>(request: Observable<T>, done: (value: T) => void): void {
    if (this.busy()) {
      return;
    }

    this.busy.set(true);
    this.error.set(null);
    request.pipe(finalize(() => this.busy.set(false))).subscribe({
      next: (value) => {
        this.mode.set('none');
        done(value);
      },
      error: (error: unknown) =>
        this.error.set(
          error instanceof RecurrenceError
            ? error.message
            : this.transloco.translate(GENERIC_ERROR_KEY),
        ),
    });
  }
}
