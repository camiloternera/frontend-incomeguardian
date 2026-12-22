import { Observable } from 'rxjs';
import {
  BulkCategorizeResult,
  CategorySuggestion,
  ExchangeRate,
  LastAccounts,
  StoredDraft,
  StoredDraftInput,
  InstallmentPreview,
  InstallmentPreviewRequest,
  Transaction,
  TransactionAccountOption,
  TransactionCategoryOption,
  TransactionDraft,
  TransactionPage,
  TransactionQuery,
  TransactionRange,
  TransactionSummary,
  TransactionType,
  GmfChargeAction,
} from './transaction';
import { GmfPreview, GmfPreviewRequest } from './gmf-preview';
import { BudgetPlanImpactItem, BudgetPlanImpactRequest } from './budget-plan-impact';
import { LowAmountImpactItem, LowAmountImpactRequest } from './low-amount-impact';
import { CardReferenceRate } from './financing-terms';

/**
 * Puerto: cómo llega el dominio de movimientos al backend. Se implementa en infrastructure.
 * Todo fallo llega como `TransactionError`.
 */
export abstract class TransactionRepository {
  /** Movimientos activos del usuario, del más reciente al más antiguo. */
  abstract list(query: TransactionQuery): Observable<TransactionPage>;

  /** Lo que entró y salió en el rango, por moneda, y cuántos movimientos hubo. */
  abstract summary(range: TransactionRange): Observable<TransactionSummary>;

  /**
   * Registra un movimiento; en transferencias entre monedas el backend calcula el monto destino.
   * `idempotencyKey` identifica ese movimiento: reenviarlo con la misma clave (por ejemplo, tras un
   * corte de conexión) devuelve el original en lugar de crear otro.
   */
  abstract create(draft: TransactionDraft, idempotencyKey?: string): Observable<Transaction>;

  /** Un movimiento con su plan de cuotas. */
  abstract get(id: number): Observable<Transaction>;

  /** Reemplaza un movimiento con los datos del borrador; valida también el mes de la nueva fecha. */
  abstract update(id: number, draft: TransactionDraft): Observable<Transaction>;

  /**
   * Elimina un movimiento. No se puede deshacer: sale del historial, los saldos, los topes y el Resumen. `gmfCharge`
   * (fase 09) dice qué pasa con su GMF confirmado: `remove` lo elimina, `detach` lo deja como cobro sin movimiento.
   */
  abstract remove(id: number, gmfCharge?: GmfChargeAction | null): Observable<void>;

  /**
   * Cambia solo la categoría de un movimiento (`null` lo deja sin categoría). No toca su monto, sus
   * cuentas ni sus cuotas: los saldos y el gasto del mes no cambian.
   */
  abstract categorize(id: number, categoryId: number | null): Observable<Transaction>;

  /**
   * Asigna la misma categoría (o ninguna, con `null`) a varios movimientos en una sola operación
   * atómica: si alguno no la admite, no cambia ninguno. No toca montos, cuentas ni cuotas.
   */
  abstract categorizeMany(ids: readonly number[], categoryId: number | null): Observable<BulkCategorizeResult>;

  /** Categoría que más usó el usuario con esa descripción y tipo; null si no hay. */
  abstract suggestCategory(type: 'income' | 'expense', description: string): Observable<CategorySuggestion | null>;

  /** Última cuenta usada en cada tipo de movimiento, si sigue disponible. */
  abstract lastAccounts(): Observable<LastAccounts>;

  /** Calcula el plan de cuotas de una compra con tarjeta sin guardarla. */
  abstract previewInstallments(request: InstallmentPreviewRequest): Observable<InstallmentPreview>;
}

/**
 * Puerto: las cuentas del usuario que se pueden elegir en un movimiento. Vive en este dominio
 * porque un dominio no importa de otro; su adaptador consulta el mismo backend que `accounts`.
 */
export abstract class TransactionAccountOptionsRepository {
  abstract list(): Observable<TransactionAccountOption[]>;
}

/**
 * Puerto: los borradores del usuario. No afectan saldos ni reportes; confirmar uno lo registra
 * con las reglas normales, y reintentarlo devuelve el mismo movimiento.
 */
export abstract class StoredDraftRepository {
  abstract list(): Observable<StoredDraft[]>;
  abstract create(input: StoredDraftInput): Observable<StoredDraft>;
  abstract update(id: number, input: StoredDraftInput): Observable<StoredDraft>;
  abstract remove(id: number): Observable<void>;
  /** Registra el borrador con los datos finales del formulario. */
  abstract confirm(id: number, draft: TransactionDraft): Observable<Transaction>;
}

/** Puerto: las categorías del usuario, filtradas por tipo de movimiento si se indica. */
export abstract class TransactionCategoryOptionsRepository {
  abstract list(type?: TransactionType): Observable<TransactionCategoryOption[]>;

  /**
   * Crea una categoría del tipo del movimiento sin salir del formulario. Usa el mismo endpoint y las
   * mismas reglas que el dominio de categorías (un dominio no importa de otro).
   */
  abstract create(type: TransactionType, name: string): Observable<TransactionCategoryOption>;
}

/** Puerto: la TRM vigente para una fecha `YYYY-MM-DD` (hoy en Colombia si se omite). */
export abstract class ExchangeRateRepository {
  abstract trm(date?: string): Observable<ExchangeRate>;
}

/**
 * Puerto: impacto (solo consulta) de un movimiento en los presupuestos del usuario. Solo trae los presupuestos
 * afectados; ingresos y transferencias que no son avances no afectan ninguno.
 */
export abstract class TransactionBudgetImpactRepository {
  abstract impact(request: BudgetPlanImpactRequest): Observable<BudgetPlanImpactItem[]>;
}

/**
 * Puerto: impacto (solo consulta) de un movimiento en los depósitos de bajo monto del usuario (fase 08). Vacío si el
 * movimiento no toca ninguna cuenta de bajo monto. Nunca bloquea el guardado.
 */
export abstract class TransactionLowAmountImpactRepository {
  abstract impact(request: LowAmountImpactRequest): Observable<LowAmountImpactItem[]>;
}

/**
 * Puerto: estimación (solo consulta) del GMF de un movimiento por registrar o editar (fase 09). Todo lo calcula el
 * backend; nunca bloquea el guardado.
 */
export abstract class TransactionGmfPreviewRepository {
  abstract preview(request: GmfPreviewRequest): Observable<GmfPreview>;
}

/**
 * Puerto: la tasa de referencia de una tarjeta en una fecha (fase 07), para sugerirla en una compra a cuotas. Vive
 * aquí porque un dominio no importa de otro; su adaptador consulta el mismo backend que `accounts`.
 */
export abstract class CardReferenceRateRepository {
  /** Tasa vigente en el día `YYYY-MM-DD` y método predeterminado de la tarjeta. */
  abstract reference(cardId: number, day: string): Observable<CardReferenceRate>;
}
