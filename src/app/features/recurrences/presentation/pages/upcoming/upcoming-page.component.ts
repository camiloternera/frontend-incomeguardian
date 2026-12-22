import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { map } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { ThemeService } from '@core/theme/theme.service';
import {
  ListRecurrenceAccountsUseCase,
  ListUpcomingOccurrencesUseCase,
} from '../../../application/recurrence-use-cases';
import {
  OccurrenceConfirmation,
  RecurrenceAccountOption,
  RecurringOccurrence,
  UPCOMING_DAYS,
} from '../../../domain/recurrence';
import { RecurrenceError } from '../../../domain/recurrence-error';
import { OccurrenceCardComponent } from '../../components/occurrence-card/occurrence-card.component';
import { RecurrenceTabsComponent } from '../../components/recurrence-tabs/recurrence-tabs.component';

/** Un grupo de la vista: vencidas, hoy o próximas. */
interface OccurrenceGroup {
  key: 'overdue' | 'today' | 'upcoming';
  items: RecurringOccurrence[];
}

function parseId(value: string | null): number | null {
  return value && /^\d+$/.test(value) ? Number(value) : null;
}

/**
 * Próximos movimientos recurrentes: las ocurrencias pendientes de los próximos 30 días y todas las vencidas, agrupadas
 * con las marcas que calcula el backend. Desde cada una se confirma (un toque o con valores editados), se omite, se
 * pospone, se ajusta o se vincula a un movimiento ya registrado. Con `?account=` se filtra por cuenta y con
 * `?occurrence=` se resalta una (desde la bandeja de pendientes).
 */
@Component({
  selector: 'app-upcoming-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    TranslocoDirective,
    OccurrenceCardComponent,
    RecurrenceTabsComponent,
  ],
  templateUrl: './upcoming-page.component.html',
})
export class UpcomingPageComponent {
  private readonly listUpcoming = inject(ListUpcomingOccurrencesUseCase);
  private readonly listAccounts = inject(ListRecurrenceAccountsUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly theme = inject(ThemeService).theme;
  protected readonly days = UPCOMING_DAYS;
  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal('');
  protected readonly items = signal<RecurringOccurrence[]>([]);
  protected readonly accounts = signal<RecurrenceAccountOption[]>([]);
  protected readonly notice = signal('');
  protected readonly lastConfirmation = signal<OccurrenceConfirmation | null>(null);

  protected readonly highlighted = toSignal(
    this.route.queryParamMap.pipe(map((params) => parseId(params.get('occurrence')))),
    {
      initialValue: null,
    },
  );
  protected readonly accountControl = new FormControl<number | null>(null);

  protected readonly groups = computed<OccurrenceGroup[]>(() => {
    const items = this.items();
    const overdue = items.filter((item) => item.isOverdue);
    const today = items.filter((item) => !item.isOverdue && item.isDueToday);
    const upcoming = items.filter((item) => !item.isOverdue && !item.isDueToday);

    return [
      { key: 'overdue' as const, items: overdue },
      { key: 'today' as const, items: today },
      { key: 'upcoming' as const, items: upcoming },
    ].filter((group) => group.items.length > 0);
  });

  constructor() {
    this.listAccounts
      .execute()
      .subscribe({
        next: (accounts) => this.accounts.set(accounts),
        error: () => this.accounts.set([]),
      });

    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const account = parseId(params.get('account'));
      this.accountControl.setValue(account, { emitEvent: false });
      this.load(account);
    });

    this.accountControl.valueChanges.pipe(takeUntilDestroyed()).subscribe((account) => {
      void this.router.navigate([], { queryParams: { account }, queryParamsHandling: 'merge' });
    });
  }

  protected load(account = this.accountControl.value): void {
    this.status.set('loading');
    this.listUpcoming.execute(account ?? undefined).subscribe({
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

  /** Tras confirmar se recarga: la ocurrencia sale de los pendientes y se avisa con el enlace al movimiento. */
  protected onConfirmed(result: OccurrenceConfirmation): void {
    this.lastConfirmation.set(result);
    this.notice.set(
      this.transloco.translate(
        result.replayed ? 'recurrences.upcoming.replayed' : 'recurrences.upcoming.confirmed',
        {
          name: result.occurrence.name,
        },
      ),
    );
    this.load();
  }

  protected onChanged(occurrence: RecurringOccurrence): void {
    this.lastConfirmation.set(null);
    this.notice.set(
      this.transloco.translate('recurrences.upcoming.updated', { name: occurrence.name }),
    );
    this.load();
  }
}
