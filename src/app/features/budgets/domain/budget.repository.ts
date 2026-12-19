import { Observable } from 'rxjs';
import {
  BudgetCategoryOption,
  BudgetCategoryType,
  BudgetKey,
  BudgetMonth,
  BudgetMovement,
  BudgetProjection,
  BudgetSummary,
} from './budget';

/** Tope a guardar: la categoría y el id de catálogo de su moneda. */
export type BudgetTarget = Pick<BudgetKey, 'categoryId' | 'currencyId'>;

/**
 * Puerto: cómo llega el dominio de presupuestos al backend. Se implementa en infrastructure.
 * Todo fallo llega como `BudgetError`.
 */
export abstract class BudgetRepository {
  /** Límite, consumo y restante de cada categoría en el mes (pasado, actual o futuro), con los totales por moneda. */
  abstract summary(month: BudgetMonth): Observable<BudgetSummary>;

  /**
   * Proyección de `months` meses (1 a 12) desde `from` (o desde el mes en curso si es null): el consumo proyectado
   * de cada categoría con las cuotas programadas, frente a su límite. No crea ni cambia presupuestos.
   */
  abstract projection(from: BudgetMonth | null, months: number): Observable<BudgetProjection>;

  /** Fija el tope que se repite cada mes desde `from` en adelante. */
  abstract saveRecurring(target: BudgetTarget, amount: number, from: BudgetMonth): Observable<void>;

  /** «Quitar tope»: deja la categoría sin tope desde `from`, incluidos los topes propios de esos meses. */
  abstract removeRecurring(key: BudgetKey, from: BudgetMonth): Observable<void>;

  /** «Solo este mes»: un tope propio del mes; 0 pausa la categoría ese mes. */
  abstract saveMonth(month: BudgetMonth, target: BudgetTarget, amount: number): Observable<void>;

  /** «Volver al tope recurrente»: borra el tope propio del mes. */
  abstract removeMonth(month: BudgetMonth, key: BudgetKey): Observable<void>;
}

/**
 * Puerto: las categorías del usuario, para nombrar el tipo, detectar las desactivadas y elegir una
 * al crear un tope. Vive en este dominio porque un dominio no importa de otro.
 */
export abstract class BudgetCategoryOptionsRepository {
  abstract list(): Observable<BudgetCategoryOption[]>;
}

/**
 * Puerto: los gastos de cuentas normales (no tarjetas) de una categoría en un mes y una moneda, para
 * «Lo que cuenta este mes». Las cuotas con tarjeta ya llegan en el resumen. Vive en este dominio
 * porque un dominio no importa de otro; su adaptador consulta movimientos y cuentas.
 */
export abstract class BudgetMovementsRepository {
  abstract list(month: BudgetMonth, key: BudgetKey, type: BudgetCategoryType): Observable<BudgetMovement[]>;
}
