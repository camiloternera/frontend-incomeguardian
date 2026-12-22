/**
 * Productos financieros y depósitos de bajo monto (fase 08). El producto de una cuenta lo elige la persona y nunca se
 * deduce del nombre de la entidad. Todos los límites, porcentajes, niveles y alertas los calcula el backend: este
 * dominio solo describe lo que llega, sin hacer cuentas.
 */

/** Productos del catálogo. `creditCard` solo (y siempre) en tarjetas de crédito; el resto, en cuentas normales. */
export const FINANCIAL_PRODUCTS = [
  'cash',
  'savingsAccount',
  'checkingAccount',
  'ordinaryDeposit',
  'lowAmountDeposit',
  'creditCard',
  'other',
] as const;
export type FinancialProduct = (typeof FINANCIAL_PRODUCTS)[number];

/** El producto que tiene límites regulatorios de depósito de bajo monto; exige pesos colombianos. */
export const LOW_AMOUNT_PRODUCT: FinancialProduct = 'lowAmountDeposit';
/** Moneda que exige un depósito de bajo monto. */
export const LOW_AMOUNT_CURRENCY = 'COP';
/** El único producto de una tarjeta de crédito. */
export const CREDIT_CARD_PRODUCT: FinancialProduct = 'creditCard';

/** Tipos de entidad (informativo: nunca decide el producto). */
export const INSTITUTION_KINDS = ['bank', 'financingCompany', 'electronicPayments', 'cooperative', 'other'] as const;
export type InstitutionKind = (typeof INSTITUTION_KINDS)[number];

/** Longitud máxima del nombre de una entidad propia, la misma que valida el backend. */
export const INSTITUTION_NAME_MAX_LENGTH = 80;

/** Recursos exentos que no cuentan para los límites de un depósito de bajo monto. */
export const EXEMPTION_KINDS = ['governmentSubsidy', 'lowAmountCredit', 'depositInsurance'] as const;
export type ExemptionKind = (typeof EXEMPTION_KINDS)[number];

/** Nivel de uso de un límite: < 70 %, ≥ 70 %, ≥ 90 %, = 100 % y > 100 %. */
export const LIMIT_LEVELS = ['normal', 'approaching', 'near', 'reached', 'exceeded'] as const;
export type LimitLevel = (typeof LIMIT_LEVELS)[number];

/** Nivel de una alerta: las de información no tienen porcentaje. */
export const ALERT_LEVELS = ['info', 'approaching', 'near', 'reached', 'exceeded'] as const;
export type AlertLevel = (typeof ALERT_LEVELS)[number];

/** A qué límite se refiere una alerta. */
export const ALERT_LIMITS = ['balance', 'debits', 'information'] as const;
export type AlertLimit = (typeof ALERT_LIMITS)[number];

/** Qué tan completa es la información del mes. */
export const INFORMATION_STATUSES = ['complete', 'incomplete', 'notApplicable'] as const;
export type InformationStatus = (typeof INFORMATION_STATUSES)[number];

/** Por qué un importe es estimado. */
export const ESTIMATE_REASONS = ['baseline', 'exemptResources', 'incompleteInformation'] as const;
export type EstimateReason = (typeof ESTIMATE_REASONS)[number];

/** Sentido de un movimiento respecto de la cuenta. */
export const MOVEMENT_DIRECTIONS = ['debit', 'credit'] as const;
export type MovementDirection = (typeof MOVEMENT_DIRECTIONS)[number];

/** Clase de un movimiento en el control de débitos. */
export const MOVEMENT_KINDS = ['expense', 'transfer', 'cardPayment', 'charge', 'income', 'tax', 'taxRefund'] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

/** Por qué un débito no cuenta para el acumulado. */
export const EXCLUSION_REASONS = ['exempt', 'includedInBaseline', 'notLowAmount'] as const;
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

/** Códigos de los parámetros normativos que usa un depósito de bajo monto. */
export const PARAMETER_CODES = {
  uvt: 'UVT',
  balanceLimit: 'LOW_AMOUNT_BALANCE_LIMIT',
  monthlyDebitLimit: 'LOW_AMOUNT_MONTHLY_DEBIT_LIMIT',
} as const;

/**
 * Códigos de las alertas y advertencias informativas que envía el backend; la vista los traduce con
 * `accounts.errors.<CODIGO>` y, si llega uno desconocido, muestra el texto que envió el backend.
 */
export const LOW_AMOUNT_ALERT_CODES = [
  'LOW_AMOUNT_BALANCE_APPROACHING',
  'LOW_AMOUNT_BALANCE_NEAR',
  'LOW_AMOUNT_BALANCE_REACHED',
  'LOW_AMOUNT_BALANCE_EXCEEDED',
  'LOW_AMOUNT_BALANCE_EXCEEDED_DURING_MONTH',
  'LOW_AMOUNT_DEBITS_APPROACHING',
  'LOW_AMOUNT_DEBITS_NEAR',
  'LOW_AMOUNT_DEBITS_REACHED',
  'LOW_AMOUNT_DEBITS_EXCEEDED',
  'LOW_AMOUNT_DEBITS_WOULD_EXCEED',
  'LOW_AMOUNT_BALANCE_WOULD_EXCEED',
  'LOW_AMOUNT_PARAMETERS_MISSING',
  'LOW_AMOUNT_PRIOR_DEBITS_UNKNOWN',
  'LOW_AMOUNT_DUPLICATE_INSTITUTION',
  'LOW_AMOUNT_EXEMPT_RESOURCES_ESTIMATED',
  'LOW_AMOUNT_EXCHANGE_RATE_UNAVAILABLE',
] as const;

/** Indica si la app tiene texto propio para el código de una alerta o advertencia. */
export function isKnownAlertCode(code: string): boolean {
  return (LOW_AMOUNT_ALERT_CODES as readonly string[]).includes(code);
}

/** Lee un código de una lista conocida; null si no es ninguno de ellos. */
export function knownCode<T extends string>(values: readonly T[], value: unknown): T | null {
  return typeof value === 'string' && (values as readonly string[]).includes(value) ? (value as T) : null;
}

/** Una entidad financiera: del catálogo global o registrada por la persona. */
export interface FinancialInstitution {
  id: number;
  name: string;
  kind: InstitutionKind;
  /** Del catálogo global (no editable) o propia. */
  isGlobal: boolean;
  /** Solo las activas se ofrecen para cuentas nuevas. */
  isActive: boolean;
}

/** Datos para registrar una entidad propia. */
export interface FinancialInstitutionDraft {
  name: string;
  kind: InstitutionKind;
}

/** Un producto del catálogo. */
export interface FinancialProductOption {
  code: FinancialProduct;
  /** Aplica a tarjetas (solo `creditCard`) o a cuentas normales. */
  forCreditCards: boolean;
  hasLowAmountLimits: boolean;
}

/** Productos que se pueden elegir para un tipo de cuenta: en una tarjeta, solo `creditCard`. */
export function productsForKind(
  products: readonly FinancialProductOption[],
  isCreditCard: boolean,
): FinancialProductOption[] {
  return products.filter((product) => product.forCreditCards === isCreditCard);
}

/** Un parámetro normativo con su vigencia y su fuente. */
export interface FinancialParameter {
  id: number;
  countryCode: string;
  code: string;
  value: number;
  /** `COP` o `UVT`. */
  unit: string;
  /** `YYYY-MM-DD`. */
  effectiveFrom: string;
  effectiveTo: string | null;
  sourceReference: string;
  sourceUrl: string | null;
}

/** Un período del historial de producto de una cuenta. */
export interface AccountProductPeriod {
  id: number;
  /** null si el backend envía un producto que la app no conoce. */
  product: FinancialProduct | null;
  effectiveFrom: string;
  /** null si sigue vigente. */
  effectiveTo: string | null;
  isCurrent: boolean;
}

/** Historial de producto de una cuenta, del período más antiguo al más reciente. */
export interface AccountProducts {
  accountId: number;
  /** null: la cuenta está sin clasificar. */
  currentProduct: FinancialProduct | null;
  periods: AccountProductPeriod[];
}

/** Un cambio de producto desde una fecha (no crea movimientos ni cambia el saldo). */
export interface ProductChangeDraft {
  product: FinancialProduct;
  /** `YYYY-MM-DD`. */
  effectiveFrom: string;
}

/** Uso de un límite tal como lo calcula el backend. */
export interface LimitUsage {
  limit: number;
  used: number;
  /** Negativo si hay exceso: se muestra tal cual, sin recortar. */
  remaining: number;
  excess: number;
  usedPercent: number;
  level: LimitLevel;
}

/** Parámetro aplicado al cálculo de un mes. */
export interface AppliedParameter {
  code: string;
  value: number;
  unit: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  sourceReference: string;
  sourceUrl: string | null;
}

/** Días del mes en que la cuenta fue depósito de bajo monto. */
export interface LowAmountWindow {
  from: string;
  to: string;
}

/** Alerta informativa: nunca bloquea un registro. */
export interface LowAmountAlert {
  code: string;
  limit: AlertLimit | null;
  level: AlertLevel;
  /** Texto localizado que envía el backend. */
  message: string;
}

/** Control del saldo máximo. */
export interface LowAmountBalance {
  referenceDate: string;
  currentBalance: number;
  exemptBalance: number;
  eligibleBalance: number;
  peakEligibleBalance: number;
  peakDate: string | null;
  /** null si faltan parámetros. */
  maximumBalance: number | null;
  usage: LimitUsage | null;
  exceededDuringMonth: boolean;
}

/** Débitos del mes que cuentan, por tipo. */
export interface DebitBreakdown {
  expenses: number;
  transfers: number;
  cardPayments: number;
  charges: number;
  /** Fase 09: GMF cobrado (débito operativo, distinto de la base del GMF). */
  taxes: number;
}

/**
 * Fase 09: exención tributaria especial del GMF (65 UVT por titular y entidad) frente a la capacidad operativa del
 * depósito (210,50 UVT de débitos, fase 08). Son límites independientes: nunca se suman ni se confunden.
 */
export interface LowAmountGmf {
  /** Código del tratamiento del GMF vigente (`unknown` si no se ha registrado). */
  treatment: string;
  operationalDebits: number | null;
  taxEligibleDebits: number | null;
  gmfCharged: number;
  estimatedGmf: number;
  /** 65 UVT en pesos; null si falta un parámetro. */
  specialExemptionLimit: number | null;
  /** null si no aplica o falta el límite. */
  specialExemptionRemaining: number | null;
  /** Puede ser negativa. */
  operationalRemaining: number | null;
  isComplete: boolean;
}

/** Control de débitos mensuales. */
export interface LowAmountDebits {
  recorded: number;
  baseline: number;
  baselineReferenceDate: string | null;
  exempt: number;
  total: number;
  maximumMonthlyDebits: number | null;
  usage: LimitUsage | null;
  breakdown: DebitBreakdown;
}

/** Un movimiento del mes con su tratamiento en el control. */
export interface LowAmountMovement {
  transactionId: number;
  date: string;
  direction: MovementDirection;
  kind: MovementKind | null;
  description: string | null;
  amount: number;
  countsForDebits: boolean;
  exclusionReason: ExclusionReason | null;
  exemption: ExemptionKind | null;
}

/** El acumulado previo de débitos de un mes, confirmado por la persona. */
export interface DebitBaseline {
  id: number;
  year: number;
  month: number;
  amount: number;
  referenceDate: string;
  note: string | null;
}

/** Datos para registrar o reemplazar el acumulado previo. */
export interface DebitBaselineDraft {
  amount: number;
  /** Último día que cubre el acumulado (`YYYY-MM-DD`), dentro del mes. */
  referenceDate: string;
  note: string | null;
}

/** Estado de los límites de un depósito de bajo monto en un mes. */
export interface LowAmountStatus {
  accountId: number;
  accountName: string;
  currency: string;
  year: number;
  month: number;
  product: FinancialProduct | null;
  applies: boolean;
  windows: LowAmountWindow[];
  informationFrom: string;
  informationStatus: InformationStatus;
  parametersAvailable: boolean;
  missingParameters: string[];
  isEstimated: boolean;
  estimateReasons: EstimateReason[];
  parameters: AppliedParameter[];
  balance: LowAmountBalance | null;
  debits: LowAmountDebits | null;
  movements: LowAmountMovement[];
  baseline: DebitBaseline | null;
  alerts: LowAmountAlert[];
  /** Fase 09: bloque tributario del GMF; null si el backend no lo informa. */
  gmf: LowAmountGmf | null;
}

/** Resumen del mes en curso, para el listado de cuentas. */
export interface LowAmountSummary {
  year: number;
  month: number;
  balance: LimitUsage | null;
  debits: LimitUsage | null;
  informationStatus: InformationStatus;
  parametersAvailable: boolean;
  isEstimated: boolean;
  alerts: LowAmountAlert[];
}

/** Un mes calendario. */
export interface CalendarMonth {
  year: number;
  month: number;
}

/** El mes anterior o siguiente (navegación del selector de mes, no un cálculo financiero). */
export function shiftMonth({ year, month }: CalendarMonth, delta: number): CalendarMonth {
  const index = year * 12 + (month - 1) + delta;

  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Compara dos meses: negativo si `a` es anterior. */
export function compareMonths(a: CalendarMonth, b: CalendarMonth): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

/** Lee `YYYY-MM` de la URL; null si no es un mes válido. */
export function parseMonth(value: string | null | undefined): CalendarMonth | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value ?? '');

  if (!match) {
    return null;
  }

  const month = Number(match[2]);

  return month >= 1 && month <= 12 ? { year: Number(match[1]), month } : null;
}

/** `YYYY-MM` para la URL. */
export function formatMonth({ year, month }: CalendarMonth): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}
