/** Tipos de categoría que puede traer el resumen: las transferencias solo aparecen en datos antiguos. */
export const BUDGET_CATEGORY_TYPES = ['expense', 'transfer'] as const;
export type BudgetCategoryType = (typeof BUDGET_CATEGORY_TYPES)[number];

/**
 * Tipos de categoría a los que se les puede definir un presupuesto: solo gasto. Las transferencias entre cuentas
 * propias nunca consumen presupuesto y el backend las rechaza con `BUDGET_CATEGORY_TYPE_INVALID`.
 */
export const BUDGETABLE_CATEGORY_TYPES: readonly BudgetCategoryType[] = ['expense'];

/** Meses de la proyección: por defecto 6, entre 1 y 12 (`BUDGET_PROJECTION_MONTHS_INVALID` fuera de rango). */
export const BUDGET_PROJECTION_MONTHS_DEFAULT = 6;
export const BUDGET_PROJECTION_MONTHS_MIN = 1;
export const BUDGET_PROJECTION_MONTHS_MAX = 12;

/** Límites del monto, iguales a los del backend (NUMERIC(18,3)). */
export const BUDGET_AMOUNT_MAX_DECIMALS = 2;
export const BUDGET_AMOUNT_MAX_INTEGER_DIGITS = 15;

/** Zona horaria en la que el backend decide qué mes está en curso. */
export const BUDGET_TIME_ZONE = 'America/Bogota';

/**
 * De dónde sale el tope de una categoría en un mes.
 * - `recurring`: el tope que se repite cada mes.
 * - `month`: un tope propio de ese mes (0 = pausado ese mes).
 * - `none`: sin tope; la fila aparece porque hubo gasto.
 */
export type BudgetSource = 'recurring' | 'month' | 'none';

/** Un mes del calendario; `month` va de 1 a 12. */
export interface BudgetMonth {
  year: number;
  month: number;
}

/**
 * Una categoría en el resumen del mes, en una moneda. El presupuesto es solo el límite que define el usuario:
 * las compras y las cuotas lo consumen, pero nunca lo cambian.
 */
export interface BudgetRow {
  categoryId: number;
  categoryName: string;
  /** null si el backend envía un tipo que la app no conoce. */
  categoryType: BudgetCategoryType | null;
  /** Código ISO 4217, para mostrar los montos. */
  currency: string;
  /** Id de la moneda en el catálogo, para editar o quitar el tope. */
  currencyId: number;
  /** BudgetLimit: el límite que definió el usuario; 0 sin presupuesto. */
  budgetAmount: number;
  /** BudgetConsumption: gasto del mes imputado a la categoría (gastos, cuotas por fecha límite, intereses y comisiones reconocidos). */
  spentAmount: number;
  /** BudgetRemaining: límite menos consumo; negativo si se excedió. */
  availableAmount: number;
  /** BudgetUsagePercentage: consumo sobre límite × 100 (puede pasar de 100); null sin límite. */
  percentUsed: number | null;
  /** Tope recurrente vigente en el mes, aunque el mes use uno propio. */
  recurringAmount: number | null;
  source: BudgetSource;
  /** Tope propio del mes; null si el mes usa el recurrente o no tiene tope. */
  monthAmount: number | null;
  /** BudgetOverrun: MAX(0, consumo − límite); 0 sin presupuesto. */
  overrunAmount: number;
  /** Parte del consumo que son cuotas de capital de compras con tarjeta («cuotas incluidas»). */
  installmentsSpent: number;
  /** Parte del consumo en cuotas cuyo extracto aún no cierra: programado, todavía estimado. */
  scheduledAmount: number;
  /** Parte del consumo ya reconocida: consumo menos lo programado. */
  recognizedAmount: number;
  /** Intereses proyectados de las cuotas del mes; no están en el consumo. */
  estimatedInterest: number;
  /** ProjectedBudgetConsumption: consumo más intereses estimados. */
  projectedSpent: number;
  /** ProjectedBudgetRemaining: límite menos consumo proyectado. */
  projectedAvailable: number;
  /** Cuotas con tarjeta que cuentan este mes, incluidas las compras de una sola cuota. */
  installments: BudgetInstallment[];
}

/** Una cuota de una compra con tarjeta que consume el presupuesto del mes de su fecha límite de pago. */
export interface BudgetInstallment {
  transactionId: number;
  description: string | null;
  /** Número de la cuota y total de cuotas de la compra. */
  number: number;
  installments: number;
  accountId: number;
  accountName: string;
  /** Día de la compra, `YYYY-MM-DD`. */
  purchaseDate: string;
  /** Fecha límite de pago de la cuota, `YYYY-MM-DD`: define el mes que consume. */
  dueDate: string;
  amount: number;
  /** Programada: su extracto aún no cierra, así que el monto es estimado. */
  isScheduled: boolean;
}

/** Compras de más de una cuota que cuentan en el mes, para el chip «N cuotas». */
export function installmentPurchases(row: Pick<BudgetRow, 'installments'>): BudgetInstallment[] {
  return row.installments.filter((item) => item.installments > 1);
}

/** Un gasto de una cuenta normal que cuenta en el mes de una categoría. */
export interface BudgetMovement {
  transactionId: number;
  description: string | null;
  accountName: string;
  /** Instante ISO 8601 en UTC. */
  date: string;
  amount: number;
}

/** Totales del mes en una moneda; COP y USD nunca se mezclan. */
export interface BudgetTotal {
  currency: string;
  /** Suma de los límites. */
  budget: number;
  /** Consumo de las categorías (sin lo que no tiene categoría). */
  spent: number;
  /** Límites menos consumo; negativo si se excedió. */
  available: number;
  /** Del consumo, lo que fue en cuotas con tarjeta. */
  installmentsSpent: number;
  /** Suma de lo excedido por categoría. */
  overrun: number;
  projectedSpent: number;
  projectedAvailable: number;
  /** Gasto del mes sin categoría: cuenta en el gasto mensual pero no consume presupuesto. */
  uncategorizedSpent: number;
}

export interface BudgetSummary {
  year: number;
  month: number;
  /** Un mes cerrado es de solo lectura. */
  isClosed: boolean;
  /** Mes posterior al actual: su consumo son cuotas programadas y gastos ya registrados con esa fecha. */
  isFuture: boolean;
  /** Ordenadas por moneda y luego por nombre de categoría. */
  rows: BudgetRow[];
  totals: BudgetTotal[];
}

/** Proyección de los próximos meses: un resumen por mes, en orden. */
export interface BudgetProjection {
  months: BudgetSummary[];
}

/** Categoría del usuario: nombra el tipo, marca las desactivadas y se elige al crear un tope. */
export interface BudgetCategoryOption {
  id: number;
  name: string;
  /** null para ingresos y tipos desconocidos: no admiten tope. */
  type: BudgetCategoryType | null;
  isActive: boolean;
}

/** Alcance de un tope: desde un mes en adelante o solo para ese mes. */
export type BudgetScope = 'recurring' | 'month';

/** Identifica el tope de una categoría en una moneda: el código para mostrar y el id para el backend. */
export interface BudgetKey {
  categoryId: number;
  currency: string;
  currencyId: number;
}

/** Tope a guardar: categoría, moneda (id del catálogo) y monto, para un mes y su alcance. */
export interface BudgetDraft {
  categoryId: number;
  currencyId: number;
  amount: number;
  month: BudgetMonth;
  scope: BudgetScope;
}

/**
 * Cómo va una categoría frente a su tope.
 * - `paused`: tope propio de 0 en el mes.
 * - `unbudgeted`: sin tope.
 * - `over`: gastó más que el tope.
 * - `full`: gastó exactamente el tope.
 * - `partial`: aún tiene disponible.
 */
export type BudgetUsage = 'paused' | 'unbudgeted' | 'over' | 'full' | 'partial';

export function usageOf(row: BudgetRow): BudgetUsage {
  if (row.source === 'month' && row.budgetAmount === 0) {
    return 'paused';
  }

  if (row.source === 'none' || row.budgetAmount <= 0) {
    return 'unbudgeted';
  }

  if (row.spentAmount > row.budgetAmount) {
    return 'over';
  }

  return row.spentAmount === row.budgetAmount ? 'full' : 'partial';
}

/** Porcentaje de la barra (0 a 100): llena si se pasó o si gastó sin tope. */
export function barPercent(row: BudgetRow): number {
  switch (usageOf(row)) {
    case 'paused':
      return 0;
    case 'unbudgeted':
      return row.spentAmount > 0 ? 100 : 0;
    default:
      return Math.min(100, (row.spentAmount / row.budgetAmount) * 100);
  }
}

/**
 * Porcentaje consumido real (BudgetUsagePercentage), sin tope en 100; null sin límite. Usa el del backend y, si no
 * llega, lo calcula.
 */
export function usagePercent(row: Pick<BudgetRow, 'percentUsed' | 'budgetAmount' | 'spentAmount'>): number | null {
  if (row.budgetAmount <= 0) {
    return null;
  }

  return row.percentUsed ?? (row.spentAmount / row.budgetAmount) * 100;
}

/** Porcentaje usado del total de una moneda, redondeado; null si no hay tope. */
export function totalPercent(total: BudgetTotal): number | null {
  return total.budget > 0 ? Math.round((total.spent / total.budget) * 100) : null;
}

/** Una moneda del resumen: sus totales y sus filas. */
export interface BudgetCurrencyBlock {
  currency: string;
  total: BudgetTotal;
  rows: BudgetRow[];
}

/** Agrupa el resumen por moneda, por código como el catálogo (pesos antes que dólares). */
export function blocksOf(summary: BudgetSummary): BudgetCurrencyBlock[] {
  const currencies = [
    ...new Set([...summary.totals.map((total) => total.currency), ...summary.rows.map((row) => row.currency)]),
  ];
  return currencies
    .sort((a, b) => a.localeCompare(b))
    .map((currency) => ({
      currency,
      total: summary.totals.find((total) => total.currency === currency) ?? emptyTotal(currency),
      rows: summary.rows.filter((row) => row.currency === currency),
    }));
}

/** Totales en cero de una moneda que el backend no informó. */
export function emptyTotal(currency: string): BudgetTotal {
  return {
    currency,
    budget: 0,
    spent: 0,
    available: 0,
    installmentsSpent: 0,
    overrun: 0,
    projectedSpent: 0,
    projectedAvailable: 0,
    uncategorizedSpent: 0,
  };
}

/** Indica si la categoría ya tiene tope (recurrente o propio) en esa moneda este mes. */
export function hasBudget(summary: BudgetSummary, key: Pick<BudgetKey, 'categoryId' | 'currency'>): boolean {
  return summary.rows.some(
    (row) => row.categoryId === key.categoryId && row.currency === key.currency && row.source !== 'none',
  );
}

/**
 * Meses hacia adelante que se pueden consultar, en solo lectura: alcanza para ver todas las cuotas de la
 * compra más larga que permite una tarjeta.
 */
export const BUDGET_FUTURE_MONTHS_MAX = 48;

/** Último mes que se puede consultar a partir del mes en curso. */
export function lastViewableMonth(current: BudgetMonth): BudgetMonth {
  return shiftMonth(current, BUDGET_FUTURE_MONTHS_MAX);
}

/** Mes desplazado `delta` meses (negativo hacia atrás). */
export function shiftMonth({ year, month }: BudgetMonth, delta: number): BudgetMonth {
  const index = year * 12 + (month - 1) + delta;

  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Compara dos meses: negativo si `a` es anterior, 0 si son el mismo. */
export function compareMonths(a: BudgetMonth, b: BudgetMonth): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

/** Lee un mes con la forma `YYYY-MM`; null si no la tiene. */
export function parseMonth(value: string | null): BudgetMonth | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value ?? '');
  const month = match ? Number(match[2]) : 0;

  return match && month >= 1 && month <= 12 ? { year: Number(match[1]), month } : null;
}

/** El mes como `YYYY-MM`. */
export function formatMonthKey({ year, month }: BudgetMonth): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Hoy en hora de Colombia, como `YYYY-MM-DD`. */
export function todayInBudgetZone(now: Date = new Date()): string {
  // `en-CA` formatea las fechas como `YYYY-MM-DD`.
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUDGET_TIME_ZONE }).format(now);
}

/** Mes de un día `YYYY-MM-DD`. */
export function monthOfDay(day: string): BudgetMonth {
  const [year, month] = day.split('-').map(Number);

  return { year, month };
}

/** Días que faltan para terminar el mes de `day` (`YYYY-MM-DD`), sin contar ese día. */
export function daysLeftInMonth(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return last - date;
}
