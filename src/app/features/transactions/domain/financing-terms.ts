/**
 * Condiciones financieras de una compra con tarjeta o un avance a cuotas (fase 07). Un dominio no importa de otro:
 * estos códigos repiten los del contrato del backend que también usa `accounts`.
 */

/** `known`, `unknown`, `zero` (0 % confirmado) o `estimated` (tasa de referencia de la tarjeta). `unspecified`: compra antigua. */
export const FINANCING_RATE_KINDS = ['known', 'unknown', 'zero', 'estimated', 'unspecified'] as const;
export type FinancingRateKind = (typeof FINANCING_RATE_KINDS)[number];

export const FINANCING_RATE_SOURCES = ['manual', 'cardReference', 'promotion', 'bank'] as const;
export type FinancingRateSource = (typeof FINANCING_RATE_SOURCES)[number];

export const FINANCING_RATE_TYPES = ['fixed', 'variable'] as const;
export type FinancingRateType = (typeof FINANCING_RATE_TYPES)[number];

/** Cuota fija o abono constante a capital. */
export const AMORTIZATION_METHODS = ['fixedPayment', 'constantPrincipal'] as const;
export type AmortizationMethod = (typeof AMORTIZATION_METHODS)[number];

export const PROMOTION_KINDS = ['interestFree', 'interestFreeInstallments', 'preferentialRate'] as const;
export type PromotionKind = (typeof PROMOTION_KINDS)[number];

export type FinancingScheduleStatus = 'confirmed' | 'pendingBankConfirmation';

/** Lee un código de una lista conocida; null si no es ninguno. */
export function financingCode<T extends string>(values: readonly T[], value: unknown): T | null {
  return typeof value === 'string' && (values as readonly string[]).includes(value) ? (value as T) : null;
}

/** Promoción de una compra: sin intereses, primeras N cuotas sin interés o tasa preferencial las primeras N. */
export type FinancingPromotion =
  | { kind: 'interestFree' }
  | { kind: 'interestFreeInstallments'; installments: number }
  | { kind: 'preferentialRate'; installments: number; annualInterestRate: number };

/**
 * Lo que se le dice al backend de la financiación al registrar, editar o simular. `rateKind` siempre va: así una
 * compra sin tasa nunca se toma en silencio como 0 %. `amortizationMethod` null usa el de la tarjeta.
 */
export interface FinancingTermsInput {
  rateKind: Exclude<FinancingRateKind, 'unspecified'>;
  rateSource: FinancingRateSource | null;
  rateType: FinancingRateType | null;
  amortizationMethod: AmortizationMethod | null;
  promotion: FinancingPromotion | null;
}

/** Condiciones financieras de una compra registrada, tal como las informa el backend. */
export interface TransactionFinancing {
  rateKind: FinancingRateKind | null;
  rateSource: FinancingRateSource | null;
  rateType: FinancingRateType | null;
  amortizationMethod: AmortizationMethod | null;
  promotion: PromotionKind | null;
  promotionInstallments: number | null;
  promotionAnnualRate: number | null;
  /** Alguna cuota pendiente tiene tasa desconocida: su interés no está proyectado. */
  projectionIncomplete: boolean;
  scheduleStatus: FinancingScheduleStatus;
}

/** Tasa de referencia de una tarjeta en una fecha, para sugerirla en una compra a cuotas. */
export interface CardReferenceRate {
  /** % E.A.; null si la tarjeta no tiene tasa vigente en esa fecha. */
  annualRate: number | null;
  /** Método predeterminado de la tarjeta. */
  defaultAmortizationMethod: AmortizationMethod;
}
