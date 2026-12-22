import { FinancingTermsInput, TransactionFinancing } from './financing-terms';

/** Límites que aplica el backend a un movimiento; el formulario los replica. */
export const TRANSACTION_AMOUNT_MAX_DECIMALS = 2;
/** El backend guarda el monto como NUMERIC(18,3): como máximo 15 dígitos enteros. */
export const TRANSACTION_AMOUNT_MAX_INTEGER_DIGITS = 15;
export const TRANSACTION_DESCRIPTION_MAX_LENGTH = 500;

/** Longitud máxima del nombre de una categoría creada desde el formulario; la misma que aplica el backend. */
export const TRANSACTION_CATEGORY_NAME_MAX_LENGTH = 30;

/**
 * Valor del filtro de categoría que pide los ingresos y gastos sin categoría («Sin categorizar»). No es
 * una categoría guardada: ninguna tiene id 0. Es solo una agrupación de presentación.
 */
export const UNCATEGORIZED_FILTER = 0;
/** Movimientos por página del listado. */
export const TRANSACTION_PAGE_SIZE = 5;
/** Zona horaria en la que el backend decide la TRM y qué fecha es futura. */
export const TRANSACTION_TIME_ZONE = 'America/Bogota';
/** Cuotas que admite el backend en una compra con tarjeta. */
export const INSTALLMENTS_MIN = 1;
export const INSTALLMENTS_MAX = 48;
/** Opciones rápidas del número de cuotas; cualquier otro valor se escribe aparte. */
export const INSTALLMENT_CHOICES = [1, 3, 6, 12, 24] as const;
/** Tasa efectiva anual (%) que admite el backend. */
export const INTEREST_RATE_MIN = 0;
export const INTEREST_RATE_MAX = 200;
/** Código de la categoría de sistema para los pagos de tarjeta (tipo transferencia). */
export const CARD_PAYMENT_CATEGORY_CODE = 'CARD_PAYMENT';
/** Código de la categoría de sistema para los avances de tarjeta (tipo transferencia). */
export const CARD_ADVANCE_CATEGORY_CODE = 'CARD_ADVANCE';
/** Código de la categoría de sistema de las comisiones del banco (tipo gasto), como la de un avance. */
export const BANK_FEES_CATEGORY_CODE = 'BANK_FEES';
/** Categorías de sistema que el backend reserva a una ruta de transferencia concreta. */
export const ROUTE_CATEGORY_CODES: readonly string[] = [CARD_PAYMENT_CATEGORY_CODE, CARD_ADVANCE_CATEGORY_CODE];

/** Clases de movimiento que registra el usuario. */
export const TRANSACTION_TYPES = ['income', 'expense', 'transfer'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

/** Indica si el valor recibido es un tipo de movimiento conocido. */
export function isTransactionType(value: unknown): value is TransactionType {
  return typeof value === 'string' && (TRANSACTION_TYPES as readonly string[]).includes(value);
}

/** Monedas con las que se pueden registrar movimientos, en código ISO 4217. */
export const TRANSACTION_CURRENCIES = ['COP', 'USD'] as const;
export type TransactionCurrency = (typeof TRANSACTION_CURRENCIES)[number];

/** Indica si la moneda se puede usar en movimientos; las cuentas en otras monedas son de solo lectura. */
export function isTransactionCurrency(value: unknown): value is TransactionCurrency {
  return typeof value === 'string' && (TRANSACTION_CURRENCIES as readonly string[]).includes(value);
}

/** Movimiento registrado, tal como lo devuelve el backend. */
export interface Transaction {
  id: number;
  type: TransactionType;
  /** Monto en la moneda de la cuenta origen (o de la cuenta destino en un ingreso). */
  amount: number;
  /** Fecha ISO 8601 en UTC. */
  date: string;
  fromAccountId: number | null;
  toAccountId: number | null;
  categoryId: number | null;
  description: string | null;
  fromCurrency: string | null;
  toCurrency: string | null;
  /** Monto que llegó a la cuenta destino; igual a `amount` si las monedas coinciden. */
  destinationAmount: number | null;
  /** TRM usada en una transferencia entre monedas distintas; null en los demás casos. */
  exchangeRate: number | null;
  exchangeRateDate: string | null;
  /** Número de cuotas de un gasto con tarjeta; 1 en cualquier otro movimiento. */
  installments: number;
  /** Tasa efectiva anual (%) de la compra a cuotas; null sin interés o fuera de una tarjeta. */
  annualInterestRate: number | null;
  /** Valor de cada cuota; null cuando es una sola. */
  installmentAmount: number | null;
  /** Plan de cuotas; solo llega al consultar un movimiento (`get`), vacío en el listado. */
  schedule: InstallmentScheduleItem[];
  /**
   * Si se puede editar o eliminar. Es `false` cuando su mes (o el de alguna cuota) o su año está
   * cerrado, o cuando la cuenta es de solo lectura (EUR).
   */
  canModify: boolean;
  /** Transferencia de una tarjeta de crédito a una cuenta normal: sacar plata de la tarjeta. */
  isCardAdvance: boolean;
  /** Comisión del banco por el avance, en la moneda de la tarjeta; null sin comisión. */
  advanceFee: number | null;
  /** Gasto hijo con la comisión del avance; null sin comisión. */
  feeTransactionId: number | null;
  /**
   * Avance del que salió esta comisión. Una comisión no se edita ni se elimina sola: se cambia
   * desde su avance.
   */
  parentTransactionId: number | null;
  /**
   * Fase 07: condiciones financieras de una compra o avance a cuotas. Ausente si el backend no las informa
   * (anterior a la fase 07 o sin financiación).
   */
  financing?: TransactionFinancing | null;
  /** Fase 07: deuda que la tarjeta ya tenía; se gestiona desde la financiación de la tarjeta. Ausente = no. */
  isPreexistingDebt?: boolean;
  /**
   * Fase 07: compra con abonos o pago que financia abonos. No se edita ni se elimina desde movimientos: se gestiona desde
   * la financiación de la tarjeta. Ausente = no.
   */
  hasPrepayments?: boolean;
  /**
   * Fase 09: el movimiento es un cobro (`gmfCharge`) o un reintegro (`gmfRefund`) del GMF. Se gestiona desde la sección
   * GMF y nunca se edita ni se elimina desde movimientos. Ausente o null = movimiento normal.
   */
  taxNature?: TaxNature | null;
  /** Fase 09: gasto tributario del GMF confirmado de este movimiento; ausente o null si no tiene. */
  gmfChargeTransactionId?: number | null;
  /** Fase 09: GMF confirmado que cobró el banco por este movimiento; ausente o null si no está confirmado. */
  gmfConfirmedAmount?: number | null;
}

/** Fase 09: naturaleza tributaria de un movimiento que gestiona la sección GMF. */
export const TAX_NATURES = ['gmfCharge', 'gmfRefund'] as const;
export type TaxNature = (typeof TAX_NATURES)[number];

/** Fase 09: estado del GMF que se confirma al guardar un movimiento. */
export const GMF_SAVE_STATUSES = ['confirmed', 'notCharged', 'pending'] as const;
export type GmfSaveStatus = (typeof GMF_SAVE_STATUSES)[number];

/** Fase 09: confirmación del GMF que viaja con el movimiento (bloque `gmf` del request). */
export interface TransactionGmfChoice {
  status: GmfSaveStatus;
  /** Importe cobrado (> 0) si es `confirmed`; null en los demás. */
  amount: number | null;
}

/**
 * Fase 09: qué pasa con el GMF confirmado al editar (`keep`, `remove`) o al eliminar (`remove`, `detach`) el movimiento
 * original. El backend la exige con `TRANSACTION_GMF_CHARGE_ACTION_REQUIRED`.
 */
export const GMF_CHARGE_ACTIONS = ['keep', 'remove', 'detach'] as const;
export type GmfChargeAction = (typeof GMF_CHARGE_ACTIONS)[number];

/** Fase 09: un cobro o reintegro del GMF no se edita ni se elimina desde movimientos. */
export function isTaxManaged(transaction: Pick<Transaction, 'taxNature'>): boolean {
  return transaction.taxNature === 'gmfCharge' || transaction.taxNature === 'gmfRefund';
}

/**
 * Fase 07: la tarjeta cuya financiación gestiona el movimiento. En una compra es la cuenta de origen; en un pago a la
 * tarjeta (transferencia), la de destino.
 */
export function financingCardId(transaction: Pick<Transaction, 'type' | 'fromAccountId' | 'toAccountId'>): number | null {
  return transaction.type === 'transfer' ? transaction.toAccountId : transaction.fromAccountId;
}

/** Una cuota del plan de una compra con tarjeta. */
export interface InstallmentScheduleItem {
  /** Número de la cuota, desde 1. */
  number: number;
  /** Mes de corte en el que se cobra la cuota. */
  year: number;
  month: number;
  /** Fecha de corte de ese mes (`YYYY-MM-DD`). */
  statementDate: string;
  principal: number;
  /** Interés proyectado por IncomeGuardian. */
  interest: number;
  amount: number;
  /**
   * Interés facturado que confirmó el usuario con el extracto (fase 06): null si no se conoce, 0 si el banco no
   * cobró. Ausente en la vista previa.
   */
  billedInterest?: number | null;
  /** `projected`, `pendingConfirmation` o `confirmed`; ausente en la vista previa. */
  interestStatus?: InstallmentInterestStatus;
  /** Fase 07: % E.A. con que se proyectó la cuota; null si es desconocida. */
  annualRate?: number | null;
  /** Fase 07: la tasa de la cuota es desconocida: su interés no está proyectado (no es 0 %). */
  rateUnknown?: boolean;
}

/** Estado del interés de una cuota: proyectado (no ha cortado), pendiente de confirmar o confirmado. */
export const INSTALLMENT_INTEREST_STATUSES = ['projected', 'pendingConfirmation', 'confirmed'] as const;
export type InstallmentInterestStatus = (typeof INSTALLMENT_INTEREST_STATUSES)[number];

/** Estado del interés; lo desconocido se trata como proyectado, nunca como confirmado. */
export function toInstallmentInterestStatus(value: unknown): InstallmentInterestStatus {
  return INSTALLMENT_INTEREST_STATUSES.find((item) => item === value) ?? 'projected';
}

/** Indica si el movimiento es una compra a varias cuotas. */
export function hasInstallments(transaction: Pick<Transaction, 'installments'>): boolean {
  return transaction.installments > 1;
}

/** Datos para calcular el plan de cuotas de una compra con tarjeta antes de guardarla. */
export interface InstallmentPreviewRequest {
  fromAccountId: number;
  amount: number;
  /** Fecha ISO 8601 en UTC con `Z`. */
  date: string;
  installments: number;
  /** % EA; null sin interés. */
  annualInterestRate: number | null;
  /** Con categoría, el backend proyecta el consumo del presupuesto de cada mes de pago. */
  categoryId: number | null;
  /** Un avance lleva interés aun a 1 cuota; una compra a 1 cuota no. */
  isAdvance: boolean;
  /** Fase 07: tasa, método y promoción; ausente con un backend anterior. */
  financing?: FinancingTermsInput | null;
}

/**
 * Impacto proyectado de una cuota en el presupuesto de su categoría, en el mes de su fecha límite de pago.
 * Es solo una proyección: registrar la compra nunca cambia el límite del presupuesto.
 */
export interface BudgetImpact {
  /** Mes de la fecha límite de pago de la cuota; `month` va de 1 a 12. */
  year: number;
  month: number;
  /** Fecha límite de pago, `YYYY-MM-DD`. */
  dueDate: string;
  installmentNumber: number;
  categoryId: number;
  currencyId: number;
  currency: string;
  /** Límite del mes; null si la categoría no tiene presupuesto ese mes. */
  budgetAmount: number | null;
  /** Consumo del mes sin esta compra. */
  currentSpent: number;
  installmentAmount: number;
  /** Consumo con esta cuota. */
  projectedSpent: number;
  /** Límite menos consumo proyectado (puede ser negativo); null sin presupuesto. */
  projectedAvailable: number | null;
  /** Porcentaje consumido proyectado (puede pasar de 100); null sin presupuesto. */
  percentUsed: number | null;
  /** Cuánto se excedería el límite; 0 si no se excede. */
  overrun: number;
}

/** Plan de cuotas calculado por el backend. */
export interface InstallmentPreview {
  installmentAmount: number;
  totalInterest: number;
  totalAmount: number;
  /** Capital financiado. */
  principal: number;
  /** Interés que calcula IncomeGuardian: siempre una estimación hasta que el banco lo facture. */
  estimatedInterest: number;
  /** Capital más interés estimado. */
  projectedTotal: number;
  /** El interés es una estimación (siempre, en una vista previa). */
  interestIsEstimated: boolean;
  /** El plan no tiene interés: sin tasa o con tasa 0. */
  withoutInterest: boolean;
  schedule: InstallmentScheduleItem[];
  /** Impacto proyectado por mes de pago; vacío sin categoría o en un avance. */
  budgetImpact: BudgetImpact[];
  /** Fase 07: hay cuotas con tasa desconocida; el interés no está completo. Ausente con un backend anterior. */
  projectionIncomplete?: boolean;
  /** Fase 07: tasa de referencia de la tarjeta en la fecha de la compra; null si no hay. */
  referenceAnnualRate?: number | null;
  financing?: TransactionFinancing | null;
}

/** Una página del listado de movimientos. */
export interface TransactionPage {
  items: Transaction[];
  page: number;
  pageSize: number;
  totalItems: number;
}

/** Filtros del listado además del rango de fechas; los vacíos no se envían. */
export interface TransactionFilters {
  /** Texto que debe contener la descripción, sin distinguir mayúsculas ni tildes. */
  search?: string;
  /** Una categoría, o `UNCATEGORIZED_FILTER` para los ingresos y gastos sin categoría. */
  categoryId?: number;
  /** Cuenta que participa como origen o destino. */
  accountId?: number;
}

/** Filtros del listado de movimientos. */
export interface TransactionQuery extends TransactionFilters {
  page: number;
  pageSize: number;
  /** Primer instante incluido, ISO 8601 en UTC. */
  fromDate?: string;
  /** Último instante incluido, ISO 8601 en UTC. */
  toDate?: string;
}

/** Un mes del calendario; `month` va de 1 a 12. */
export interface TransactionMonth {
  year: number;
  month: number;
}

/** Desfase de Colombia respecto a UTC, en horas; no tiene horario de verano. */
const TIME_ZONE_OFFSET_HOURS = -5;

/** Rango de instantes UTC que cubre el mes completo en hora de Colombia; ambos límites incluidos. */
export function monthRange({ year, month }: TransactionMonth): TransactionRange {
  const start = Date.UTC(year, month - 1, 1, -TIME_ZONE_OFFSET_HOURS);
  const next = Date.UTC(year, month, 1, -TIME_ZONE_OFFSET_HOURS);

  return { fromDate: new Date(start).toISOString(), toDate: new Date(next - 1).toISOString() };
}

/**
 * Rango de instantes UTC entre dos días `YYYY-MM-DD` en hora de Colombia: desde las 00:00 del
 * primero hasta el último milisegundo del segundo, ambos incluidos.
 */
export function dayRange(fromDay: string, toDay: string): TransactionRange {
  const [fromYear, fromMonth, fromDate] = fromDay.split('-').map(Number);
  const [toYear, toMonth, toDate] = toDay.split('-').map(Number);
  const start = Date.UTC(fromYear, fromMonth - 1, fromDate, -TIME_ZONE_OFFSET_HOURS);
  const next = Date.UTC(toYear, toMonth - 1, toDate + 1, -TIME_ZONE_OFFSET_HOURS);

  return { fromDate: new Date(start).toISOString(), toDate: new Date(next - 1).toISOString() };
}

/** Mes desplazado `delta` meses (negativo hacia atrás). */
export function shiftMonth({ year, month }: TransactionMonth, delta: number): TransactionMonth {
  const index = year * 12 + (month - 1) + delta;

  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Compara dos meses: negativo si `a` es anterior, 0 si son el mismo. */
export function compareMonths(a: TransactionMonth, b: TransactionMonth): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

/** Mes de un día `YYYY-MM-DD`. */
export function monthOfDay(day: string): TransactionMonth {
  const [year, month] = day.split('-').map(Number);

  return { year, month };
}

/** Lee un mes con la forma `YYYY-MM`; null si no la tiene. */
export function parseMonth(value: string | null): TransactionMonth | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value ?? '');
  const month = match ? Number(match[2]) : 0;

  return match && month >= 1 && month <= 12 ? { year: Number(match[1]), month } : null;
}

/** El mes como `YYYY-MM`. */
export function formatMonthKey({ year, month }: TransactionMonth): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Día (`YYYY-MM-DD`) en hora de Colombia de un instante ISO. */
export function dayOf(instant: string): string {
  // `en-CA` formatea las fechas como `YYYY-MM-DD`.
  return new Intl.DateTimeFormat('en-CA', { timeZone: TRANSACTION_TIME_ZONE }).format(new Date(instant));
}

/** Movimientos consecutivos de un mismo día, en el orden en que llegaron. */
export interface TransactionDay<T> {
  /** Día `YYYY-MM-DD` en hora de Colombia. */
  day: string;
  items: T[];
}

/** Agrupa por día una lista ya ordenada por fecha, sin reordenarla. */
export function groupByDay<T>(items: readonly T[], instantOf: (item: T) => string): TransactionDay<T>[] {
  const groups: TransactionDay<T>[] = [];

  for (const item of items) {
    const day = dayOf(instantOf(item));
    const last = groups.at(-1);

    if (last?.day === day) {
      last.items.push(item);
    } else {
      groups.push({ day, items: [item] });
    }
  }

  return groups;
}

/** Lo que se movió en una moneda durante un rango; COP y USD nunca se mezclan. */
export interface CurrencySummary {
  currency: string;
  /** Ingresos en la moneda de su cuenta destino. */
  income: number;
  /** Gastos en la moneda de su cuenta origen. */
  expense: number;
  /** Transferencias recibidas, ya convertidas a esta moneda. */
  transfersIn: number;
  transfersOut: number;
  /** income + transfersIn − expense − transfersOut. */
  net: number;
}

/** Resumen de un rango de fechas, con los mismos filtros que el listado. */
export interface TransactionSummary {
  /** Coincide con el `totalItems` del listado del mismo rango. */
  totalItems: number;
  /** Una entrada por moneda con movimientos; vacía si no hubo ninguno. */
  currencies: CurrencySummary[];
}

/** Rango de instantes UTC, ambos incluidos. */
export interface TransactionRange {
  fromDate: string;
  toDate: string;
}

/** Campos comunes a cualquier movimiento nuevo. */
interface TransactionDraftBase {
  amount: number;
  /** Fecha ISO 8601 en UTC con `Z`. */
  date: string;
  categoryId: number | null;
  description: string | null;
  /** Fase 09: confirma el GMF del movimiento al guardarlo; ausente o null = no se toca (queda estimado). */
  gmf?: TransactionGmfChoice | null;
  /** Fase 09: acción sobre el GMF confirmado al editar; solo se envía cuando el backend la pide. */
  gmfChargeAction?: GmfChargeAction | null;
}

/** Dinero que entra a una cuenta. */
export interface IncomeDraft extends TransactionDraftBase {
  type: 'income';
  toAccountId: number;
}

/** Dinero que sale de una cuenta. Con una tarjeta puede ser a cuotas. */
export interface ExpenseDraft extends TransactionDraftBase {
  type: 'expense';
  fromAccountId: number;
  /** Solo con tarjeta; se omite (1) en cualquier otra cuenta. */
  installments?: number;
  /** % EA; null o ausente sin interés. */
  annualInterestRate?: number | null;
  /** Fase 07: condiciones de la financiación a cuotas. */
  financing?: FinancingTermsInput | null;
}

/**
 * Dinero que pasa de una cuenta a otra; el backend calcula el monto destino si cambian las monedas.
 * De una tarjeta a una cuenta normal es un avance: puede ser a cuotas y llevar la comisión del banco.
 */
export interface TransferDraft extends TransactionDraftBase {
  type: 'transfer';
  fromAccountId: number;
  toAccountId: number;
  /** Solo en un avance; 1 en cualquier otra transferencia. */
  installments?: number;
  /** % EA del avance; null o ausente sin interés. */
  annualInterestRate?: number | null;
  /** Comisión del avance (> 0), en la moneda de la tarjeta; null sin comisión. */
  advanceFee?: number | null;
  /** Fase 07: condiciones de la financiación del avance. */
  financing?: FinancingTermsInput | null;
}

/** Indica si una transferencia entre estas cuentas es un avance: de una tarjeta a una cuenta normal. */
export function isCardAdvanceRoute(
  from: Pick<TransactionAccountOption, 'isCreditCard'> | null,
  to: Pick<TransactionAccountOption, 'isCreditCard'> | null,
): boolean {
  return from?.isCreditCard === true && to !== null && !to.isCreditCard;
}

/**
 * Categoría de sistema que el backend exige según la ruta de la transferencia: pago de tarjeta si
 * llega a una tarjeta (también desde otra tarjeta), avance si sale de una tarjeta hacia una cuenta
 * normal. null si la ruta admite cualquier categoría de transferencia del usuario.
 */
export function requiredRouteCategoryCode(
  from: Pick<TransactionAccountOption, 'isCreditCard'> | null,
  to: Pick<TransactionAccountOption, 'isCreditCard'> | null,
): string | null {
  if (to?.isCreditCard === true) {
    return CARD_PAYMENT_CATEGORY_CODE;
  }

  return isCardAdvanceRoute(from, to) ? CARD_ADVANCE_CATEGORY_CODE : null;
}

export type TransactionDraft = IncomeDraft | ExpenseDraft | TransferDraft;

/** Cuenta que se puede elegir en un movimiento: solo lo que el formulario necesita. */
export interface TransactionAccountOption {
  id: number;
  name: string;
  currency: string;
  /** Saldo actual; null mientras el backend no lo informe. En una tarjeta es negativo si hay deuda. */
  currentBalance: number | null;
  isActive: boolean;
  /** Si es una tarjeta de crédito: sus gastos pueden ser a cuotas y sus pagos son transferencias. */
  isCreditCard: boolean;
  /** Cupo disponible de la tarjeta; null sin cupo o en una cuenta normal. */
  availableCredit: number | null;
  /** Próximo corte de la tarjeta (`YYYY-MM-DD`); null en una cuenta normal. */
  nextStatementDate: string | null;
}

/**
 * Indica si lo que sale de una cuenta supera lo disponible: el saldo en una cuenta normal o el cupo
 * en una tarjeta. `spend` es lo que consume el movimiento (en un avance, monto más comisión) y
 * `refund` lo que ya descontó el movimiento original al editar desde la misma cuenta. Devuelve lo
 * disponible para el movimiento, o null si alcanza o si no se conoce el saldo o el cupo.
 */
export function exceedsAvailable(
  account: Pick<TransactionAccountOption, 'isCreditCard' | 'currentBalance' | 'availableCredit'>,
  spend: number,
  refund = 0,
): { available: number } | null {
  const base = account.isCreditCard ? account.availableCredit : account.currentBalance;

  if (base === null) {
    return null;
  }

  // En milésimas, para no fallar por redondeo de punto flotante (el backend guarda 3 decimales).
  const available = Math.round((base + refund) * 1000);

  return Math.round(spend * 1000) > available ? { available: available / 1000 } : null;
}

/** Indica si la cuenta se puede usar en un movimiento nuevo: activa y en una moneda soportada. */
export function isUsableAccount(account: TransactionAccountOption): boolean {
  return account.isActive && isTransactionCurrency(account.currency);
}

/** Categoría que se puede asignar a un movimiento. */
export interface TransactionCategoryOption {
  id: number;
  name: string;
  /** Tipo de movimiento al que pertenece; null si el backend envía uno que la app no conoce. */
  type: TransactionType | null;
  /** Las desactivadas no se ofrecen en movimientos nuevos, pero nombran los ya registrados. */
  isActive: boolean;
  /** Código de una categoría de sistema (por ejemplo `CARD_PAYMENT`); null en las del usuario. */
  code: string | null;
}

/** Indica si la categoría se puede usar en el tipo de movimiento: deben ser del mismo tipo. */
export function categoryAppliesTo(category: TransactionCategoryOption, type: TransactionType): boolean {
  return category.type === type;
}

/** TRM oficial: pesos colombianos por un dólar, vigente entre `validFrom` y `validTo`. */
export interface ExchangeRate {
  base: 'USD';
  quote: 'COP';
  rate: number;
  /** Fechas `YYYY-MM-DD` en hora de Colombia. */
  validFrom: string;
  validTo: string;
  source: string;
}

/** Indica si una transferencia entre estas monedas necesita conversión. */
export function isCrossCurrency(from: string, to: string): boolean {
  return from !== to;
}

/**
 * Redondea a 2 decimales alejándose de cero en el punto medio, igual que el backend
 * (`MidpointRounding.AwayFromZero`). Se corrige el error de coma flotante antes de redondear.
 */
export function roundAwayFromZero(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  const scaled = Number((Math.abs(value) * factor).toPrecision(15));
  return (Math.sign(value) * Math.round(scaled)) / factor;
}

/**
 * Vista previa del monto que llega en una transferencia. COP→USD divide por la TRM y USD→COP
 * multiplica; con la misma moneda devuelve el mismo monto. El valor que cuenta es el que
 * devuelve el backend al crear la transferencia.
 */
export function previewDestinationAmount(
  amount: number,
  from: TransactionCurrency,
  to: TransactionCurrency,
  rate: number,
): number {
  if (!isCrossCurrency(from, to)) {
    return amount;
  }

  return roundAwayFromZero(from === 'COP' ? amount / rate : amount * rate);
}

/** Máximo de movimientos que se categorizan en una sola operación (igual que el backend). */
export const BULK_CATEGORIZE_MAX = 100;

/** Resultado de categorizar varios movimientos a la vez. */
export interface BulkCategorizeResult {
  /** Movimientos pedidos. */
  count: number;
  /** Cuántos cambiaron de verdad (los que ya tenían esa categoría no cuentan). */
  changed: number;
  items: Transaction[];
}

/** Categoría que el historial propio del usuario sugiere para una descripción. Nunca se aplica sola. */
export interface CategorySuggestion {
  categoryId: number;
  categoryName: string;
  /** Cuántas veces la usó con esa descripción. */
  uses: number;
}

/** Última cuenta usada en cada tipo, solo si sigue disponible; null si hay que pedirla. */
export interface LastAccounts {
  incomeAccountId: number | null;
  expenseAccountId: number | null;
  transferFromAccountId: number | null;
  transferToAccountId: number | null;
}

/** La cuenta que se sugiere para un tipo de movimiento nuevo, solo si está entre las que se pueden usar. */
export function suggestedAccountId(
  last: LastAccounts | null,
  type: 'income' | 'expense',
  usable: readonly Pick<TransactionAccountOption, 'id'>[],
): number | null {
  const id = type === 'income' ? last?.incomeAccountId : last?.expenseAccountId;

  return id != null && usable.some((account) => account.id === id) ? id : null;
}

/**
 * Borrador guardado en el backend: un movimiento a medio registrar que no afecta saldos, gastos,
 * cuotas ni topes hasta confirmarlo. Se llama distinto de `TransactionDraft` (el cuerpo del formulario).
 */
export interface StoredDraft {
  id: number;
  type: TransactionType;
  amount: number | null;
  /** Instante UTC con `Z`; null si aún no tiene fecha (al confirmar se usa hoy). */
  date: string | null;
  fromAccountId: number | null;
  toAccountId: number | null;
  categoryId: number | null;
  description: string | null;
  installments: number | null;
  annualInterestRate: number | null;
  advanceFee: number | null;
  createdAt: string;
  updatedAt: string | null;
}

/** Datos con los que se guarda o actualiza un borrador: solo el tipo es obligatorio. */
export type StoredDraftInput = Omit<StoredDraft, 'id' | 'createdAt' | 'updatedAt'>;

/**
 * Valores con los que el formulario completo se abre desde el registro rápido o un borrador
 * («Más opciones»): lo que la persona ya escribió no se pierde.
 */
export interface TransactionPrefill {
  type: TransactionType;
  amount: number | null;
  fromAccountId: number | null;
  toAccountId: number | null;
  categoryId: number | null;
  description: string | null;
  installments: number | null;
  annualInterestRate: number | null;
  /** Comisión del avance que se escribió en el borrador. */
  advanceFee?: number | null;
  /** Fecha `YYYY-MM-DD`; null para hoy. */
  day: string | null;
  /** Borrador que se confirma al guardar, en lugar de crear un movimiento suelto. */
  draftId: number | null;
  /** Abrir con «Con interés» elegido para escribir la tasa (desde «Agregar la tasa» del registro rápido). */
  askInterestRate?: boolean;
  /** Clave de un envío que no obtuvo respuesta: el formulario completo la reutiliza para no duplicarlo. */
  idempotencyKey?: string | null;
}

/** Total por moneda de una selección de movimientos (cada uno en la moneda en que se muestra). */
export function totalsByCurrency(
  items: readonly { currency: string; amount: number }[],
): { currency: string; amount: number }[] {
  const totals = new Map<string, number>();

  for (const item of items) {
    // En milésimas para no acumular errores de punto flotante.
    totals.set(item.currency, (totals.get(item.currency) ?? 0) + Math.round(item.amount * 1000));
  }

  return [...totals.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => ({ currency, amount: amount / 1000 }));
}
