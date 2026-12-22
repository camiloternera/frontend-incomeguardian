import { Observable, of, throwError } from 'rxjs';
import {
  CurrencyMonth,
  HorizonRequest,
  MonthFlow,
  MonthSummary,
  MonthlyExpenseDetail,
  SummaryHorizon,
  SummaryMonth,
  todayInDashboardZone,
} from '../domain/month-summary';
import { FinancialPreferences, MonthSummaryRepository } from '../domain/month-summary.repository';

/** Los meses que terminan en `last`, del más antiguo al más reciente, con ingreso, gasto, entradas y salidas. */
function historyEndingIn(last: SummaryMonth, figures: [number, number, number, number][]): MonthFlow[] {
  return figures.map(([income, spent, inflow, outflow], index) => {
    const offset = index - (figures.length - 1);
    const date = new Date(Date.UTC(last.year, last.month - 1 + offset, 1));

    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, income, spent, inflow, outflow };
  });
}

/** El horizonte que devolvería el backend para hoy: hasta fin de mes salvo que se pida otro. */
export function sampleHorizon(request: HorizonRequest | null = null, today = todayInDashboardZone()): SummaryHorizon {
  const [year, month] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthEnd = `${today.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
  const type = request?.type ?? 'EndOfMonth';
  const endDate = type === 'CustomDate' && request?.endDate ? request.endDate : monthEnd;

  return {
    type: type === 'NextIncome' ? 'EndOfMonth' : type,
    requestedType: type,
    startDate: today,
    endDate,
    isFallback: type === 'NextIncome',
    expectedIncomeDay: null,
    nextIncomeDate: null,
    nextIncomeSource: null,
    awaitedIncomeDate: null,
    lookAheadEndDate: null,
    pendingIncomes: [],
  };
}

/** Pesos del caso 1 de la fase 02: compra con tarjeta a 12 cuotas y colchón aparte. */
export function sampleCop(month: SummaryMonth): CurrencyMonth {
  return {
    currency: 'COP',
    income: 4_500_000,
    incomePayments: 2,
    spent: 1_700_000,
    balance: 2_800_000,
    economicExpenses: 3_900_000,
    economicResult: 600_000,
    operatingCash: 4_000_000,
    cushionBalance: 3_000_000,
    totalDebt: 2_400_000,
    totalDebtEstimated: 0,
    committed: 200_000,
    committedEstimated: 0,
    voluntaryReserves: 0,
    availableToSpend: 3_800_000,
    availableIsEstimated: false,
    incompleteProjections: 0,
    dueAfterHorizon: null,
    breakdown: {
      direct: 1_500_000,
      installmentPrincipal: 200_000,
      interest: 0,
      fees: 0,
      taxes: 0,
      total: 1_700_000,
      estimatedInterest: 0,
    },
    obligations: [
      {
        accountId: 9,
        accountName: 'Visa',
        statementYear: month.year,
        statementMonth: month.month,
        dueDate: `${month.year}-${String(month.month).padStart(2, '0')}-25`,
        amount: 200_000,
        estimatedInterest: 0,
        isOverdue: false,
      },
    ],
    flow: {
      income: 4_500_000,
      expenses: 1_500_000,
      cardPayments: 0,
      toCushion: 0,
      fromCushion: 0,
      cardAdvances: 0,
      taxes: 0,
      taxRefunds: 0,
      inflow: 4_500_000,
      outflow: 1_500_000,
      net: 3_000_000,
    },
    history: historyEndingIn(month, [
      [4_100_000, 3_700_000, 4_100_000, 3_900_000],
      [4_000_000, 3_500_000, 4_000_000, 3_600_000],
      [4_500_000, 1_700_000, 4_500_000, 1_500_000],
    ]),
    categories: [
      { categoryId: 1, name: 'Vivienda', type: 'expense', spent: 1_150_000 },
      { categoryId: 2, name: 'Comida y mercado', type: 'expense', spent: 350_000 },
      { categoryId: null, name: 'Sin categorizar', type: 'expense', spent: 200_000 },
    ],
    recurring: null,
  };
}

/** Dólares: solo un ingreso y un gasto directo, sin tarjetas. */
export function sampleUsd(month: SummaryMonth): CurrencyMonth {
  return {
    ...sampleCop(month),
    currency: 'USD',
    income: 1_200,
    incomePayments: 1,
    spent: 300,
    balance: 900,
    economicExpenses: 300,
    economicResult: 900,
    operatingCash: 900,
    cushionBalance: 0,
    totalDebt: 0,
    committed: 0,
    availableToSpend: 900,
    breakdown: { direct: 300, installmentPrincipal: 0, interest: 0, fees: 0, taxes: 0, total: 300, estimatedInterest: 0 },
    obligations: [],
    flow: { income: 1_200, expenses: 300, cardPayments: 0, toCushion: 0, fromCushion: 0, cardAdvances: 0, taxes: 0, taxRefunds: 0, inflow: 1_200, outflow: 300, net: 900 },
    history: historyEndingIn(month, [[1_200, 300, 1_200, 300]]),
    categories: [{ categoryId: 7, name: 'Software', type: 'expense', spent: 300 }],
  };
}

/** Cifras de ejemplo en pesos y dólares. */
export function sampleMonthSummary(month: SummaryMonth, horizon: HorizonRequest | null = null): MonthSummary {
  return {
    year: month.year,
    month: month.month,
    today: todayInDashboardZone(),
    horizon: sampleHorizon(horizon),
    currencies: [sampleCop(month), sampleUsd(month)],
    uncategorized: 0,
  };
}

/** Detalle de ejemplo del gasto mensual en pesos. */
export function sampleMonthlyExpenses(month: SummaryMonth, currency: string): MonthlyExpenseDetail {
  const day = (value: number) => `${month.year}-${String(month.month).padStart(2, '0')}-${String(value).padStart(2, '0')}`;

  return {
    currency,
    breakdown: sampleCop(month).breakdown,
    items: [
      {
        component: 'direct',
        transactionId: 1,
        installmentNumber: null,
        installmentCount: 1,
        date: `${day(3)}T15:00:00Z`,
        recognitionDate: day(3),
        description: 'Arriendo',
        categoryId: 1,
        categoryName: 'Vivienda',
        accountName: 'Banco',
        amount: 1_150_000,
        isEstimated: false,
      },
      {
        component: 'direct',
        transactionId: 2,
        installmentNumber: null,
        installmentCount: 1,
        date: `${day(5)}T15:00:00Z`,
        recognitionDate: day(5),
        description: null,
        categoryId: null,
        categoryName: 'Sin categorizar',
        accountName: 'Efectivo',
        amount: 350_000,
        isEstimated: false,
      },
      {
        component: 'installmentPrincipal',
        transactionId: 3,
        installmentNumber: 1,
        installmentCount: 12,
        date: `${day(1)}T15:00:00Z`,
        recognitionDate: day(25),
        description: 'Televisor',
        categoryId: 2,
        categoryName: 'Hogar',
        accountName: 'Visa',
        amount: 200_000,
        isEstimated: false,
      },
    ],
  };
}

/** Repositorio en memoria para los specs: guarda lo pedido y puede fallar a demanda. */
export class FakeMonthSummaryRepository extends MonthSummaryRepository {
  /** Respuesta por mes (`yyyy-MM`); sin entrada, devuelve `sampleMonthSummary`. */
  readonly summaries: Record<string, MonthSummary> = {};
  readonly requested: SummaryMonth[] = [];
  readonly horizons: (HorizonRequest | null)[] = [];
  readonly detailRequests: { month: SummaryMonth; currency: string }[] = [];
  readonly savedPreferences: FinancialPreferences[] = [];
  failWith: Error | null = null;
  detailFailWith: Error | null = null;

  summary(month: SummaryMonth, horizon: HorizonRequest | null = null): Observable<MonthSummary> {
    this.requested.push(month);
    this.horizons.push(horizon);

    if (this.failWith) {
      const error = this.failWith;
      this.failWith = null;

      return throwError(() => error);
    }

    const key = `${month.year}-${String(month.month).padStart(2, '0')}`;
    const stored = this.summaries[key];

    return of(stored ? { ...stored, horizon: stored.horizon ?? sampleHorizon(horizon) } : sampleMonthSummary(month, horizon));
  }

  monthlyExpenses(month: SummaryMonth, currency: string): Observable<MonthlyExpenseDetail> {
    this.detailRequests.push({ month, currency });

    if (this.detailFailWith) {
      const error = this.detailFailWith;
      this.detailFailWith = null;

      return throwError(() => error);
    }

    return of(sampleMonthlyExpenses(month, currency));
  }

  saveFinancialPreferences(preferences: FinancialPreferences): Observable<FinancialPreferences> {
    this.savedPreferences.push(preferences);

    return of(preferences);
  }
}
