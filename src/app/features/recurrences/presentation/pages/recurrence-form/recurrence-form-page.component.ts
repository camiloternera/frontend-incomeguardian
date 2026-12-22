import { formatDate } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { finalize, startWith } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { ThemeService } from '@core/theme/theme.service';
import { notBlank } from '@shared/forms/not-blank.validator';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import {
  ConvertTransactionToRecurringUseCase,
  GetRecurringMovementUseCase,
  ListRecurrenceAccountsUseCase,
  ListRecurrenceCategoriesUseCase,
  SaveRecurringMovementUseCase,
} from '../../../application/recurrence-use-cases';
import {
  AMOUNT_MODES,
  AmountMode,
  FREQUENCIES,
  Frequency,
  RECURRENCE_TYPES,
  RECURRING_DESCRIPTION_MAX_LENGTH,
  RECURRING_NAME_MAX_LENGTH,
  RECURRING_REMINDER_MAX_DAYS,
  RecurrenceAccountOption,
  RecurrenceCategoryOption,
  RecurrenceType,
  RecurringMovement,
  accountsOf,
  dayRange,
  flagsOf,
  isRecurrenceType,
  todayInColombia,
} from '../../../domain/recurrence';
import { RecurrenceError } from '../../../domain/recurrence-error';

/** Qué hace el formulario: crear, editar una regla o convertir un movimiento existente. */
type FormMode = 'create' | 'edit' | 'convert';

function parseId(value: string | null): number | null {
  return value && /^\d+$/.test(value) ? Number(value) : null;
}

/**
 * Crear o editar una regla recurrente, o convertir un movimiento existente en recurrente (`?fromTransaction=`): en ese
 * caso el tipo, las cuentas, la categoría y el valor salen del movimiento, que queda como la primera ocurrencia
 * confirmada. Crear o editar una regla no cambia saldos.
 */
@Component({
  selector: 'app-recurrence-form-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    DatePickerComponent,
    MoneyInputDirective,
  ],
  templateUrl: './recurrence-form-page.component.html',
})
export class RecurrenceFormPageComponent {
  private readonly getRecurring = inject(GetRecurringMovementUseCase);
  private readonly saveRecurring = inject(SaveRecurringMovementUseCase);
  private readonly convert = inject(ConvertTransactionToRecurringUseCase);
  private readonly listAccounts = inject(ListRecurrenceAccountsUseCase);
  private readonly listCategories = inject(ListRecurrenceCategoriesUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly theme = inject(ThemeService).theme;
  protected readonly locale = inject(LanguageService).language;
  protected readonly today = todayInColombia();
  protected readonly types = RECURRENCE_TYPES;
  protected readonly amountModes = AMOUNT_MODES;
  protected readonly frequencies = FREQUENCIES;
  protected readonly nameMax = RECURRING_NAME_MAX_LENGTH;
  protected readonly descriptionMax = RECURRING_DESCRIPTION_MAX_LENGTH;
  protected readonly reminderMax = RECURRING_REMINDER_MAX_DAYS;
  protected readonly weekdays = [1, 2, 3, 4, 5, 6, 7];
  protected readonly months = Array.from({ length: 12 }, (_, index) => index + 1);
  protected readonly monthDays = Array.from({ length: 31 }, (_, index) => index + 1);

  protected readonly mode = signal<FormMode>('create');
  protected readonly ruleId = signal<number | null>(null);
  protected readonly transactionId = signal<number | null>(null);
  /** Tipo del movimiento a convertir, si llegó en la dirección: solo decide qué marcas se muestran. */
  protected readonly transactionType = signal<RecurrenceType | null>(null);
  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly isSaving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly submitted = signal(false);
  protected readonly accounts = signal<RecurrenceAccountOption[]>([]);
  protected readonly categories = signal<RecurrenceCategoryOption[]>([]);

  protected readonly form = this.fb.group({
    name: ['', [notBlank]],
    description: [''],
    type: this.fb.control<RecurrenceType>('expense'),
    fromAccountId: this.fb.control<number | null>(null),
    toAccountId: this.fb.control<number | null>(null),
    categoryId: this.fb.control<number | null>(null),
    amountMode: this.fb.control<AmountMode>('fixed'),
    expectedAmount: [''],
    frequency: this.fb.control<Frequency>('monthly'),
    expectedDay: this.fb.control<number | null>(Number(this.today.slice(8, 10))),
    expectedMonth: this.fb.control<number>(Number(this.today.slice(5, 7))),
    startDate: [this.today, [Validators.required]],
    endDate: [''],
    reminderDaysBefore: this.fb.control<number>(3),
    isObligation: [false],
    drivesIncomeHorizon: [false],
  });

  private readonly type = toSignal(
    this.form.controls.type.valueChanges.pipe(startWith(this.form.controls.type.value)),
    {
      requireSync: true,
    },
  );
  private readonly amountMode = toSignal(
    this.form.controls.amountMode.valueChanges.pipe(startWith(this.form.controls.amountMode.value)),
    { requireSync: true },
  );
  private readonly frequency = toSignal(
    this.form.controls.frequency.valueChanges.pipe(startWith(this.form.controls.frequency.value)),
    { requireSync: true },
  );

  protected readonly fields = computed(() => accountsOf(this.type()));
  /** Al convertir sin conocer el tipo se muestran ambas marcas: el backend ignora la que no aplica. */
  protected readonly flags = computed(() => {
    const type = this.mode() === 'convert' ? this.transactionType() : this.type();

    return type ? flagsOf(type) : { obligation: true, horizon: true };
  });
  protected readonly isVariable = computed(() => this.amountMode() === 'variable');
  protected readonly isWeekly = computed(() => this.frequency() === 'weekly');
  protected readonly isAnnual = computed(() => this.frequency() === 'annual');
  protected readonly dayOptions = computed(() => {
    const { min, max } = dayRange(this.frequency());

    return Array.from({ length: max - min + 1 }, (_, index) => min + index);
  });
  protected readonly activeAccounts = computed(() =>
    this.accounts().filter((account) => account.isActive),
  );

  constructor() {
    const route = inject(ActivatedRoute).snapshot;
    const ruleId = parseId(route.paramMap.get('id'));
    const transactionId = parseId(route.queryParamMap.get('fromTransaction'));
    const transactionType = route.queryParamMap.get('type');

    this.listAccounts
      .execute()
      .subscribe({
        next: (accounts) => this.accounts.set(accounts),
        error: () => this.accounts.set([]),
      });
    this.form.controls.type.valueChanges
      .pipe(startWith(this.form.controls.type.value))
      .subscribe((type) => this.loadCategories(type));
    this.form.controls.frequency.valueChanges.subscribe((frequency) => {
      const { min, max } = dayRange(frequency);
      const day = this.form.controls.expectedDay.value;

      if (day === null || day < min || day > max) {
        this.form.controls.expectedDay.setValue(min);
      }
    });

    if (ruleId !== null) {
      this.mode.set('edit');
      this.ruleId.set(ruleId);
      this.getRecurring.execute(ruleId).subscribe({
        next: (rule) => {
          this.fill(rule);
          this.status.set('ready');
        },
        error: (error: unknown) => {
          this.error.set(this.messageOf(error));
          this.status.set('error');
        },
      });
      return;
    }

    if (transactionId !== null) {
      this.mode.set('convert');
      this.transactionId.set(transactionId);
      this.transactionType.set(isRecurrenceType(transactionType) ? transactionType : null);
      // El día lo toma el backend del movimiento salvo que la persona lo cambie.
      this.form.controls.expectedDay.setValue(null);
      this.form.controls.reminderDaysBefore.setValue(0);
    }

    this.status.set('ready');
  }

  protected weekdayName(day: number): string {
    return this.transloco.translate(`recurrences.weekdays.${day}`);
  }

  protected monthName(month: number): string {
    return formatDate(`2000-${String(month).padStart(2, '0')}-01T00:00:00`, 'MMMM', this.locale());
  }

  protected invalid(control: 'name' | 'expectedAmount' | 'startDate'): boolean {
    if (!this.submitted()) {
      return false;
    }

    if (control === 'expectedAmount') {
      return (
        this.mode() !== 'convert' &&
        !this.isVariable() &&
        !(Number(this.form.controls.expectedAmount.value) > 0)
      );
    }

    return this.mode() !== 'convert' && this.form.controls[control].invalid;
  }

  protected submit(): void {
    if (this.isSaving()) {
      return;
    }

    this.submitted.set(true);
    this.error.set(null);

    if (this.mode() === 'convert') {
      this.submitConvert();
      return;
    }

    if (this.invalid('name') || this.invalid('expectedAmount') || this.invalid('startDate')) {
      return;
    }

    const value = this.form.getRawValue();
    this.isSaving.set(true);
    this.saveRecurring
      .execute(this.ruleId(), {
        name: value.name,
        description: value.description,
        type: value.type,
        fromAccountId: value.fromAccountId,
        toAccountId: value.toAccountId,
        categoryId: value.categoryId,
        expectedAmount: value.expectedAmount === '' ? null : Number(value.expectedAmount),
        amountMode: value.amountMode,
        frequency: value.frequency,
        expectedDay: value.expectedDay ?? 1,
        expectedMonth: value.expectedMonth,
        startDate: value.startDate,
        endDate: value.endDate || null,
        reminderDaysBefore: value.reminderDaysBefore,
        isObligation: value.isObligation,
        drivesIncomeHorizon: value.drivesIncomeHorizon,
      })
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: (rule) => void this.router.navigate(['/recurrences', rule.id]),
        error: (error: unknown) => this.error.set(this.messageOf(error)),
      });
  }

  private submitConvert(): void {
    const value = this.form.getRawValue();
    const transactionId = this.transactionId()!;

    this.isSaving.set(true);
    this.convert
      .execute(transactionId, {
        name: value.name,
        frequency: value.frequency,
        amountMode: value.amountMode,
        expectedDay: value.expectedDay,
        reminderDaysBefore: value.reminderDaysBefore,
        isObligation: value.isObligation,
        drivesIncomeHorizon: value.drivesIncomeHorizon,
        endDate: value.endDate || null,
      })
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: (rule) => void this.router.navigate(['/recurrences', rule.id]),
        error: (error: unknown) => this.error.set(this.messageOf(error)),
      });
  }

  private fill(rule: RecurringMovement): void {
    this.form.reset({
      name: rule.name,
      description: rule.description ?? '',
      type: rule.type,
      fromAccountId: rule.fromAccountId,
      toAccountId: rule.toAccountId,
      categoryId: rule.categoryId,
      amountMode: rule.amountMode,
      expectedAmount: rule.expectedAmount === null ? '' : String(rule.expectedAmount),
      frequency: rule.frequency,
      expectedDay: rule.expectedDay,
      expectedMonth: rule.expectedMonth ?? 1,
      startDate: rule.startDate,
      endDate: rule.endDate ?? '',
      reminderDaysBefore: rule.reminderDaysBefore,
      isObligation: rule.isObligation,
      drivesIncomeHorizon: rule.drivesIncomeHorizon,
    });
    // El tipo no cambia después de crear la regla (el backend lo rechaza).
    this.form.controls.type.disable({ emitEvent: false });
  }

  private loadCategories(type: RecurrenceType): void {
    this.listCategories
      .execute(type)
      .subscribe({
        next: (items) => this.categories.set(items),
        error: () => this.categories.set([]),
      });
  }

  private messageOf(error: unknown): string {
    return error instanceof RecurrenceError
      ? error.message
      : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}
