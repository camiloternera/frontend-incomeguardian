import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { BudgetMonth } from '../domain/budget';
import {
  BUDGET_PLAN_PROJECTION_MONTHS,
  BudgetAccountOption,
  BudgetPlan,
  BudgetPlanAlert,
  BudgetPlanInput,
  BudgetPlanMonth,
  BudgetPlanProjection,
  alertSeverity,
  isProjectedMetric,
} from '../domain/budget-plan';
import { BudgetAccountOptionsRepository, BudgetPlanAlertAck, BudgetPlanRepository } from '../domain/budget-plan.repository';

@Injectable()
export class GetBudgetPlanMonthUseCase {
  private readonly repository = inject(BudgetPlanRepository);

  /** Presupuestos que rigen en el mes, con su consumo, en el orden del backend (moneda, nombre). */
  execute(month: BudgetMonth): Observable<BudgetPlanMonth> {
    return this.repository.month(month);
  }
}

@Injectable()
export class ListBudgetPlanDefinitionsUseCase {
  private readonly repository = inject(BudgetPlanRepository);

  execute(): Observable<BudgetPlan[]> {
    return this.repository.definitions();
  }
}

@Injectable()
export class GetBudgetPlanUseCase {
  private readonly repository = inject(BudgetPlanRepository);

  execute(id: number): Observable<BudgetPlan> {
    return this.repository.get(id);
  }
}

@Injectable()
export class SaveBudgetPlanUseCase {
  private readonly repository = inject(BudgetPlanRepository);

  /** Crea el presupuesto, o reemplaza su definición si ya tiene id. */
  execute(input: BudgetPlanInput, id: number | null = null): Observable<BudgetPlan> {
    const trimmed = { ...input, name: input.name.trim() };

    return id === null ? this.repository.create(trimmed) : this.repository.update(id, trimmed);
  }
}

@Injectable()
export class RemoveBudgetPlanUseCase {
  private readonly repository = inject(BudgetPlanRepository);

  /** Elimina el presupuesto; no toca movimientos, cuotas ni saldos. */
  execute(id: number): Observable<void> {
    return this.repository.remove(id);
  }
}

@Injectable()
export class GetBudgetPlanProjectionUseCase {
  private readonly repository = inject(BudgetPlanRepository);

  /** Proyección desde `from`; deja solo las métricas que se proyectan (gasto mensual y obligaciones). */
  execute(from: BudgetMonth, months: number = BUDGET_PLAN_PROJECTION_MONTHS): Observable<BudgetPlanProjection> {
    return this.repository.projection(from, months).pipe(
      map((projection) => ({
        months: projection.months.map((month) => ({
          ...month,
          plans: month.plans.filter((status) => isProjectedMetric(status.plan.metric)),
        })),
      })),
    );
  }
}

@Injectable()
export class ListBudgetPlanAlertsUseCase {
  private readonly repository = inject(BudgetPlanRepository);

  /** Alertas pendientes del mes, las más graves primero. */
  execute(month: BudgetMonth): Observable<BudgetPlanAlert[]> {
    return this.repository
      .alerts(month)
      .pipe(map((alerts) => [...alerts].sort((a, b) => alertSeverity(b.level) - alertSeverity(a.level))));
  }
}

@Injectable()
export class AcknowledgeBudgetPlanAlertUseCase {
  private readonly repository = inject(BudgetPlanRepository);

  /** Descarta la alerta: el mismo umbral del mes no se vuelve a mostrar. */
  execute(alert: Pick<BudgetPlanAlert, 'planId' | 'year' | 'month' | 'threshold'>): Observable<void> {
    const ack: BudgetPlanAlertAck = { year: alert.year, month: alert.month, threshold: alert.threshold };

    return this.repository.acknowledge(alert.planId, ack);
  }
}

@Injectable()
export class ListBudgetAccountOptionsUseCase {
  private readonly repository = inject(BudgetAccountOptionsRepository);

  /** Cuentas activas, ordenadas por nombre sin distinguir mayúsculas ni tildes. */
  execute(): Observable<BudgetAccountOption[]> {
    return this.repository
      .list()
      .pipe(
        map((items) =>
          items
            .filter((item) => item.isActive)
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
        ),
      );
  }
}
