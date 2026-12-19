import { Observable } from 'rxjs';
import { BudgetMonth } from './budget';
import {
  BudgetAccountOption,
  BudgetPlan,
  BudgetPlanAlert,
  BudgetPlanInput,
  BudgetPlanMonth,
  BudgetPlanProjection,
} from './budget-plan';

/** Umbral reconocido de una alerta en un mes. */
export interface BudgetPlanAlertAck {
  year: number;
  month: number;
  threshold: number;
}

/**
 * Puerto: presupuestos multidimensionales (`/api/v1/budget-plans`). Se implementa en infrastructure.
 * Todo fallo llega como `BudgetError`.
 */
export abstract class BudgetPlanRepository {
  /** Presupuestos que rigen en el mes, con su consumo. */
  abstract month(month: BudgetMonth): Observable<BudgetPlanMonth>;

  /** Todas las definiciones, incluidas las que no rigen el mes visible. */
  abstract definitions(): Observable<BudgetPlan[]>;

  abstract get(id: number): Observable<BudgetPlan>;

  abstract create(input: BudgetPlanInput): Observable<BudgetPlan>;

  abstract update(id: number, input: BudgetPlanInput): Observable<BudgetPlan>;

  /** Elimina el presupuesto; no toca movimientos ni saldos. */
  abstract remove(id: number): Observable<void>;

  /** Proyección de `months` meses desde `from` (gasto mensual y obligaciones). */
  abstract projection(from: BudgetMonth, months: number): Observable<BudgetPlanProjection>;

  /** Alertas pendientes del mes: una por presupuesto, la del umbral más alto no reconocido. */
  abstract alerts(month: BudgetMonth): Observable<BudgetPlanAlert[]>;

  /** Reconoce el umbral (y los menores) del mes para no volver a avisarlo. */
  abstract acknowledge(planId: number, ack: BudgetPlanAlertAck): Observable<void>;
}

/**
 * Puerto: las cuentas del usuario, para elegirlas en un presupuesto por cuenta o de tarjetas. Vive en este
 * dominio porque un dominio no importa de otro.
 */
export abstract class BudgetAccountOptionsRepository {
  abstract list(): Observable<BudgetAccountOption[]>;
}
