import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { HorizonRequest, MonthSummary, MonthlyExpenseDetail, SummaryMonth } from '../domain/month-summary';
import { FinancialPreferences, MonthSummaryRepository } from '../domain/month-summary.repository';

/** Pide las cifras de un mes para el Resumen. Se provee en `dashboard.providers.ts`. */
@Injectable()
export class GetMonthSummaryUseCase {
  private readonly repository = inject(MonthSummaryRepository);

  /** Sin `horizon` el backend usa el horizonte guardado del usuario. */
  execute(month: SummaryMonth, horizon: HorizonRequest | null = null): Observable<MonthSummary> {
    return this.repository.summary(month, horizon);
  }
}

/** Pide los movimientos y cuotas que componen el gasto mensual de una moneda. */
@Injectable()
export class GetMonthlyExpensesUseCase {
  private readonly repository = inject(MonthSummaryRepository);

  execute(month: SummaryMonth, currency: string): Observable<MonthlyExpenseDetail> {
    return this.repository.monthlyExpenses(month, currency);
  }
}

/** Guarda el día de ingreso esperado y el horizonte predeterminado. */
@Injectable()
export class SaveFinancialPreferencesUseCase {
  private readonly repository = inject(MonthSummaryRepository);

  execute(preferences: FinancialPreferences): Observable<FinancialPreferences> {
    return this.repository.saveFinancialPreferences(preferences);
  }
}
