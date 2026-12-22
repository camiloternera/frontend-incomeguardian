import { Observable } from 'rxjs';
import {
  AmortizationMethod,
  CardFinancing,
  CardInterestRateDraft,
  CardRatesHistory,
  PreexistingDebtDraft,
  PreexistingDebtResult,
  PrepaymentDraft,
  PrepaymentResult,
  ScheduleHistory,
} from './card-financing';

/**
 * Puerto: la financiación de una tarjeta (fase 07). `accountId` es siempre la tarjeta. Se implementa en
 * infrastructure y todo fallo llega como `AccountError`.
 */
export abstract class CardFinancingRepository {
  /** Tasa, método, conciliación del saldo inicial, totales y compras financiadas. */
  abstract financing(accountId: number): Observable<CardFinancing>;

  /** Cambia el método de amortización predeterminado de la tarjeta. */
  abstract setDefaultMethod(accountId: number, method: AmortizationMethod): Observable<CardRatesHistory>;

  abstract rates(accountId: number): Observable<CardRatesHistory>;

  /** Registra una tasa; una posterior cierra la abierta el día anterior. Un traslape falla con `CARD_INTEREST_RATE_OVERLAP`. */
  abstract addRate(accountId: number, draft: CardInterestRateDraft): Observable<CardRatesHistory>;

  abstract deleteRate(accountId: number, rateId: number): Observable<CardRatesHistory>;

  /** Simula la deuda preexistente: cronograma y conciliación, sin guardar. */
  abstract previewPreexistingDebt(accountId: number, draft: PreexistingDebtDraft): Observable<PreexistingDebtResult>;

  abstract createPreexistingDebt(
    accountId: number,
    draft: PreexistingDebtDraft,
    idempotencyKey: string,
  ): Observable<PreexistingDebtResult>;

  abstract deletePreexistingDebt(accountId: number, transactionId: number): Observable<void>;

  /** Simula un abono: comparación antes/después, sin guardar. */
  abstract previewPrepayment(accountId: number, transactionId: number, draft: PrepaymentDraft): Observable<PrepaymentResult>;

  abstract applyPrepayment(
    accountId: number,
    transactionId: number,
    draft: PrepaymentDraft,
    idempotencyKey: string,
  ): Observable<PrepaymentResult>;

  /** Confirma el cronograma que informó el banco tras un abono con cronograma pendiente. */
  abstract confirmSchedule(accountId: number, transactionId: number, installments: number): Observable<ScheduleHistory>;

  abstract scheduleHistory(accountId: number, transactionId: number): Observable<ScheduleHistory>;
}

/** Una categoría de gasto activa, para clasificar las cuotas de una deuda preexistente. */
export interface FinancingCategoryOption {
  id: number;
  name: string;
}

/** Puerto: las categorías de gasto activas del usuario (el dominio de cuentas no importa el de categorías). */
export abstract class FinancingCategoryRepository {
  abstract expenseCategories(): Observable<FinancingCategoryOption[]>;
}
