import { formatDate } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Subscription } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { ThemeService } from '@core/theme/theme.service';
import { dayPattern } from '@shared/dates/date-patterns';
import { formatMoney } from '@shared/money/money-format';
import {
  GetPendingInboxUseCase,
  ListPendingAccountsUseCase,
} from '../../../application/pending-use-cases';
import {
  PENDING_KINDS,
  PENDING_SORTS,
  PendingAccountOption,
  PendingInbox,
  PendingItem,
  PendingKind,
  PendingQuery,
  PendingSort,
  isPendingKind,
  isPendingSort,
} from '../../../domain/pending-item';
import { PendingError } from '../../../domain/pending-error';
import { PendingLink, pendingLink } from '../../pending-link';

/** Días hacia atrás en que el backend busca movimientos sin categoría: el enlace muestra los mismos que cuenta. */
const UNCATEGORIZED_DAYS = 90;

/** El día de Colombia (UTC−5) de hace `days` días, `YYYY-MM-DD`. */
function colombiaDaysAgo(days: number): string {
  return new Date(Date.now() - (days * 24 + 5) * 3_600_000).toISOString().slice(0, 10);
}

/** Lee los filtros de la dirección: `types=a,b`, `account=<id>` y `sort=priority|date`. */
function queryOf(params: ParamMap): PendingQuery {
  const types = (params.get('types') ?? '').split(',').filter(isPendingKind);
  const account = params.get('account');
  const sort = params.get('sort');

  return {
    types,
    accountId: account && /^\d+$/.test(account) ? Number(account) : null,
    sort: isPendingSort(sort) ? sort : 'priority',
  };
}

/**
 * Bandeja de pendientes: todo lo que requiere atención, derivado por el backend de su registro original, con filtros por
 * tipo y cuenta y orden por prioridad o fecha. Cada pendiente lleva a la pantalla de su origen, donde se resuelve. Los
 * movimientos sin categoría son una revisión opcional: siguen siendo válidos.
 */
@Component({
  selector: 'app-pending-inbox-page',
  imports: [ReactiveFormsModule, RouterLink, TranslocoDirective],
  templateUrl: './pending-inbox-page.component.html',
})
export class PendingInboxPageComponent {
  private readonly getInbox = inject(GetPendingInboxUseCase);
  private readonly listAccounts = inject(ListPendingAccountsUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private request?: Subscription;

  protected readonly theme = inject(ThemeService).theme;
  protected readonly locale = inject(LanguageService).language;
  protected readonly kinds = PENDING_KINDS;
  protected readonly sorts = PENDING_SORTS;
  protected readonly uncategorizedFrom = colombiaDaysAgo(UNCATEGORIZED_DAYS);
  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly loadError = signal('');
  protected readonly inbox = signal<PendingInbox | null>(null);
  protected readonly accounts = signal<PendingAccountOption[]>([]);
  protected readonly query = signal<PendingQuery>({ types: [], accountId: null, sort: 'priority' });

  protected readonly accountControl = new FormControl<number | null>(null);
  protected readonly sortControl = new FormControl<PendingSort>('priority', { nonNullable: true });

  /** Cantidad por tipo para los filtros (con el filtro de cuenta, sin el de tipo). */
  protected readonly counts = computed(() => {
    const counts = new Map((this.inbox()?.counts ?? []).map((item) => [item.kind, item.count]));

    return PENDING_KINDS.map((kind) => ({ kind, count: counts.get(kind) ?? 0 }));
  });
  /** Pendientes que requieren acción (sin los opcionales) dentro de lo filtrado. */
  protected readonly required = computed(
    () => (this.inbox()?.items ?? []).filter((item) => !item.optional).length,
  );

  constructor() {
    this.listAccounts
      .execute()
      .subscribe({
        next: (accounts) => this.accounts.set(accounts),
        error: () => this.accounts.set([]),
      });

    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        const query = queryOf(params);
        this.query.set(query);
        this.accountControl.setValue(query.accountId, { emitEvent: false });
        this.sortControl.setValue(query.sort, { emitEvent: false });
        this.load();
      });

    this.accountControl.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((account) => this.navigate({ account }));
    this.sortControl.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((sort) => this.navigate({ sort: sort === 'priority' ? null : sort }));
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.status.set(this.inbox() ? 'ready' : 'loading');
    this.request = this.getInbox.execute(this.query()).subscribe({
      next: (inbox) => {
        this.inbox.set(inbox);
        this.status.set('ready');
      },
      error: (error: unknown) => {
        this.loadError.set(
          error instanceof PendingError
            ? error.message
            : this.transloco.translate(GENERIC_ERROR_KEY),
        );
        this.status.set('error');
      },
    });
  }

  protected isSelected(kind: PendingKind): boolean {
    return this.query().types.includes(kind);
  }

  /** Activa o quita un tipo del filtro; sin ninguno se ven todos. */
  protected toggle(kind: PendingKind): void {
    const types = this.isSelected(kind)
      ? this.query().types.filter((item) => item !== kind)
      : [...this.query().types, kind];

    this.navigate({ types: types.length ? types.join(',') : null });
  }

  protected clearTypes(): void {
    this.navigate({ types: null });
  }

  protected link(item: PendingItem): PendingLink {
    return pendingLink(item);
  }

  protected title(item: PendingItem): string {
    return item.title.trim() || this.transloco.translate(`pending.untitled.${item.kind}`);
  }

  protected money(item: PendingItem): string | null {
    return item.amount === null
      ? null
      : formatMoney(item.amount, item.currency ?? 'COP', this.locale());
  }

  protected day(value: string): string {
    return formatDate(`${value}T00:00:00`, dayPattern(this.locale()), this.locale());
  }

  /** «Hace 3 días», «Hoy», «En 2 días», según los días que calculó el backend. */
  protected when(item: PendingItem): string | null {
    const days = item.daysUntil;

    if (days === null) {
      return null;
    }

    if (days === 0) {
      return this.transloco.translate('pending.when.today');
    }

    const key =
      days < 0
        ? days === -1
          ? 'pending.when.agoOne'
          : 'pending.when.ago'
        : days === 1
          ? 'pending.when.inOne'
          : 'pending.when.in';

    return this.transloco.translate(key, { days: Math.abs(days) });
  }

  private navigate(params: Record<string, string | number | null>): void {
    void this.router.navigate([], { queryParams: params, queryParamsHandling: 'merge' });
  }
}
