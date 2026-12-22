import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { finalize } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { ThemeService } from '@core/theme/theme.service';
import {
  DeleteRecurringMovementUseCase,
  GetRecurringMovementUseCase,
  ListRecurrenceAccountsUseCase,
  SetRecurringMovementPausedUseCase,
} from '../../../application/recurrence-use-cases';
import { RecurrenceAccountOption, RecurringMovement } from '../../../domain/recurrence';
import { RecurrenceError, RecurrenceErrorCode } from '../../../domain/recurrence-error';
import { OccurrenceCardComponent } from '../../components/occurrence-card/occurrence-card.component';
import { formatAmount, formatDay, scheduleText } from '../../recurrence-format';

/**
 * Detalle de una regla recurrente: sus datos, pausar o reanudar, eliminar (si tiene historial, el backend lo impide y se
 * ofrece pausarla) y el historial de ocurrencias con sus acciones.
 */
@Component({
  selector: 'app-recurrence-detail-page',
  imports: [RouterLink, TranslocoDirective, OccurrenceCardComponent],
  templateUrl: './recurrence-detail-page.component.html',
})
export class RecurrenceDetailPageComponent {
  private readonly getRecurring = inject(GetRecurringMovementUseCase);
  private readonly setPaused = inject(SetRecurringMovementPausedUseCase);
  private readonly deleteRecurring = inject(DeleteRecurringMovementUseCase);
  private readonly listAccounts = inject(ListRecurrenceAccountsUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);

  protected readonly theme = inject(ThemeService).theme;
  protected readonly locale = inject(LanguageService).language;
  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal('');
  protected readonly rule = signal<RecurringMovement | null>(null);
  protected readonly accounts = signal<RecurrenceAccountOption[]>([]);
  protected readonly busy = signal(false);
  protected readonly actionError = signal<string | null>(null);
  /** El backend rechazó eliminar porque hay historial: se ofrece pausar. */
  protected readonly hasHistory = signal(false);
  protected readonly askingDelete = signal(false);
  protected readonly notice = signal('');

  private id = 0;

  /** Historial de la más reciente a la más antigua. */
  protected readonly history = computed(() =>
    [...(this.rule()?.occurrences ?? [])].sort((a, b) =>
      b.expectedDate.localeCompare(a.expectedDate),
    ),
  );

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        this.id = Number(params.get('id'));
        this.load();
      });
    this.listAccounts
      .execute()
      .subscribe({
        next: (accounts) => this.accounts.set(accounts),
        error: () => this.accounts.set([]),
      });
  }

  protected load(): void {
    this.status.set(this.rule() ? 'ready' : 'loading');
    this.getRecurring.execute(this.id).subscribe({
      next: (rule) => {
        this.rule.set(rule);
        this.status.set('ready');
      },
      error: (error: unknown) => {
        this.loadError.set(this.messageOf(error));
        this.status.set('error');
      },
    });
  }

  protected togglePause(): void {
    const rule = this.rule();

    if (!rule || this.busy()) {
      return;
    }

    const pausing = rule.status === 'active';
    this.busy.set(true);
    this.actionError.set(null);
    this.setPaused
      .execute(rule.id, pausing)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => {
          this.hasHistory.set(false);
          this.askingDelete.set(false);
          this.notice.set(
            this.transloco.translate(
              pausing ? 'recurrences.detail.paused' : 'recurrences.detail.resumed',
            ),
          );
          this.load();
        },
        error: (error: unknown) => this.actionError.set(this.messageOf(error)),
      });
  }

  protected confirmDelete(): void {
    const rule = this.rule();

    if (!rule || this.busy()) {
      return;
    }

    this.busy.set(true);
    this.actionError.set(null);
    this.deleteRecurring
      .execute(rule.id)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => void this.router.navigateByUrl('/recurrences'),
        error: (error: unknown) => {
          this.askingDelete.set(false);
          this.hasHistory.set(
            error instanceof RecurrenceError && error.code === RecurrenceErrorCode.HasHistory,
          );
          this.actionError.set(this.messageOf(error));
        },
      });
  }

  protected schedule(rule: RecurringMovement): string {
    return scheduleText(rule, this.transloco, this.locale());
  }

  protected money(rule: RecurringMovement): string {
    return rule.expectedAmount === null
      ? this.transloco.translate('recurrences.amountModes.variable')
      : formatAmount(rule.expectedAmount, rule.currency, this.locale());
  }

  protected day(value: string): string {
    return formatDay(value, this.locale());
  }

  private messageOf(error: unknown): string {
    return error instanceof RecurrenceError
      ? error.message
      : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}
