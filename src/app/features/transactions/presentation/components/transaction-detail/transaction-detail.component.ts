import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, ElementRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucideLock, LucidePencil, LucideRepeat, LucideTrash2, LucideX } from '@lucide/angular';
import { Subject, catchError, finalize, of, startWith, switchMap } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { ClosedMonthBadgeComponent } from '@features/periods';
import { SelectComponent, SelectOption } from '@shared/ui/select/select.component';
import {
  CategorizeTransactionUseCase,
  GetTransactionUseCase,
  ListTransactionAccountOptionsUseCase,
  ListTransactionCategoryOptionsUseCase,
} from '../../../application/transaction-use-cases';
import {
  InstallmentScheduleItem,
  Transaction,
  TransactionAccountOption,
  TransactionCategoryOption,
  categoryAppliesTo,
  dayOf,
  financingCardId,
} from '../../../domain/transaction';
import { TransactionError, TransactionErrorCode } from '../../../domain/transaction-error';
import { formatMoney } from '../../money-format';
import { TransactionWorkspace } from '../../transaction-workspace';
import { injectTransactionsTranslations } from '../../transactions-translations';
import { TransactionDeleteConfirmationComponent } from '../delete-confirmation/delete-confirmation.component';
import { transactionName } from '../../transaction-name';

/** Estado del detalle: cargando, listo, error al cargar o movimiento inexistente. */
type DetailStatus = 'loading' | 'ready' | 'error' | 'notFound';

/**
 * Estado de una cuota respecto al próximo corte de la tarjeta: ya facturada en un extracto
 * anterior, en el extracto que está abierto, o pendiente de un corte futuro.
 */
export type InstallmentState = 'billed' | 'current' | 'pending';

/** Una fila del plan de cuotas con su estado. */
interface ScheduleRow {
  item: InstallmentScheduleItem;
  state: InstallmentState;
}

/** Ruta del listado, a la que vuelve el detalle al cerrarse. */
const LIST_URL = '/transactions';

/** Estado de una cuota según la fecha de corte del extracto abierto de la tarjeta. */
export function installmentState(item: InstallmentScheduleItem, nextStatementDate: string | null): InstallmentState {
  if (nextStatementDate === null) {
    return 'pending';
  }

  if (item.statementDate < nextStatementDate) {
    return 'billed';
  }

  return item.statementDate === nextStatementDate ? 'current' : 'pending';
}

/**
 * Detalle de un movimiento con su plan de cuotas: qué cuota se facturó, cuál está en el extracto
 * abierto y cuánto falta. Vive en la ruta hija `:id` del listado.
 */
@Component({
  selector: 'app-transaction-detail',
  imports: [
    DatePipe,
    DecimalPipe,
    RouterLink,
    TranslocoDirective,
    LucideLock,
    LucidePencil,
    LucideRepeat,
    LucideTrash2,
    LucideX,
    ReactiveFormsModule,
    SelectComponent,
    ClosedMonthBadgeComponent,
    TransactionDeleteConfirmationComponent,
  ],
  templateUrl: './transaction-detail.component.html',
})
export class TransactionDetailComponent {
  private readonly getTransaction = inject(GetTransactionUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  protected readonly listUrl = LIST_URL;
  protected readonly locale = inject(LanguageService).language;

  protected readonly status = signal<DetailStatus>('loading');
  protected readonly loadError = signal('');
  protected readonly transaction = signal<Transaction | null>(null);
  /** Si se pidió eliminar el movimiento y se espera la confirmación. */
  protected readonly askingDelete = signal(false);
  /** Fase 07: la tarjeta a cuya financiación lleva un movimiento con abonos. */
  protected readonly financingCardId = financingCardId;
  private readonly router = inject(Router);
  private transactionId: number | null = null;

  private readonly accounts = toSignal(
    inject(ListTransactionAccountOptionsUseCase)
      .execute()
      .pipe(catchError(() => of<TransactionAccountOption[]>([]))),
    { initialValue: [] },
  );
  private readonly translations = injectTransactionsTranslations();
  private readonly listCategories = inject(ListTransactionCategoryOptionsUseCase);
  private readonly categorizeTransaction = inject(CategorizeTransactionUseCase);
  private readonly workspace = inject(TransactionWorkspace, { optional: true });
  /** Pide de nuevo las categorías (por ejemplo, si el backend rechazó una que ya no existe). */
  private readonly reloadCategories = new Subject<void>();
  private readonly categoryOptions = toSignal(
    this.reloadCategories.pipe(
      startWith(undefined),
      switchMap(() => this.listCategories.execute().pipe(catchError(() => of<TransactionCategoryOption[]>([])))),
    ),
    { initialValue: [] },
  );

  /** Categoría elegida en el detalle; cambiarla la guarda en el momento. */
  protected readonly categoryControl = new FormControl<number | null>(null);

  /** Mientras se guarda el cambio de categoría. */
  protected readonly isCategorizing = signal(false);
  /** Resultado del último cambio de categoría: guardado o el mensaje del error. */
  protected readonly categorizeResult = signal<{ kind: 'saved' } | { kind: 'error'; message: string } | null>(null);

  /**
   * Se puede cambiar la categoría aquí en ingresos y gastos que el usuario puede modificar. Las
   * transferencias conservan su flujo (pago de tarjeta y avance llevan su categoría de sistema).
   */
  protected readonly canCategorize = computed(() => {
    const item = this.transaction();

    return item !== null && item.canModify && item.type !== 'transfer';
  });

  /** «Sin categoría» y las categorías activas del tipo, más la actual aunque esté desactivada. */
  protected readonly categoryChoices = computed<SelectOption<number | null>[]>(() => {
    const item = this.transaction();

    if (!item || this.translations() === null) {
      return [];
    }

    const names = this.categoryNames();
    const options = this.categoryOptions()
      .filter((category) => categoryAppliesTo(category, item.type) && (category.isActive || category.id === item.categoryId))
      .map((category) => ({ value: category.id as number | null, label: String(names.get(category.id) ?? category.name) }))
      .sort((a, b) => a.label.localeCompare(b.label));

    return [{ value: null, label: this.transloco.translate('transactions.form.noCategory') }, ...options];
  });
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

  /** Cuenta de la que salió el gasto (la tarjeta, en una compra a cuotas). */
  protected readonly account = computed(() => {
    const id = this.transaction()?.fromAccountId ?? this.transaction()?.toAccountId ?? null;

    return id === null ? null : (this.accounts().find((account) => account.id === id) ?? null);
  });

  protected readonly categoryName = computed(() => {
    const id = this.transaction()?.categoryId;

    return id == null ? null : (this.categoryNames().get(id) ?? null);
  });

  /** Moneda del monto: la de la cuenta origen, o la del movimiento si la cuenta ya no está. */
  protected readonly currency = computed(
    () => this.transaction()?.fromCurrency ?? this.account()?.currency ?? 'COP',
  );

  protected readonly rows = computed<ScheduleRow[]>(() => {
    const next = this.account()?.nextStatementDate ?? null;

    return (this.transaction()?.schedule ?? []).map((item) => ({ item, state: installmentState(item, next) }));
  });

  /** Totales del plan: interés, total a pagar y lo que queda después del extracto abierto. */
  protected readonly totals = computed(() => {
    const rows = this.rows();
    const remaining = rows.filter((row) => row.state === 'pending');

    return {
      interest: rows.reduce((sum, row) => sum + row.item.interest, 0),
      total: rows.reduce((sum, row) => sum + row.item.amount, 0),
      remainingCount: remaining.length,
      remainingAmount: remaining.reduce((sum, row) => sum + row.item.amount, 0),
    };
  });

  /** La cuota del extracto abierto, para enlazar a ese extracto. */
  protected readonly currentRow = computed(() => this.rows().find((row) => row.state === 'current') ?? null);

  /** El presupuesto se abre en el mes de la cuota del extracto abierto, o en el de la primera cuota. */
  protected readonly budgetQuery = computed(() => {
    const item = this.currentRow()?.item ?? this.transaction()?.schedule[0];

    return item ? { month: monthKey(item) } : {};
  });

  /** Si la compra se hizo después del corte de su mes, la primera cuota cae en el mes siguiente. */
  protected readonly firstAfterCut = computed(() => {
    const transaction = this.transaction();
    const first = transaction?.schedule[0];

    if (!transaction || !first) {
      return null;
    }

    const purchaseMonth = dayOf(transaction.date).slice(0, 7);

    return purchaseMonth !== monthKey(first) ? first : null;
  });

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed())
      .subscribe((params) => {
        this.transactionId = Number(params.get('id'));
        this.load();
      });

    this.categoryControl.valueChanges.pipe(takeUntilDestroyed()).subscribe((id) => this.categorize(id));

    // Lleva el foco al título para que el lector de pantalla anuncie el panel recién abierto.
    afterNextRender(() => this.heading()?.nativeElement.focus());
  }

  protected load(): void {
    const id = this.transactionId;

    if (id === null || !Number.isInteger(id)) {
      this.status.set('notFound');
      return;
    }

    this.status.set('loading');
    this.loadError.set('');
    this.askingDelete.set(false);
    this.categorizeResult.set(null);
    this.getTransaction.execute(id).subscribe({
      next: (transaction) => {
        this.transaction.set(transaction);
        this.categoryControl.setValue(transaction.categoryId, { emitEvent: false });
        this.status.set('ready');
      },
      error: (error: unknown) => {
        if (error instanceof TransactionError && error.code === TransactionErrorCode.NotFound) {
          this.status.set('notFound');
          return;
        }

        this.loadError.set(
          error instanceof TransactionError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY),
        );
        this.status.set('error');
      },
    });
  }

  /**
   * Cambia solo la categoría del movimiento. El monto, las cuentas y las cuotas no se tocan, así que
   * los saldos y el gasto del mes siguen iguales; el listado se refresca para mostrar el cambio.
   */
  protected categorize(categoryId: number | null): void {
    const item = this.transaction();

    if (!item || this.isCategorizing() || categoryId === item.categoryId) {
      return;
    }

    this.isCategorizing.set(true);
    this.categoryControl.disable({ emitEvent: false });
    this.categorizeResult.set(null);
    this.categorizeTransaction
      .execute(item.id, categoryId)
      .pipe(
        finalize(() => {
          this.isCategorizing.set(false);
          this.categoryControl.enable({ emitEvent: false });
        }),
      )
      .subscribe({
        next: (updated) => {
          this.transaction.set({ ...item, ...updated });
          this.categoryControl.setValue(updated.categoryId, { emitEvent: false });
          this.categorizeResult.set({ kind: 'saved' });
          this.workspace?.refresh();
        },
        error: (error: unknown) => {
          // Se vuelve a pintar la categoría que tenía y se recargan las opciones por si alguna cambió.
          this.categoryControl.setValue(item.categoryId, { emitEvent: false });
          this.reloadCategories.next();
          this.categorizeResult.set({
            kind: 'error',
            message: error instanceof TransactionError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY),
          });
        },
      });
  }

  /** Nombre del movimiento en la confirmación: su descripción o su tipo. */
  protected label(transaction: Transaction): string {
    return transactionName(transaction, (key) => this.transloco.translate(key));
  }

  /** Tras eliminarlo, vuelve al listado conservando sus filtros. */
  protected afterDelete(): void {
    void this.router.navigate([LIST_URL], { queryParams: this.router.parseUrl(this.router.url).queryParams });
  }

  protected money(amount: number): string {
    return formatMoney(amount, this.currency(), this.locale());
  }

  /** Mes `{year, month}` como `YYYY-MM-01`, para el `DatePipe` en UTC. */
  protected monthDate(month: { year: number; month: number }): string {
    return `${monthKey(month)}-01`;
  }

  protected monthKey(month: { year: number; month: number }): string {
    return monthKey(month);
  }
}

function monthKey({ year, month }: { year: number; month: number }): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}
