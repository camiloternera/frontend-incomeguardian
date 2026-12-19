import { Observable } from 'rxjs';
import { HorizonRequest, HorizonType, MonthSummary, MonthlyExpenseDetail, SummaryMonth } from './month-summary';

/** Preferencias financieras que alimentan el horizonte. */
export interface FinancialPreferences {
  /** Día del mes (1–31) en que suele llegar el ingreso; `null` si no se configuró. */
  expectedIncomeDay: number | null;
  /** Horizonte predeterminado; `CustomDate` nunca se guarda. */
  financialHorizon: Exclude<HorizonType, 'CustomDate'>;
}

/** Puerto: de dónde salen las cifras del Resumen. Se implementa en infrastructure. */
export abstract class MonthSummaryRepository {
  /** Cifras del mes; sin `horizon` el backend usa la preferencia guardada. */
  abstract summary(month: SummaryMonth, horizon?: HorizonRequest | null): Observable<MonthSummary>;

  /** Movimientos y cuotas que componen el gasto mensual de una moneda. */
  abstract monthlyExpenses(month: SummaryMonth, currency: string): Observable<MonthlyExpenseDetail>;

  /** Guarda el día de ingreso y el horizonte predeterminado. */
  abstract saveFinancialPreferences(preferences: FinancialPreferences): Observable<FinancialPreferences>;
}
