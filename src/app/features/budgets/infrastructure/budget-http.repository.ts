import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { EMPTY, Observable, OperatorFunction, catchError, expand, forkJoin, map, pipe, reduce, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import { GENERIC_ERROR_KEY, apiErrorCode, resolveApiError } from '@core/http/api-error';
import {
  BudgetCategoryOption,
  BudgetCategoryType,
  BudgetKey,
  BudgetMonth,
  BudgetMovement,
  BudgetProjection,
  BudgetRow,
  BudgetSource,
  BudgetSummary,
  BudgetTotal,
  BUDGET_TIME_ZONE,
} from '../domain/budget';
import { BudgetError, isBudgetErrorCode } from '../domain/budget-error';
import {
  BudgetCategoryOptionsRepository,
  BudgetMovementsRepository,
  BudgetRepository,
  BudgetTarget,
} from '../domain/budget.repository';
import { BUDGET_ERROR_KEYS } from './budget-error-messages';
import {
  BudgetAccountDto,
  BudgetCategoryOptionDto,
  BudgetProjectionDto,
  BudgetTotalDto,
  BudgetTransactionDto,
  BudgetRowDto,
  BudgetTransactionPageDto,
  BudgetSummaryDto,
  MonthBudgetRequestDto,
  RecurringBudgetRequestDto,
} from './budget.dto';

/** Identificador que usa el backend (`transactionTypeId`) para los tipos que admiten tope. */
const TYPES_BY_ID = new Map<number, BudgetCategoryType>([
  [2, 'expense'],
  [3, 'transfer'],
]);

const SOURCES: readonly BudgetSource[] = ['recurring', 'month', 'none'];

/** Respuesta con un valor que la app no conoce: se trata como inválida en vez de inventar uno. */
export class InvalidResponseError extends Error {}

function toRow(dto: BudgetRowDto): BudgetRow {
  const source = SOURCES.find((item) => item === dto.source);

  if (source === undefined) {
    throw new InvalidResponseError(String(dto.source));
  }

  const scheduledAmount = dto.scheduledAmount ?? 0;
  const estimatedInterest = dto.estimatedInterest ?? 0;
  const projectedSpent = dto.projectedSpent ?? dto.spentAmount + estimatedInterest;

  return {
    categoryId: dto.categoryId,
    categoryName: dto.categoryName,
    categoryType: TYPES_BY_ID.get(dto.categoryTypeId) ?? null,
    currency: dto.currency,
    currencyId: dto.currencyId,
    budgetAmount: dto.budgetAmount,
    spentAmount: dto.spentAmount,
    availableAmount: dto.availableAmount,
    percentUsed: dto.percentUsed ?? null,
    recurringAmount: dto.recurringAmount ?? null,
    source,
    monthAmount: dto.monthAmount ?? null,
    overrunAmount: dto.overrunAmount ?? Math.max(0, source === 'none' ? 0 : dto.spentAmount - dto.budgetAmount),
    installmentsSpent: dto.installmentsSpent ?? 0,
    scheduledAmount,
    recognizedAmount: dto.recognizedAmount ?? dto.spentAmount - scheduledAmount,
    estimatedInterest,
    projectedSpent,
    projectedAvailable: dto.projectedAvailable ?? dto.budgetAmount - projectedSpent,
    installments: (dto.installments ?? []).map((item) => ({
      transactionId: item.transactionId,
      description: item.description ?? null,
      number: item.number,
      installments: item.installments,
      accountId: item.accountId,
      accountName: item.accountName,
      purchaseDate: toDay(item.purchaseDate),
      dueDate: item.dueDate ? toDay(item.dueDate) : toDay(item.purchaseDate),
      amount: item.amount,
      isScheduled: item.isScheduled ?? false,
    })),
  };
}

/** Día `YYYY-MM-DD`: tal cual si ya lo es; si es un instante, el día en hora de Colombia. */
function toDay(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }

  // `en-CA` formatea las fechas como `YYYY-MM-DD`.
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUDGET_TIME_ZONE }).format(new Date(value));
}

/** Desfase de Colombia respecto a UTC, en horas; no tiene horario de verano. */
const TIME_ZONE_OFFSET_HOURS = -5;

/** Rango de instantes UTC del mes completo en hora de Colombia; ambos límites incluidos. */
function monthRange({ year, month }: BudgetMonth): { fromDate: string; toDate: string } {
  const start = Date.UTC(year, month - 1, 1, -TIME_ZONE_OFFSET_HOURS);
  const next = Date.UTC(year, month, 1, -TIME_ZONE_OFFSET_HOURS);

  return { fromDate: new Date(start).toISOString(), toDate: new Date(next - 1).toISOString() };
}

/** Movimientos por página para «Lo que cuenta este mes»; se piden todas las páginas del mes. */
const MOVEMENTS_PAGE_SIZE = 50;
/** Tope de páginas por si el backend no informa el total: evita un bucle sin fin. */
const MOVEMENTS_MAX_PAGES = 40;

function toTotal(dto: BudgetTotalDto): BudgetTotal {
  const projectedSpent = dto.projectedSpent ?? dto.spent;

  return {
    currency: dto.currency,
    budget: dto.budget,
    spent: dto.spent,
    available: dto.available,
    installmentsSpent: dto.installmentsSpent ?? 0,
    overrun: dto.overrun ?? 0,
    projectedSpent,
    projectedAvailable: dto.projectedAvailable ?? dto.budget - projectedSpent,
    uncategorizedSpent: dto.uncategorizedSpent ?? 0,
  };
}

function toSummary(dto: BudgetSummaryDto): BudgetSummary {
  return {
    year: dto.year,
    month: dto.month,
    isClosed: dto.isClosed,
    isFuture: dto.isFuture ?? false,
    rows: (dto.rows ?? []).map(toRow),
    totals: (dto.totals ?? []).map(toTotal),
  };
}

function toProjection(dto: BudgetProjectionDto): BudgetProjection {
  return { months: (dto.months ?? []).map(toSummary) };
}

function toCategoryOption(dto: BudgetCategoryOptionDto): BudgetCategoryOption {
  return {
    id: dto.id,
    name: dto.name,
    type: TYPES_BY_ID.get(dto.transactionTypeId) ?? null,
    isActive: dto.isActive !== false,
  };
}

/** Extrae `data` del sobre de respuesta; un éxito sin `data` se trata como fallo. */
export function unwrap<T>(): OperatorFunction<ApiResponse<T>, T> {
  return map((response) => {
    if (!response?.isSuccess || response.data === null || response.data === undefined) {
      throw response;
    }

    return response.data;
  });
}

/** Para las escrituras solo importa que el sobre diga éxito; `data` no se usa. */
export function unwrapVoid(): OperatorFunction<ApiResponse<unknown> | null, void> {
  return map((response) => {
    // Un 204 sin cuerpo también es éxito.
    if (response !== null && !response.isSuccess) {
      throw response;
    }
  });
}

/** Convierte cualquier fallo del backend en un `BudgetError` traducido que conserva su código. */
function toBudgetError(error: unknown, transloco: TranslocoService): BudgetError {
  if (error instanceof InvalidResponseError) {
    return new BudgetError(transloco.translate(GENERIC_ERROR_KEY));
  }

  const code = apiErrorCode(error);
  const message = resolveApiError(error, BUDGET_ERROR_KEYS, (key) => transloco.translate(key));

  return new BudgetError(message, isBudgetErrorCode(code) ? code : null);
}

export function toErrors<T>(transloco: TranslocoService): OperatorFunction<T, T> {
  return pipe(catchError((error: unknown) => throwError(() => toBudgetError(error, transloco))));
}

@Injectable()
export class BudgetHttpRepository extends BudgetRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly baseUrl = `${environment.apiUrl}/api/v1/budgets`;

  summary({ year, month }: BudgetMonth): Observable<BudgetSummary> {
    const params = new HttpParams().set('year', year).set('month', month);

    return this.http
      .get<ApiResponse<BudgetSummaryDto>>(`${this.baseUrl}/summary`, { params })
      .pipe(unwrap(), map(toSummary), toErrors(this.transloco));
  }

  projection(from: BudgetMonth | null, months: number): Observable<BudgetProjection> {
    let params = new HttpParams().set('months', months);

    if (from) {
      params = params.set('year', from.year).set('month', from.month);
    }

    return this.http
      .get<ApiResponse<BudgetProjectionDto>>(`${this.baseUrl}/projection`, { params })
      .pipe(unwrap(), map(toProjection), toErrors(this.transloco));
  }

  saveRecurring(target: BudgetTarget, amount: number, from: BudgetMonth): Observable<void> {
    const body: RecurringBudgetRequestDto = {
      categoryId: target.categoryId,
      currencyId: target.currencyId,
      amount,
      fromYear: from.year,
      fromMonth: from.month,
    };

    return this.http
      .put<ApiResponse<unknown> | null>(`${this.baseUrl}/recurring`, body)
      .pipe(unwrapVoid(), toErrors(this.transloco));
  }

  removeRecurring(key: BudgetKey, from: BudgetMonth): Observable<void> {
    const params = new HttpParams()
      .set('currencyId', key.currencyId)
      .set('fromYear', from.year)
      .set('fromMonth', from.month);

    return this.http
      .delete<ApiResponse<unknown> | null>(`${this.baseUrl}/recurring/${key.categoryId}`, { params })
      .pipe(unwrapVoid(), toErrors(this.transloco));
  }

  saveMonth({ year, month }: BudgetMonth, target: BudgetTarget, amount: number): Observable<void> {
    const body: MonthBudgetRequestDto = { categoryId: target.categoryId, currencyId: target.currencyId, amount };

    return this.http
      .put<ApiResponse<unknown> | null>(`${this.baseUrl}/${year}/${month}`, body)
      .pipe(unwrapVoid(), toErrors(this.transloco));
  }

  removeMonth({ year, month }: BudgetMonth, key: BudgetKey): Observable<void> {
    const params = new HttpParams().set('currencyId', key.currencyId);

    return this.http
      .delete<ApiResponse<unknown> | null>(`${this.baseUrl}/${year}/${month}/${key.categoryId}`, { params })
      .pipe(unwrapVoid(), toErrors(this.transloco));
  }
}

/** Lee las categorías del usuario, activas y desactivadas. */
@Injectable()
export class BudgetCategoryOptionsHttpRepository extends BudgetCategoryOptionsRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/categories`;

  list(): Observable<BudgetCategoryOption[]> {
    return this.http
      .get<ApiResponse<BudgetCategoryOptionDto[]>>(this.url, { params: { status: 'all' } })
      .pipe(
        unwrap(),
        map((dtos) => dtos.map(toCategoryOption)),
        toErrors(this.transloco),
      );
  }
}

/**
 * Lee los gastos de una categoría en el mes y deja solo los de cuentas normales en la moneda pedida:
 * las compras con tarjeta cuentan por cuota y ya llegan en el resumen. El backend no filtra por tipo
 * de cuenta, así que se cruzan con las cuentas.
 */
@Injectable()
export class BudgetMovementsHttpRepository extends BudgetMovementsRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly transactionsUrl = `${environment.apiUrl}/api/v1/transactions`;
  private readonly accountsUrl = `${environment.apiUrl}/api/v1/accounts`;

  list(month: BudgetMonth, key: BudgetKey, type: BudgetCategoryType): Observable<BudgetMovement[]> {
    const range = monthRange(month);
    const params = new HttpParams()
      .set('pageSize', MOVEMENTS_PAGE_SIZE)
      .set('fromDate', range.fromDate)
      .set('toDate', range.toDate)
      .set('categoryId', key.categoryId)
      .set('type', type);

    const pageOf = (page: number) =>
      this.http
        .get<ApiResponse<BudgetTransactionPageDto>>(this.transactionsUrl, { params: params.set('page', page) })
        .pipe(unwrap());
    // Sigue pidiendo páginas mientras falten movimientos según `totalItems` (o, sin él, mientras lleguen llenas).
    const items = pageOf(1).pipe(
      expand((page, index) => {
        const count = page.items?.length ?? 0;
        const loaded = (index + 1) * MOVEMENTS_PAGE_SIZE;
        const hasTotal = typeof page.totalItems === 'number' && Number.isFinite(page.totalItems);
        const more =
          hasTotal ? loaded < page.totalItems! && count > 0 : count === MOVEMENTS_PAGE_SIZE;

        if (more && !hasTotal && index + 1 >= MOVEMENTS_MAX_PAGES) {
          throw new InvalidResponseError('Movement pagination limit reached without a total count');
        }

        return more ? pageOf(index + 2) : EMPTY;
      }),
      reduce((all: BudgetTransactionDto[], page) => all.concat(page.items ?? []), []),
    );

    return forkJoin({
      items,
      accounts: this.http.get<ApiResponse<BudgetAccountDto[]>>(this.accountsUrl).pipe(unwrap()),
    }).pipe(
      map(({ items, accounts }) => {
        const byId = new Map(accounts.map((account) => [account.id, account]));

        return items.flatMap((item): BudgetMovement[] => {
          const account = item.fromAccountId === null ? undefined : byId.get(item.fromAccountId);

          if (!account || account.kind === 'credit_card' || account.currency !== key.currency) {
            return [];
          }

          return [
            {
              transactionId: item.id,
              description: item.description ?? null,
              accountName: account.name,
              date: item.date,
              amount: item.amount,
            },
          ];
        });
      }),
      toErrors(this.transloco),
    );
  }
}
