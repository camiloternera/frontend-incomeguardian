import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { InfoTooltipComponent } from '@shared/ui/info-tooltip/info-tooltip.component';
import { ListBudgetMovementsUseCase } from '../../../application/budget-use-cases';
import { BudgetMonth, BudgetMovement, BudgetRow } from '../../../domain/budget';
import { BudgetError } from '../../../domain/budget-error';
import { formatMoney } from '../../budget-format';

/** Gastos de cuentas normales del mes: cargando, listos o con error. */
type MovementsState =
  | { status: 'loading' }
  | { status: 'ready'; movements: BudgetMovement[] }
  | { status: 'error'; message: string };

/** Una línea de «Lo que cuenta este mes»: una cuota con tarjeta o un gasto de una cuenta normal. */
interface SpentLine {
  key: string;
  transactionId: number;
  description: string | null;
  /** Texto de la cuota y la cuenta, ya traducido. */
  meta: string;
  amount: string;
  /** Fecha para ordenar, `YYYY-MM-DD` o instante ISO. */
  sortDate: string;
  /** Cuota programada: su extracto aún no cierra y el monto es estimado. */
  scheduled: boolean;
}

/**
 * Cómo va una categoría en el mes frente a su límite (consumo reconocido, programado y proyectado) y qué gastos lo
 * consumen: las cuotas con tarjeta cuya fecha límite de pago cae en el mes y los gastos de cuentas normales.
 */
@Component({
  selector: 'app-budget-month-detail',
  imports: [DatePipe, RouterLink, TranslocoDirective, InfoTooltipComponent],
  templateUrl: './budget-month-detail.component.html',
})
export class BudgetMonthDetailComponent {
  private readonly listMovements = inject(ListBudgetMovementsUseCase);
  private readonly transloco = inject(TranslocoService);

  readonly row = input.required<BudgetRow>();
  readonly month = input.required<BudgetMonth>();

  protected readonly locale = inject(LanguageService).language;
  protected readonly movements = signal<MovementsState>({ status: 'loading' });

  /**
   * Desglose del consumo frente al límite: lo reconocido, lo programado (cuotas cuyo extracto no ha cerrado), los
   * intereses estimados y lo que queda. El límite es el que definió el usuario; las cuotas no lo cambian.
   */
  protected readonly breakdown = computed(() => {
    const row = this.row();
    const money = (amount: number) => formatMoney(amount, row.currency, this.locale());
    const hasLimit = row.source !== 'none';
    const projected = row.estimatedInterest > 0;

    return {
      limit: hasLimit ? money(row.budgetAmount) : null,
      recognized: money(row.recognizedAmount),
      scheduled: row.scheduledAmount > 0 ? money(row.scheduledAmount) : null,
      spent: money(row.spentAmount),
      installmentsSpent: row.installmentsSpent > 0 ? money(row.installmentsSpent) : null,
      remaining: hasLimit ? money(row.availableAmount) : null,
      remainingNegative: row.availableAmount < 0,
      overrun: hasLimit && row.overrunAmount > 0 ? money(row.overrunAmount) : null,
      estimatedInterest: projected ? money(row.estimatedInterest) : null,
      projectedSpent: projected ? money(row.projectedSpent) : null,
      projectedRemaining: projected && hasLimit ? money(row.projectedAvailable) : null,
      projectedNegative: row.projectedAvailable < 0,
    };
  });

  /** Cuotas con tarjeta y gastos de cuentas normales, del más reciente al más antiguo. */
  protected readonly spentLines = computed<SpentLine[] | null>(() => {
    const row = this.row();
    const state = this.movements();
    const money = (amount: number) => formatMoney(amount, row.currency, this.locale());

    if (state.status !== 'ready') {
      return null;
    }

    // «Nov 2» / «2 nov»: día y mes en el orden de cada idioma.
    const dueFormat = new Intl.DateTimeFormat(this.locale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });

    const installments = row.installments.map((item) => ({
      key: `i-${item.transactionId}-${item.number}`,
      transactionId: item.transactionId,
      description: item.description,
      meta: this.transloco.translate(
        item.installments > 1 ? 'budgets.detail.installmentMeta' : 'budgets.detail.singleMeta',
        {
          number: item.number,
          total: item.installments,
          account: item.accountName,
          due: dueFormat.format(new Date(`${item.dueDate}T12:00:00Z`)),
        },
      ),
      amount: money(item.amount),
      sortDate: item.dueDate,
      scheduled: item.isScheduled,
    }));
    const movements = state.movements.map((item) => ({
      key: `m-${item.transactionId}`,
      transactionId: item.transactionId,
      description: item.description,
      meta: item.accountName,
      amount: money(item.amount),
      sortDate: item.date,
      scheduled: false,
    }));

    return [...installments, ...movements].sort((a, b) => b.sortDate.localeCompare(a.sortDate));
  });

  constructor() {
    // Se vuelve a pedir al cambiar de fila o de mes.
    toObservable(computed(() => ({ row: this.row(), month: this.month() })))
      .pipe(
        switchMap(({ row, month }) =>
          row.categoryType === null
            ? of<MovementsState>({ status: 'ready', movements: [] })
            : this.listMovements.execute(month, { categoryId: row.categoryId, currency: row.currency, currencyId: row.currencyId }, row.categoryType).pipe(
                map((movements): MovementsState => ({ status: 'ready', movements })),
                catchError((error: unknown) =>
                  of<MovementsState>({
                    status: 'error',
                    message: error instanceof BudgetError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY),
                  }),
                ),
                startWith<MovementsState>({ status: 'loading' }),
              ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.movements.set(state));
  }

  /** Mes como `YYYY-MM-01` para el `DatePipe` en UTC. */
  protected monthDate(): string {
    const { year, month } = this.month();

    return `${year}-${String(month).padStart(2, '0')}-01`;
  }
}
