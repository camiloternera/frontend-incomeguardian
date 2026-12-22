import { Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { ThemeService } from '@core/theme/theme.service';
import { ListRecurringMovementsUseCase } from '../../../application/recurrence-use-cases';
import { RecurringMovement } from '../../../domain/recurrence';
import { RecurrenceError } from '../../../domain/recurrence-error';
import { RecurrenceTabsComponent } from '../../components/recurrence-tabs/recurrence-tabs.component';
import { formatAmount, formatDay, scheduleText } from '../../recurrence-format';

/** Las reglas recurrentes del usuario, con su próxima fecha y sus pendientes y vencidas (según el backend). */
@Component({
  selector: 'app-recurrence-list-page',
  imports: [RouterLink, TranslocoDirective, RecurrenceTabsComponent],
  templateUrl: './recurrence-list-page.component.html',
})
export class RecurrenceListPageComponent {
  private readonly listRecurring = inject(ListRecurringMovementsUseCase);
  private readonly transloco = inject(TranslocoService);

  protected readonly theme = inject(ThemeService).theme;
  protected readonly locale = inject(LanguageService).language;
  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal('');
  protected readonly items = signal<RecurringMovement[]>([]);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.status.set('loading');
    this.listRecurring.execute().subscribe({
      next: (items) => {
        this.items.set(items);
        this.status.set('ready');
      },
      error: (error: unknown) => {
        this.loadError.set(
          error instanceof RecurrenceError
            ? error.message
            : this.transloco.translate(GENERIC_ERROR_KEY),
        );
        this.status.set('error');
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
}
