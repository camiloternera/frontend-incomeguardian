import { Observable } from 'rxjs';
import {
  AccountProducts,
  CalendarMonth,
  DebitBaselineDraft,
  ExemptionKind,
  FinancialInstitution,
  FinancialInstitutionDraft,
  FinancialParameter,
  FinancialProductOption,
  LowAmountStatus,
  ProductChangeDraft,
} from './financial-product';

/**
 * Puerto: productos financieros y depósitos de bajo monto (fase 08). Se implementa en infrastructure y todo fallo
 * llega como `AccountError`. Nada de este puerto bloquea un movimiento: las alertas son informativas.
 */
export abstract class FinancialProductRepository {
  /** Entidades visibles: catálogo global y las propias. */
  abstract institutions(): Observable<FinancialInstitution[]>;

  /** Registra una entidad propia; un nombre repetido falla con `FINANCIAL_INSTITUTION_ALREADY_EXISTS`. */
  abstract createInstitution(draft: FinancialInstitutionDraft): Observable<FinancialInstitution>;

  /** Catálogo de productos. */
  abstract products(): Observable<FinancialProductOption[]>;

  /** Parámetros normativos vigentes el día `YYYY-MM-DD`; los que no tienen vigencia ese día no aparecen. */
  abstract parameters(day: string): Observable<FinancialParameter[]>;

  /** Historial de producto de la cuenta. */
  abstract accountProducts(accountId: number): Observable<AccountProducts>;

  /** Cambia el producto desde una fecha efectiva. */
  abstract changeProduct(accountId: number, draft: ProductChangeDraft): Observable<AccountProducts>;

  /** Límites de bajo monto de la cuenta en un mes; sin mes, el mes en curso. */
  abstract lowAmount(accountId: number, month?: CalendarMonth): Observable<LowAmountStatus>;

  /** Registra o reemplaza el acumulado previo del mes de la fecha de referencia. */
  abstract setBaseline(accountId: number, draft: DebitBaselineDraft): Observable<LowAmountStatus>;

  abstract deleteBaseline(accountId: number, month: CalendarMonth): Observable<LowAmountStatus>;

  /** Marca (o quita con null) la excepción regulatoria de un movimiento. */
  abstract setExemption(accountId: number, transactionId: number, kind: ExemptionKind | null): Observable<LowAmountStatus>;
}
