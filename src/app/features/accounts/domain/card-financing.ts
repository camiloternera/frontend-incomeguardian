/**
 * Financiación de una tarjeta (fase 07): tasas de referencia, método de amortización, deudas preexistentes,
 * abonos extraordinarios y cronogramas. Todos los montos van en la moneda de la tarjeta; las tasas son
 * porcentajes efectivos anuales con 2 decimales (24.5 = 24,5 % E.A.).
 */

/**
 * Qué se sabe de la tasa de una compra: conocida, desconocida, 0 % confirmado o estimada con la tasa de
 * referencia de la tarjeta. `unspecified` solo llega en compras anteriores a la fase 07.
 */
export const RATE_KINDS = ['known', 'unknown', 'zero', 'estimated', 'unspecified'] as const;
export type RateKind = (typeof RATE_KINDS)[number];

export const RATE_SOURCES = ['manual', 'cardReference', 'promotion', 'bank'] as const;
export type RateSource = (typeof RATE_SOURCES)[number];

export const RATE_TYPES = ['fixed', 'variable'] as const;
export type RateType = (typeof RATE_TYPES)[number];

/** Cuota fija (`fixedPayment`) o abono constante a capital (`constantPrincipal`). */
export const AMORTIZATION_METHODS = ['fixedPayment', 'constantPrincipal'] as const;
export type AmortizationMethod = (typeof AMORTIZATION_METHODS)[number];

export const PROMOTION_KINDS = ['interestFree', 'interestFreeInstallments', 'preferentialRate'] as const;
export type PromotionKind = (typeof PROMOTION_KINDS)[number];

/** Abono a capital (`principal`) o pago anticipado de las próximas cuotas (`installments`). */
export const PREPAYMENT_KINDS = ['principal', 'installments'] as const;
export type PrepaymentKind = (typeof PREPAYMENT_KINDS)[number];

/** Condición del banco para un abono a capital. */
export const PREPAYMENT_STRATEGIES = ['reduceTerm', 'reduceInstallment', 'pendingBankSchedule'] as const;
export type PrepaymentStrategy = (typeof PREPAYMENT_STRATEGIES)[number];

export const SCHEDULE_STATUSES = ['confirmed', 'pendingBankConfirmation'] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export const FINANCED_PURCHASE_KINDS = ['purchase', 'advance', 'preexistingDebt'] as const;
export type FinancedPurchaseKind = (typeof FINANCED_PURCHASE_KINDS)[number];

/** Lee un código de una lista conocida; null si no es ninguno de ellos. */
export function codeOf<T extends string>(values: readonly T[], value: unknown): T | null {
  return typeof value === 'string' && (values as readonly string[]).includes(value) ? (value as T) : null;
}

/** Tasa efectiva anual que admite el backend (%). */
export const ANNUAL_RATE_MIN = 0;
export const ANNUAL_RATE_MAX = 200;
export const ANNUAL_RATE_DECIMALS = 2;
/** Cuotas pendientes que admite una deuda preexistente. */
export const PENDING_INSTALLMENTS_MIN = 1;
export const PENDING_INSTALLMENTS_MAX = 120;
/** Cuotas que se pueden confirmar en el cronograma del banco. */
export const CONFIRMED_INSTALLMENTS_MAX = 120;

/** Indica si el valor sirve como tasa E.A.: entre 0 y 200, con máximo 2 decimales. */
export function isValidAnnualRate(value: number | null): value is number {
  if (value === null || !Number.isFinite(value) || value < ANNUAL_RATE_MIN || value > ANNUAL_RATE_MAX) {
    return false;
  }

  const scaled = value * 10 ** ANNUAL_RATE_DECIMALS;

  return Math.abs(Math.round(scaled) - scaled) < 1e-6;
}

/** Una tasa de referencia registrada para la tarjeta. */
export interface CardInterestRate {
  id: number;
  /** % E.A. */
  annualRate: number;
  /** % efectivo mensual equivalente, con 4 decimales. */
  monthlyRate: number;
  /** Primer día de vigencia, `YYYY-MM-DD`. */
  effectiveFrom: string;
  /** Último día de vigencia (inclusive); null si sigue vigente. */
  effectiveTo: string | null;
  createdAt: string;
  /** La vigente hoy. */
  isCurrent: boolean;
}

/** Historial de tasas de la tarjeta y su método predeterminado. */
export interface CardRatesHistory {
  accountId: number;
  currentRate: CardInterestRate | null;
  defaultAmortizationMethod: AmortizationMethod;
  /** Del más antiguo al más reciente. */
  rates: CardInterestRate[];
}

/** Tasa nueva: vigente desde `effectiveFrom`; sin `effectiveTo` sigue vigente. */
export interface CardInterestRateDraft {
  annualRate: number;
  effectiveFrom: string;
  effectiveTo: string | null;
}

/** Condiciones financieras de una compra tal como las informa el backend. */
export interface FinancingInfo {
  /** null si el backend envía un código que la app no conoce. */
  rateKind: RateKind | null;
  rateSource: RateSource | null;
  rateType: RateType | null;
  amortizationMethod: AmortizationMethod | null;
  promotion: PromotionKind | null;
  promotionInstallments: number | null;
  promotionAnnualRate: number | null;
  /** Alguna cuota pendiente tiene tasa desconocida: su interés no está proyectado. */
  projectionIncomplete: boolean;
  scheduleStatus: ScheduleStatus;
}

/** Una cuota del plan: simulada o registrada. */
export interface FinancingInstallment {
  number: number;
  year: number;
  month: number;
  /** Corte en que se factura, `YYYY-MM-DD`. */
  statementDate: string;
  principal: number;
  /** Interés proyectado: 0 si la tasa es desconocida (ver `rateUnknown`), nunca un 0 % asumido. */
  interest: number;
  amount: number;
  /** % E.A. con que se proyectó; null si es desconocida. */
  annualRate: number | null;
  rateUnknown: boolean;
}

/** Conciliación del saldo inicial con las deudas preexistentes detalladas. */
export interface OpeningBalanceReconciliation {
  openingDebt: number;
  detailedPrincipal: number;
  detailedBilledInterest: number;
  /** Lo que queda sin desglosar: deuda − detallado (≥ 0). */
  residual: number;
  /** Lo detallado no supera el saldo inicial. */
  isReconciled: boolean;
}

/** La próxima cuota por facturar de una compra. */
export interface NextInstallment {
  number: number;
  statementDate: string;
  dueDate: string;
  principal: number;
  interest: number;
  amount: number;
}

/** Una compra, avance o deuda preexistente con cuotas. */
export interface FinancedPurchase {
  transactionId: number;
  description: string | null;
  categoryId: number | null;
  /** Instante ISO (en una deuda preexistente, la fecha de incorporación). */
  date: string;
  kind: FinancedPurchaseKind;
  amount: number;
  installmentCount: number;
  remainingInstallments: number;
  pendingPrincipal: number;
  projectedInterest: number;
  confirmedInterest: number;
  pendingConfirmationInterest: number;
  nextInstallment: NextInstallment | null;
  financing: FinancingInfo | null;
  projectionIncomplete: boolean;
  /** Cuántos abonos tiene registrados. */
  prepayments: number;
  canPrepay: boolean;
}

export interface CardFinancingTotals {
  pendingPrincipal: number;
  projectedInterest: number;
  confirmedInterest: number;
  pendingConfirmationInterest: number;
  remainingInstallments: number;
  /** Compras con proyección incompleta (tasa desconocida). */
  incompleteProjections: number;
}

/** Financiación de la tarjeta: tasa, método, conciliación del saldo inicial y compras financiadas. */
export interface CardFinancing {
  accountId: number;
  currency: string;
  currentReferenceRate: CardInterestRate | null;
  defaultAmortizationMethod: AmortizationMethod;
  openingBalance: OpeningBalanceReconciliation;
  totals: CardFinancingTotals;
  purchases: FinancedPurchase[];
}

/** Deuda que la tarjeta ya tenía antes de empezar en IncomeGuardian. Lo opcional va en null. */
export interface PreexistingDebtDraft {
  description: string | null;
  categoryId: number | null;
  originalPurchaseDate: string | null;
  originalAmount: number | null;
  pendingPrincipal: number;
  originalInstallments: number | null;
  paidInstallments: number | null;
  pendingInstallments: number;
  /** `YYYY-MM-DD`, hoy o después. */
  nextDueDate: string;
  /** `known` con tasa o `unknown` sin ella. */
  rateKind: 'known' | 'unknown';
  annualInterestRate: number | null;
  /** null: el método de la tarjeta. */
  amortizationMethod: AmortizationMethod | null;
  /** Solo si la deuda está dentro del saldo inicial. */
  pendingBilledInterest: number | null;
  includedInOpeningBalance: boolean;
}

/** Simulación o resultado de registrar una deuda preexistente. */
export interface PreexistingDebtResult {
  /** null en la simulación. */
  transactionId: number | null;
  pendingPrincipal: number;
  projectedInterest: number;
  projectionIncomplete: boolean;
  financing: FinancingInfo | null;
  schedule: FinancingInstallment[];
  openingBalance: OpeningBalanceReconciliation;
}

/** De dónde sale el abono: un pago a la tarjeta ya registrado o una cuenta desde la que se crea. */
export type PrepaymentSource = { kind: 'payment'; paymentTransactionId: number } | { kind: 'account'; fromAccountId: number };

/** Abono extraordinario a una compra financiada. */
export type PrepaymentDraft =
  | { kind: 'principal'; amount: number; strategy: PrepaymentStrategy; source: PrepaymentSource }
  | { kind: 'installments'; installments: number; source: PrepaymentSource };

/** Cuotas futuras de una compra, antes o después de un abono. */
export interface ScheduleSummary {
  principal: number;
  installments: number;
  projectedInterest: number;
  nextInstallmentAmount: number | null;
  lastStatementDate: string | null;
}

/** Comparación antes/después de un abono (simulación o resultado). */
export interface PrepaymentResult {
  transactionId: number;
  kind: PrepaymentKind;
  strategy: PrepaymentStrategy | null;
  amount: number;
  prepaidInstallments: number | null;
  before: ScheduleSummary;
  after: ScheduleSummary;
  interestSaved: number;
  projectionIncomplete: boolean;
  scheduleStatus: ScheduleStatus;
  beforeSchedule: FinancingInstallment[];
  afterSchedule: FinancingInstallment[];
  prepaymentId: number | null;
  paymentTransactionId: number | null;
}

/** Un abono registrado. */
export interface PrepaymentRecord {
  id: number;
  paymentTransactionId: number;
  kind: PrepaymentKind;
  strategy: PrepaymentStrategy | null;
  amount: number;
  prepaidInstallments: number | null;
  principalBefore: number;
  principalAfter: number;
  installmentsBefore: number;
  installmentsAfter: number;
  projectedInterestBefore: number;
  projectedInterestAfter: number;
  appliedOn: string;
  createdAt: string;
}

/** Una revisión del cronograma: por un abono o por confirmar el cronograma del banco. */
export interface ScheduleRevision {
  id: number;
  reason: 'prepayment' | 'scheduleConfirmed';
  prepaymentId: number | null;
  /** Cuántas cuotas tenía el cronograma reemplazado y cuántas el nuevo; null si no se pudo leer. */
  previousInstallments: number | null;
  newInstallments: number | null;
  createdAt: string;
}

/** Historial de abonos y cambios de cronograma de una compra. */
export interface ScheduleHistory {
  transactionId: number;
  scheduleStatus: ScheduleStatus;
  prepayments: PrepaymentRecord[];
  revisions: ScheduleRevision[];
}

/** Indica si la compra es una deuda preexistente (se puede eliminar desde la financiación de la tarjeta). */
export function isPreexistingDebt(purchase: Pick<FinancedPurchase, 'kind'>): boolean {
  return purchase.kind === 'preexistingDebt';
}

/** La compra tiene un cronograma provisional que falta confirmar con el banco. */
export function needsBankSchedule(purchase: Pick<FinancedPurchase, 'financing'>): boolean {
  return purchase.financing?.scheduleStatus === 'pendingBankConfirmation';
}

/** Zona horaria en la que el backend decide qué día es hoy. */
const FINANCING_TIME_ZONE = 'America/Bogota';

/** Hoy en Colombia, `YYYY-MM-DD`. */
export function todayInColombia(now: Date = new Date()): string {
  // `en-CA` formatea las fechas como `YYYY-MM-DD`.
  return new Intl.DateTimeFormat('en-CA', { timeZone: FINANCING_TIME_ZONE }).format(now);
}

/** Entero dentro de `[min, max]` escrito en un campo; null si está vacío o no es válido. */
export function parseWholeNumber(text: string | null | undefined, min: number, max: number): number | null {
  const value = (text ?? '').trim();

  if (!/^\d+$/.test(value)) {
    return null;
  }

  const number = Number(value);

  return number >= min && number <= max ? number : null;
}
