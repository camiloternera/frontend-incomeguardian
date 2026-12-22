/**
 * Vista previa informativa del impacto de un movimiento en los depósitos de bajo monto (fase 08). Vive en este dominio
 * porque un dominio no importa de otro: consulta `POST /transactions/low-amount-impact`. Todo lo calcula el backend
 * (acumulados, porcentajes, niveles y advertencias) y nunca bloquea el guardado.
 */

/** Un depósito de bajo monto siempre está en pesos colombianos. */
export const LOW_AMOUNT_IMPACT_CURRENCY = 'COP';

/** Nivel de uso de un límite: < 70 %, ≥ 70 %, ≥ 90 %, = 100 % y > 100 %. */
export const LOW_AMOUNT_IMPACT_LEVELS = ['normal', 'approaching', 'near', 'reached', 'exceeded'] as const;
export type LowAmountImpactLevel = (typeof LOW_AMOUNT_IMPACT_LEVELS)[number];

/**
 * Códigos de advertencia con texto propio en la app (`transactions.lowAmountImpact.warnings.<CODIGO>`); uno desconocido
 * se muestra con el texto que envió el backend.
 */
export const LOW_AMOUNT_IMPACT_WARNING_CODES = [
  'LOW_AMOUNT_DEBITS_WOULD_EXCEED',
  'LOW_AMOUNT_BALANCE_WOULD_EXCEED',
  'LOW_AMOUNT_DEBITS_APPROACHING',
  'LOW_AMOUNT_DEBITS_NEAR',
  'LOW_AMOUNT_DEBITS_REACHED',
  'LOW_AMOUNT_DEBITS_EXCEEDED',
  'LOW_AMOUNT_BALANCE_APPROACHING',
  'LOW_AMOUNT_BALANCE_NEAR',
  'LOW_AMOUNT_BALANCE_REACHED',
  'LOW_AMOUNT_BALANCE_EXCEEDED',
  'LOW_AMOUNT_PARAMETERS_MISSING',
  'LOW_AMOUNT_PRIOR_DEBITS_UNKNOWN',
  'LOW_AMOUNT_EXEMPT_RESOURCES_ESTIMATED',
  'LOW_AMOUNT_EXCHANGE_RATE_UNAVAILABLE',
] as const;

/** El movimiento que se está escribiendo, en el mismo formato en que se registraría. */
export interface LowAmountImpactRequest {
  type: 'income' | 'expense' | 'transfer';
  fromAccountId: number | null;
  toAccountId: number | null;
  /** En la moneda de la cuenta origen (o destino en un ingreso). */
  amount: number;
  /** ISO 8601 en UTC; null = ahora. */
  date: string | null;
  /** Al editar: el movimiento original, para no contarlo dos veces. */
  excludeTransactionId: number | null;
}

/** Uso proyectado de un límite, tal como lo calcula el backend. */
export interface LowAmountImpactUsage {
  limit: number;
  used: number;
  /** Negativo si se excede: se muestra tal cual. */
  remaining: number;
  excess: number;
  usedPercent: number;
  level: LowAmountImpactLevel;
}

/** Advertencia informativa del impacto. */
export interface LowAmountImpactWarning {
  code: string;
  level: string;
  /** Texto localizado que envió el backend. */
  message: string;
}

/** Impacto estimado en una cuenta de bajo monto. */
export interface LowAmountImpactItem {
  accountId: number;
  accountName: string;
  effect: 'debit' | 'credit';
  year: number;
  month: number;
  parametersAvailable: boolean;
  debitsBefore: number;
  debitsAdded: number;
  debitsAfter: number;
  debitsUsage: LowAmountImpactUsage | null;
  balanceBefore: number;
  balanceChange: number;
  balanceAfter: number;
  balanceUsage: LowAmountImpactUsage | null;
  isEstimated: boolean;
  warnings: LowAmountImpactWarning[];
}
