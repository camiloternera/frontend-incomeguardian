import { formatDate } from '@angular/common';
import { Component, ElementRef, HostListener, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, RouterOutlet } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import {
  LucideArrowDownLeft,
  LucideArrowRightLeft,
  LucideArrowUpRight,
  LucideChevronLeft,
  LucideChevronRight,
  LucideEllipsis,
  LucideLock,
  LucidePencil,
  LucidePlus,
  LucideRepeat,
  LucideTrash2,
  LucideZap,
} from '@lucide/angular';
import { Subscription, catchError, of, startWith, switchMap } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { ThemeService } from '@core/theme/theme.service';
import { ClosedMonthBadgeComponent, PeriodOverlaysComponent } from '@features/periods';
import { PaginationComponent } from '@shared/ui/pagination.component';
import { PageSizePreference } from '@shared/ui/page-size';
import { SelectOption } from '@shared/ui/select/select.component';
import {
  ListTransactionAccountOptionsUseCase,
  ListTransactionCategoryOptionsUseCase,
  ListTransactionsUseCase,
  SummarizeTransactionsUseCase,
} from '../../../application/transaction-use-cases';
import {
  BulkCategorizeResult,
  CurrencySummary,
  TRANSACTION_PAGE_SIZE,
  Transaction,
  TransactionAccountOption,
  TransactionCategoryOption,
  TransactionMonth,
  TransactionFilters,
  TransactionPage,
  TransactionRange,
  TransactionSummary,
  compareMonths,
  dayOf,
  dayRange,
  formatMonthKey,
  groupByDay,
  isCrossCurrency,
  monthOfDay,
  monthRange,
  parseMonth,
  shiftMonth,
  UNCATEGORIZED_FILTER,
  financingCardId,
} from '../../../domain/transaction';
import { TransactionError } from '../../../domain/transaction-error';
import { moneyDigits } from '@shared/money/money-format';
import { formatMoney } from '../../money-format';
import { injectTransactionsTranslations } from '../../transactions-translations';
import { TransactionWorkspace } from '../../transaction-workspace';
import { TransactionDeleteConfirmationComponent } from '../../components/delete-confirmation/delete-confirmation.component';
import { transactionName } from '../../transaction-name';
import {
  EMPTY_TRANSACTION_FILTERS,
  TransactionFilterValues,
  TransactionFiltersComponent,
  hasTransactionFilters,
} from '../../components/transaction-filters/transaction-filters.component';
import { MoneyPipe } from '@shared/money/money.pipe';
import {
  BulkCategorizeBarComponent,
  SelectedTransaction,
} from '../../components/bulk-categorize-bar/bulk-categorize-bar.component';
import { StoredDraftsComponent } from '../../components/stored-drafts/stored-drafts.component';
import { UnconfirmedSubmissionComponent } from '../../components/unconfirmed-submission/unconfirmed-submission.component';

/** Texto ya resuelto para la fila de un movimiento. */
interface TransactionRow {
  transaction: Transaction;
  /** Moneda del monto principal (la de la cuenta origen, o la destino en un ingreso). */
  currency: string;
  /** En una transferencia entre monedas, lo que llegó y en qué moneda. */
  destination: { amount: number; currency: string } | null;
  /** «Categoría · Cuenta»; en una transferencia, «Origen → Destino». */
  meta: string;
}

/** Filas de un mismo día, con su encabezado ya resuelto. */
interface DayGroup {
  day: string;
  /** «Hoy», «Ayer» o el día de la semana. */
  title: string;
  /** La fecha en letras, en tono secundario. */
  date: string;
  /** Movimientos del día en esta página. */
  count: number;
  rows: TransactionRow[];
}

/** Resumen del mes; los montos ya formateados, una moneda tras otra. */
interface MonthSummary {
  income: string;
  expense: string;
  count: number;
}

/** Resta un día a una fecha `YYYY-MM-DD`. */
function previousDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);

  return new Date(Date.UTC(year, month - 1, date - 1)).toISOString().slice(0, 10);
}

/** Fecha `YYYY-MM-DD` válida, o null. */
function parseDay(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const [year, month, date] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, date));

  return parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === date ? value : null;
}

/** Id positivo de la URL, o null. */
/** Valor de `?category=` que pide los ingresos y gastos sin categoría. */
const UNCATEGORIZED_PARAM = 'uncategorized';

/** Categoría del filtro en la URL: un id, o «Sin categorizar». */
function parseCategory(value: string | null): number | null {
  return value === UNCATEGORIZED_PARAM ? UNCATEGORIZED_FILTER : parseId(value);
}

function parseId(value: string | null): number | null {
  if (!value || !/^\d+$/.test(value)) {
    return null;
  }

  const id = Number(value);

  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Solo la primera letra en mayúscula. */
function capitalized(text: string, locale: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

/**
 * Movimientos de un mes, agrupados por día y paginados en el servidor, con el resumen de lo que
 * entró y salió y el panel de registro a un lado. El mes viaja en la URL (`?month=YYYY-MM`).
 */
@Component({
  selector: 'app-transaction-list-page',
  imports: [
    MoneyPipe,
    RouterLink,
    RouterOutlet,
    TranslocoDirective,
    PaginationComponent,
    TransactionDeleteConfirmationComponent,
    TransactionFiltersComponent,
    ClosedMonthBadgeComponent,
    PeriodOverlaysComponent,
    BulkCategorizeBarComponent,
    StoredDraftsComponent,
    UnconfirmedSubmissionComponent,
    LucideZap,
    LucideArrowDownLeft,
    LucideArrowRightLeft,
    LucideArrowUpRight,
    LucideEllipsis,
    LucideLock,
    LucidePencil,
    LucideRepeat,
    LucideTrash2,
    LucideChevronLeft,
    LucideChevronRight,
    LucidePlus,
  ],
  providers: [TransactionWorkspace],
  templateUrl: './transaction-list-page.component.html',
  host: { class: 'block' },
})
export class TransactionListPageComponent {
  private readonly listTransactions = inject(ListTransactionsUseCase);
  private readonly summarize = inject(SummarizeTransactionsUseCase);
  private readonly listAccounts = inject(ListTransactionAccountOptionsUseCase);
  private readonly listCategories = inject(ListTransactionCategoryOptionsUseCase);
  private readonly workspace = inject(TransactionWorkspace);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Registros por página; la persona la elige y se recuerda para este listado. */
  private readonly pageSizePreference = new PageSizePreference('transactions', TRANSACTION_PAGE_SIZE);
  protected readonly pageSize = this.pageSizePreference.size;
  protected readonly theme = inject(ThemeService).theme;
  protected readonly locale = inject(LanguageService).language;
  protected readonly moneyDigits = moneyDigits;

  protected readonly notice = this.workspace.notice;
  /** Fila cuyo menú de acciones está desplegado. */
  protected readonly openMenuId = signal<number | null>(null);
  /** Fase 07: la tarjeta a cuya financiación lleva un movimiento con abonos. */
  protected readonly financingCardId = financingCardId;
  /** Movimiento cuya eliminación espera confirmación en su propia fila. */
  protected readonly pendingDeleteId = signal<number | null>(null);
  /** Por qué no se pudo eliminar un movimiento; sobrevive a la recarga del listado. */
  protected readonly deleteError = signal('');
  /** Página cargada; `null` mientras se pide. */
  protected readonly result = signal<TransactionPage | null>(null);
  protected readonly loadError = signal('');
  /** Resumen de todo el mes; `null` mientras se pide o si falló. */
  private readonly totals = signal<TransactionSummary | null>(null);
  /** Movimientos seleccionados en la página para categorizarlos juntos. */
  protected readonly selectedIds = signal<ReadonlySet<number>>(new Set());
  /** Si el panel de registro está abierto (hay una ruta hija activa). */
  protected readonly panelOpen = signal(false);

  /** Mes en curso en hora de Colombia: no se navega más allá. */
  private readonly today = dayOf(new Date().toISOString());
  protected readonly currentMonth: TransactionMonth = monthOfDay(this.today);
  protected readonly month = signal<TransactionMonth>(this.currentMonth);
  protected readonly isCurrentMonth = computed(() => compareMonths(this.month(), this.currentMonth) === 0);
  /** Primer día del mes, para la pastilla de mes cerrado. */
  protected readonly monthStart = computed(() => `${formatMonthKey(this.month())}-01`);
  private readonly page = signal(1);

  /** Filtros aplicados; viajan en la URL (`?q=&category=&account=&from=&to=`). */
  protected readonly filters = signal<TransactionFilterValues>(EMPTY_TRANSACTION_FILTERS);
  protected readonly filtering = computed(() => hasTransactionFilters(this.filters()));
  /** Con un rango de fechas se dejan de navegar meses. */
  protected readonly rangeActive = computed(() => this.filters().from !== null || this.filters().to !== null);
  /** Hoy en hora de Colombia, para no elegir fechas futuras en los filtros. */
  protected readonly todayDay = this.today;

  /**
   * Días del rango elegido: sin «Desde» empieza el primer día del mes de «Hasta»; sin «Hasta»
   * termina hoy. `null` sin rango.
   */
  private readonly rangeDays = computed(() => {
    const { from, to } = this.filters();

    if (from === null && to === null) {
      return null;
    }

    const end = to ?? this.today;

    return { from: from ?? `${end.slice(0, 7)}-01`, to: end };
  });

  /** Instantes que se piden: los del rango elegido o los del mes. */
  private readonly period = computed<TransactionRange>(() => {
    const days = this.rangeDays();

    return days ? dayRange(days.from, days.to) : monthRange(this.month());
  });

  /** Filtros que se envían al listado (el resumen solo recibe el periodo). */
  private readonly queryFilters = computed<TransactionFilters>(() => {
    const { search, categoryId, accountId } = this.filters();

    return {
      ...(search ? { search } : {}),
      ...(categoryId !== null ? { categoryId } : {}),
      ...(accountId !== null ? { accountId } : {}),
    };
  });

  /** Cuentas y categorías solo para poner nombres; si fallan, la lista se muestra sin ellos. */
  private readonly accounts = toSignal(
    this.listAccounts.execute().pipe(catchError(() => of<TransactionAccountOption[]>([]))),
    { initialValue: [] },
  );
  private readonly translations = injectTransactionsTranslations();
  /**
   * Se vuelven a pedir tras cada cambio: el primer avance con comisión crea la categoría de sistema
   * Comisiones bancarias, que la lista aún no conocía.
   */
  private readonly categoryOptions = toSignal(
    this.workspace.changed$.pipe(
      startWith(undefined),
      switchMap(() => this.listCategories.execute().pipe(catchError(() => of<TransactionCategoryOption[]>([])))),
    ),
    { initialValue: [] },
  );
  /** Nombre de cada categoría; las del sistema se nombran por su código cuando el scope ya cargó. */
  private readonly categoryNames = computed(() => {
    const ready = this.translations() !== null;

    return new Map(
      this.categoryOptions().map((category) => [
        category.id,
        category.code && ready ? this.transloco.translate(`transactions.systemCategories.${category.code}`) : category.name,
      ]),
    );
  });
  private readonly accountsById = computed(
    () => new Map(this.accounts().map((account) => [account.id, account])),
  );

  private readonly lang = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  /** Opciones de los filtros: categorías y cuentas por nombre, incluidas las desactivadas. */
  protected readonly filterCategories = computed<SelectOption<number>[]>(() => {
    const names = this.categoryNames();
    const categories = this.categoryOptions()
      .map((category) => ({ value: category.id, label: String(names.get(category.id) ?? category.name) }))
      .sort((a, b) => a.label.localeCompare(b.label, this.locale()));
    // «Sin categorizar» no es una categoría guardada: agrupa los ingresos y gastos sin categoría.
    const uncategorized = this.translations() === null ? [] : [
      { value: UNCATEGORIZED_FILTER, label: this.transloco.translate('transactions.filters.uncategorized') },
    ];

    return [...uncategorized, ...categories];
  });
  protected readonly filterAccounts = computed<SelectOption<number>[]>(() =>
    this.accounts().map((account) => ({ value: account.id, label: `${account.name} · ${account.currency}` })),
  );

  /** «1 nov 2026 – 24 nov 2026», para el título cuando hay un rango. */
  protected readonly rangeLabel = computed(() => {
    const days = this.rangeDays();
    const locale = this.locale();

    if (!days) {
      return null;
    }

    // Mes en letras: «20 oct 2026» / «Oct 20, 2026».
    const pattern = locale.startsWith('es') ? 'd MMM y' : 'MMM d, y';
    const format = (day: string) => formatDate(`${day}T12:00:00Z`, pattern, locale, 'UTC');

    return days.from === days.to ? format(days.from) : `${format(days.from)} – ${format(days.to)}`;
  });

  /** «Noviembre 2026». */
  protected readonly monthLabel = computed(() => {
    const locale = this.locale();

    return capitalized(formatDate(`${this.monthStart()}T12:00:00Z`, 'LLLL y', locale, 'UTC'), locale);
  });

  /** Nombre del mes dentro de una frase: «noviembre» / «November». */
  protected readonly monthName = computed(() =>
    formatDate(`${this.monthStart()}T12:00:00Z`, 'LLLL', this.locale(), 'UTC'),
  );

  protected readonly summary = computed<MonthSummary | null>(() => {
    const totals = this.totals();

    if (!totals) {
      return null;
    }

    return {
      income: this.joinTotals(totals.currencies, 'income'),
      expense: this.joinTotals(totals.currencies, 'expense'),
      count: totals.totalItems,
    };
  });

  protected readonly groups = computed<DayGroup[]>(() => {
    this.lang();
    const locale = this.locale();
    const yesterday = previousDay(this.today);

    return groupByDay(this.result()?.items ?? [], (item) => item.date).map(({ day, items }) => {
      const at = `${day}T12:00:00Z`;
      const relative =
        day === this.today ? 'today' : day === yesterday ? 'yesterday' : null;
      const spanish = locale.startsWith('es');

      return {
        day,
        title: relative
          ? this.transloco.translate(`transactions.list.day.${relative}`)
          : capitalized(formatDate(at, 'EEEE', locale, 'UTC'), locale),
        date: formatDate(
          at,
          relative
            ? spanish ? "EEEE d 'de' MMMM" : 'EEEE, MMMM d'
            : spanish ? "d 'de' MMMM" : 'MMMM d',
          locale,
          'UTC',
        ),
        count: items.length,
        rows: items.map((transaction) => this.toRow(transaction)),
      };
    });
  });

  /** Filas de la página que se pueden categorizar en bloque: ingresos y gastos editables. */
  protected readonly selectableRows = computed(() =>
    this.groups().flatMap((group) => group.rows.filter((row) => this.isSelectable(row.transaction))),
  );

  /** La selección, con la moneda de cada monto, para la barra de categorización. */
  protected readonly selection = computed<SelectedTransaction[]>(() => {
    const ids = this.selectedIds();

    return this.selectableRows()
      .filter((row) => ids.has(row.transaction.id))
      .map((row) => ({ transaction: row.transaction, currency: row.currency }));
  });

  /** «Seleccionar la página»: marcado si están todas, a medias si hay algunas. */
  protected readonly pageSelection = computed<'all' | 'some' | 'none'>(() => {
    const selectable = this.selectableRows().length;
    const selected = this.selection().length;

    return selected === 0 ? 'none' : selected === selectable ? 'all' : 'some';
  });

  /** Categorías para la barra de selección. */
  protected readonly bulkCategories = computed(() => this.categoryOptions());
  /** Cuentas para nombrar la moneda de los borradores. */
  protected readonly draftAccounts = computed(() => this.accounts());

  /** Mensaje de confirmación del último movimiento registrado. */
  protected readonly noticeMessage = computed(() => {
    const notice = this.notice();
    this.lang();

    if (!notice) {
      return null;
    }

    if (notice.kind === 'categorized') {
      return { key: 'transactions.list.notice.categorized', params: { count: notice.count } };
    }

    if (notice.kind !== 'created') {
      return { key: `transactions.list.notice.${notice.kind}`, params: {} };
    }

    const transaction = notice.transaction;

    const row = this.toRow(transaction);
    const converted = row.destination !== null;
    const amount = converted
      ? formatMoney(row.destination!.amount, row.destination!.currency, this.locale())
      : formatMoney(transaction.amount, row.currency, this.locale());

    return {
      key: `transactions.list.notice.${converted ? 'transferConverted' : transaction.type}`,
      params: { amount },
    };
  });

  private request: Subscription | null = null;
  private totalsRequest: Subscription | null = null;

  constructor() {
    let first = true;

    // Abrir o cerrar el panel también navega: solo se recarga si cambia el mes o algún filtro.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const next = this.readMonth(params.get('month'));
      const filters = this.readFilters(params);

      if (
        !first &&
        compareMonths(next, this.month()) === 0 &&
        JSON.stringify(filters) === JSON.stringify(this.filters())
      ) {
        return;
      }

      first = false;
      this.month.set(next);
      this.filters.set(filters);
      this.reload();
    });

    // Un movimiento nuevo cambia el resumen y aparece arriba: se vuelve a la primera página.
    // Registrar, editar o eliminar cambia el resumen y el orden: se vuelve a la primera página.
    this.workspace.changed$.pipe(takeUntilDestroyed()).subscribe(() => {
      this.pendingDeleteId.set(null);
      this.reload();
    });
  }

  protected previousMonth(): void {
    this.goToMonth(shiftMonth(this.month(), -1));
  }

  protected nextMonth(): void {
    if (!this.isCurrentMonth()) {
      this.goToMonth(shiftMonth(this.month(), 1));
    }
  }

  protected goToCurrentMonth(): void {
    this.goToMonth(this.currentMonth);
  }

  /** Escribe los filtros en la URL; la URL recarga la lista. Sin valor, el parámetro se quita. */
  protected applyFilters(filters: TransactionFilterValues): void {
    void this.router.navigate([], {
      queryParams: {
        q: filters.search.trim() || null,
        category: filters.categoryId === UNCATEGORIZED_FILTER ? UNCATEGORIZED_PARAM : filters.categoryId,
        account: filters.accountId,
        from: filters.from,
        to: filters.to,
      },
      queryParamsHandling: 'merge',
    });
  }

  protected clearFilters(): void {
    this.applyFilters(EMPTY_TRANSACTION_FILTERS);
  }

  protected goToPage(page: number): void {
    this.closeActions();
    this.load(page);
  }

  /** Cambia los registros por página y vuelve a pedir la primera. */
  protected changePageSize(size: number): void {
    this.pageSizePreference.set(size);
    this.closeActions();
    this.load(1);
  }

  protected toggleMenu(id: number, event: Event): void {
    // Evita que el clic llegue al documento y cierre el menú en el mismo instante.
    event.stopPropagation();
    this.openMenuId.update((current) => (current === id ? null : id));
  }

  /** Cierra el menú con Escape y devuelve el foco al botón que lo abrió. */
  protected closeMenu(id: number): void {
    this.openMenuId.set(null);
    this.host.nativeElement.querySelector<HTMLButtonElement>(`#transaction-menu-button-${id}`)?.focus();
  }

  /** Un clic fuera de un menú abierto lo cierra. */
  @HostListener('document:click')
  protected closeMenus(): void {
    this.openMenuId.set(null);
  }

  protected askDelete(id: number): void {
    this.openMenuId.set(null);
    this.deleteError.set('');
    this.pendingDeleteId.set(id);
  }

  protected cancelDelete(id: number): void {
    this.pendingDeleteId.set(null);
    this.host.nativeElement.querySelector<HTMLButtonElement>(`#transaction-menu-button-${id}`)?.focus();
  }

  /** Nombre del movimiento en la confirmación: su descripción o su tipo. */
  /** Nombre de la fila: la descripción o lo que es el movimiento (comisión, avance o su tipo). */
  protected rowName(transaction: Transaction): string {
    return transactionName(transaction, (key) => this.transloco.translate(key));
  }

  protected deleteLabel(transaction: Transaction): string {
    return transactionName(transaction, (key) => this.transloco.translate(key));
  }

  /** Solo ingresos y gastos que se pueden modificar; las comisiones se gestionan desde su avance. */
  protected isSelectable(transaction: Transaction): boolean {
    return transaction.type !== 'transfer' && transaction.canModify && transaction.parentTransactionId === null;
  }

  protected isSelected(id: number): boolean {
    return this.selectedIds().has(id);
  }

  protected toggleSelected(id: number): void {
    this.selectedIds.update((current) => {
      const next = new Set(current);

      if (!next.delete(id)) {
        next.add(id);
      }

      return next;
    });
  }

  /** Marca todas las de la página, o las suelta si ya estaban todas. */
  protected togglePage(): void {
    this.selectedIds.set(
      this.pageSelection() === 'all' ? new Set() : new Set(this.selectableRows().map((row) => row.transaction.id)),
    );
  }

  protected clearSelection(): void {
    this.selectedIds.set(new Set());
  }

  /** La categorización ya se aplicó: se confirma y se recarga la lista (los totales no cambian). */
  protected categorized(result: BulkCategorizeResult): void {
    this.clearSelection();
    this.workspace.categorized(result.count);
  }

  protected retry(): void {
    this.load(this.page());
    this.loadTotals();
  }

  protected dismissNotice(): void {
    this.notice.set(null);
  }

  /** «2 movimientos» / «1 movimiento». */
  protected countLabel(count: number): string {
    return count === 1
      ? this.transloco.translate('transactions.list.day.countOne')
      : this.transloco.translate('transactions.list.day.countOther', { count });
  }

  private closeActions(): void {
    this.openMenuId.set(null);
    this.pendingDeleteId.set(null);
  }

  private reload(): void {
    this.closeActions();
    this.load(1);
    this.loadTotals();
  }

  private load(page: number): void {
    // La selección es de la página visible: al cambiar de página o recargar se suelta.
    this.selectedIds.set(new Set());
    this.page.set(page);
    this.result.set(null);
    this.loadError.set('');
    this.request?.unsubscribe();
    this.request = this.listTransactions
      .execute({ page, pageSize: this.pageSize(), ...this.period(), ...this.queryFilters() })
      .subscribe({
        next: (result) => this.result.set(result),
        error: (error: unknown) => this.loadError.set(this.messageOf(error)),
      });
  }

  /**
   * Pide el resumen del periodo visible (el mes o el rango elegido), sin los demás filtros; si
   * falla, el resumen queda vacío y la lista sigue.
   */
  private loadTotals(): void {
    this.totals.set(null);
    this.totalsRequest?.unsubscribe();
    this.totalsRequest = this.summarize.execute(this.period()).subscribe({
      next: (summary) => this.totals.set(summary),
      error: () => this.totals.set(null),
    });
  }

  /** Cambia el mes en la URL sin cerrar el panel abierto; el mes en curso no se escribe. */
  private goToMonth(month: TransactionMonth): void {
    const value = compareMonths(month, this.currentMonth) === 0 ? null : formatMonthKey(month);
    void this.router.navigate([], { queryParams: { month: value }, queryParamsHandling: 'merge' });
  }

  /** Filtros de la URL; los inválidos o con fechas futuras se ignoran. */
  private readFilters(params: { get(name: string): string | null }): TransactionFilterValues {
    const day = (name: string) => {
      const value = parseDay(params.get(name));

      return value && value <= this.today ? value : null;
    };
    const from = day('from');
    const to = day('to');

    return {
      search: params.get('q')?.trim() ?? '',
      categoryId: parseCategory(params.get('category')),
      accountId: parseId(params.get('account')),
      from,
      // Un «Hasta» anterior al «Desde» no forma un rango: se ignora.
      to: from && to && to < from ? null : to,
    };
  }

  /** Mes de la URL; uno inválido o futuro cae al mes en curso. */
  private readMonth(value: string | null): TransactionMonth {
    const month = parseMonth(value);

    return month && compareMonths(month, this.currentMonth) <= 0 ? month : this.currentMonth;
  }

  /**
   * Montos de cada moneda separados por « · », pesos primero; las monedas sin movimientos de ese
   * lado no se muestran y, si no hay ninguna, se muestra cero en pesos. Las transferencias no cuentan.
   */
  private joinTotals(currencies: CurrencySummary[], side: 'income' | 'expense'): string {
    const locale = this.locale();
    const parts = [...currencies]
      .filter((item) => item[side] !== 0)
      .sort((a, b) => (a.currency === 'COP' ? -1 : b.currency === 'COP' ? 1 : a.currency.localeCompare(b.currency)))
      .map((item) => formatMoney(item[side], item.currency, locale));

    return parts.length ? parts.join(' · ') : formatMoney(0, 'COP', locale);
  }

  /** Moneda del monto principal: la de la cuenta origen, o la destino en un ingreso. */
  private currencyOf(transaction: Transaction): string {
    const income = transaction.type === 'income';

    return (
      (income ? transaction.toCurrency : transaction.fromCurrency) ??
      this.accountsById().get((income ? transaction.toAccountId : transaction.fromAccountId) ?? -1)?.currency ??
      'COP'
    );
  }

  private toRow(transaction: Transaction): TransactionRow {
    const from = this.accountName(transaction.fromAccountId);
    const to = this.accountName(transaction.toAccountId);
    const currency = this.currencyOf(transaction);
    const toCurrency =
      transaction.toCurrency ?? this.accountsById().get(transaction.toAccountId ?? -1)?.currency;
    const destination =
      transaction.type === 'transfer' &&
      transaction.destinationAmount !== null &&
      toCurrency !== undefined &&
      isCrossCurrency(currency, toCurrency)
        ? { amount: transaction.destinationAmount, currency: toCurrency }
        : null;

    if (transaction.type === 'transfer') {
      return { transaction, currency, destination, meta: this.transloco.translate('transactions.list.route', { from, to }) };
    }

    const category =
      transaction.categoryId === null
        ? this.transloco.translate('transactions.list.uncategorized')
        : this.categoryNames().get(transaction.categoryId);
    const account = transaction.type === 'income' ? to : from;

    return { transaction, currency, destination, meta: [category, account].filter(Boolean).join(' · ') };
  }

  private accountName(id: number | null): string {
    if (id === null) {
      return '';
    }

    return (
      this.accountsById().get(id)?.name ??
      this.transloco.translate('transactions.list.unknownAccount')
    );
  }

  private messageOf(error: unknown): string {
    return error instanceof TransactionError
      ? error.message
      : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}
