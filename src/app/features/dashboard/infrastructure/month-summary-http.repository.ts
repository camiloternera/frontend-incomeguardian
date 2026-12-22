import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, catchError, map, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import {
  CashFlowSummary,
  CategorySpent,
  ExpenseBreakdown,
  ExpenseComponent,
  HORIZON_TYPES,
  HorizonRequest,
  HorizonType,
  MonthSummary,
  MonthlyExpenseDetail,
  SummaryHorizon,
  SummaryMonth,
} from '../domain/month-summary';
import { FinancialPreferences, MonthSummaryRepository } from '../domain/month-summary.repository';
import { toDashboardError } from './dashboard-api-error';
import {
  CashFlowDto,
  CategorySpentDto,
  CurrencyMonthDto,
  ExpenseBreakdownDto,
  FinancialPreferencesDto,
  HorizonDto,
  MonthSummaryDto,
  MonthlyExpensesDto,
} from './month-summary.dto';

const EMPTY_BREAKDOWN: ExpenseBreakdown = {
  direct: 0,
  installmentPrincipal: 0,
  interest: 0,
  fees: 0,
  taxes: 0,
  total: 0,
  estimatedInterest: 0,
};

const EMPTY_FLOW: CashFlowSummary = {
  income: 0,
  expenses: 0,
  cardPayments: 0,
  toCushion: 0,
  fromCushion: 0,
  cardAdvances: 0,
  taxes: 0,
  taxRefunds: 0,
  inflow: 0,
  outflow: 0,
  net: 0,
};

const COMPONENTS: readonly ExpenseComponent[] = ['direct', 'installmentPrincipal', 'interest', 'fee', 'tax'];

/** Una categoría con un tipo desconocido no suma al gasto: se descarta en vez de inventarle uno. */
function toCategories(dtos: CategorySpentDto[]): CategorySpent[] {
  return dtos.flatMap((dto) =>
    dto.type === 'expense' || dto.type === 'transfer'
      ? [{ categoryId: dto.categoryId, name: dto.name, type: dto.type, spent: dto.spent }]
      : [],
  );
}

function toBreakdown(dto: ExpenseBreakdownDto | null | undefined): ExpenseBreakdown {
  return dto
    ? {
        direct: dto.direct,
        installmentPrincipal: dto.installmentPrincipal,
        interest: dto.interest,
        fees: dto.fees,
        taxes: dto.taxes,
        total: dto.total,
        estimatedInterest: dto.estimatedInterest,
      }
    : EMPTY_BREAKDOWN;
}

function toFlow(dto: CashFlowDto | null | undefined): CashFlowSummary {
  return dto
    ? {
        income: dto.income,
        expenses: dto.expenses,
        cardPayments: dto.cardPayments,
        toCushion: dto.toCushion,
        fromCushion: dto.fromCushion,
        cardAdvances: dto.cardAdvances,
        taxes: dto.taxes ?? 0,
        taxRefunds: dto.taxRefunds ?? 0,
        inflow: dto.inflow,
        outflow: dto.outflow,
        net: dto.net,
      }
    : EMPTY_FLOW;
}

function toHorizonType(value: string | null | undefined): HorizonType | null {
  return HORIZON_TYPES.find((type) => type === value) ?? null;
}

function toHorizon(dto: HorizonDto | null | undefined): SummaryHorizon | null {
  const type = toHorizonType(dto?.type);

  if (!dto || !type) {
    return null;
  }

  return {
    type,
    requestedType: toHorizonType(dto.requestedType) ?? type,
    startDate: dto.startDate,
    endDate: dto.endDate,
    isFallback: dto.isFallback,
    expectedIncomeDay: dto.expectedIncomeDay ?? null,
    nextIncomeDate: dto.nextIncomeDate ?? null,
    nextIncomeSource: dto.nextIncomeSource === 'recurring' || dto.nextIncomeSource === 'expectedIncomeDay' ? dto.nextIncomeSource : null,
    awaitedIncomeDate: dto.awaitedIncomeDate ?? null,
    lookAheadEndDate: dto.lookAheadEndDate ?? null,
    pendingIncomes: (dto.pendingIncomes ?? []).map((income) => ({
      occurrenceId: income.occurrenceId,
      name: income.name,
      expectedDate: income.expectedDate.slice(0, 10),
      amount: income.amount ?? null,
      currency: income.currency,
      isOverdue: income.isOverdue,
    })),
  };
}

function toCurrency(item: CurrencyMonthDto): MonthSummary['currencies'][number] {
  const operatingCash = item.cash ?? 0;

  return {
    currency: item.currency,
    income: item.income,
    incomePayments: item.incomePayments,
    spent: item.spent,
    balance: item.balance ?? item.income - item.spent,
    economicExpenses: item.economicExpenses ?? 0,
    economicResult: item.economicResult ?? 0,
    operatingCash,
    cushionBalance: item.cushionBalance ?? 0,
    totalDebt: item.totalDebt ?? 0,
    totalDebtEstimated: item.totalDebtEstimated ?? 0,
    committed: item.committed,
    committedEstimated: item.committedEstimated ?? 0,
    voluntaryReserves: item.voluntaryReserves ?? 0,
    // El backend siempre lo envía; el respaldo solo cubre una respuesta incompleta y no se recalcula aparte.
    availableToSpend: item.available ?? operatingCash - item.committed - (item.voluntaryReserves ?? 0),
    // Sin el campo (backend anterior a la fase 06), el disponible es estimado si el comprometido tiene interés estimado.
    availableIsEstimated: item.availableIsEstimated ?? (item.committedEstimated ?? 0) > 0,
    // Sin el campo (backend anterior a la fase 07) no se sabe de proyecciones incompletas: no se inventa el aviso.
    incompleteProjections: item.incompleteProjections ?? 0,
    dueAfterHorizon: item.dueAfterHorizon ?? null,
    breakdown: toBreakdown(item.expenseBreakdown),
    obligations: (item.obligations ?? []).map((obligation) => ({
      accountId: obligation.accountId,
      accountName: obligation.accountName,
      statementYear: obligation.statementYear,
      statementMonth: obligation.statementMonth,
      dueDate: obligation.dueDate,
      amount: obligation.amount,
      estimatedInterest: obligation.estimatedInterest,
      isOverdue: obligation.isOverdue,
    })),
    flow: toFlow(item.flow),
    history: (item.history ?? []).map((point) => ({
      year: point.year,
      month: point.month,
      income: point.income,
      spent: point.spent,
      inflow: point.inflow ?? 0,
      outflow: point.outflow ?? 0,
    })),
    categories: toCategories(item.categories ?? []),
    // Sin el campo (backend anterior a la fase 10) no hay proyección de recurrentes.
    recurring: item.recurring ? { ...item.recurring } : null,
  };
}

function toSummary(dto: MonthSummaryDto): MonthSummary {
  return {
    year: dto.year,
    month: dto.month,
    today: dto.today ?? null,
    horizon: toHorizon(dto.horizon),
    currencies: (dto.currencies ?? []).map(toCurrency),
    uncategorized: dto.uncategorized ?? 0,
  };
}

function toDetail(dto: MonthlyExpensesDto, currency: string): MonthlyExpenseDetail {
  const match = (dto.currencies ?? []).find((item) => item.currency === currency);

  return {
    currency,
    breakdown: toBreakdown(match?.breakdown),
    items: (match?.items ?? []).flatMap((item) => {
      const component = COMPONENTS.find((value) => value === item.component);

      return component
        ? [
            {
              component,
              transactionId: item.transactionId ?? null,
              installmentNumber: item.installmentNumber ?? null,
              installmentCount: item.installmentCount,
              date: item.date,
              recognitionDate: item.recognitionDate,
              description: item.description ?? null,
              categoryId: item.categoryId ?? null,
              categoryName: item.categoryName,
              accountName: item.accountName,
              amount: item.amount,
              isEstimated: item.isEstimated,
            },
          ]
        : [];
    }),
  };
}

/** Lee las cifras del Resumen desde el backend. */
@Injectable()
export class MonthSummaryHttpRepository extends MonthSummaryRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/dashboard`;
  private readonly preferencesUrl = `${environment.apiUrl}/api/v1/User/preferences/financial`;

  summary({ year, month }: SummaryMonth, horizon?: HorizonRequest | null): Observable<MonthSummary> {
    let params = new HttpParams().set('year', year).set('month', month);

    if (horizon) {
      params = params.set('horizon', horizon.type);

      if (horizon.type === 'CustomDate' && horizon.endDate) {
        params = params.set('horizonEnd', horizon.endDate);
      }
    }

    return this.unwrap(this.http.get<ApiResponse<MonthSummaryDto>>(`${this.url}/summary`, { params })).pipe(map(toSummary));
  }

  monthlyExpenses({ year, month }: SummaryMonth, currency: string): Observable<MonthlyExpenseDetail> {
    const params = new HttpParams().set('year', year).set('month', month).set('currency', currency);

    return this.unwrap(this.http.get<ApiResponse<MonthlyExpensesDto>>(`${this.url}/monthly-expenses`, { params })).pipe(
      map((dto) => toDetail(dto, currency)),
    );
  }

  saveFinancialPreferences(preferences: FinancialPreferences): Observable<FinancialPreferences> {
    const body: FinancialPreferencesDto = {
      expectedIncomeDay: preferences.expectedIncomeDay,
      financialHorizon: preferences.financialHorizon,
    };

    return this.unwrap(this.http.put<ApiResponse<FinancialPreferencesDto>>(this.preferencesUrl, body)).pipe(
      map((dto) => {
        const type = toHorizonType(dto.financialHorizon);

        return {
          expectedIncomeDay: dto.expectedIncomeDay ?? null,
          financialHorizon: type && type !== 'CustomDate' ? type : 'EndOfMonth',
        };
      }),
    );
  }

  /** Un 2xx es éxito salvo que el sobre diga lo contrario; todo fallo sale como `DashboardError`. */
  private unwrap<T>(request: Observable<ApiResponse<T>>): Observable<T> {
    return request.pipe(
      map((response) => {
        if (!response?.isSuccess || response.data === null || response.data === undefined) {
          throw response;
        }

        return response.data;
      }),
      catchError((error: unknown) => throwError(() => toDashboardError(error, (key) => this.transloco.translate(key)))),
    );
  }
}
