/** Un mes del historial: ingresos y gasto mensual, y las entradas y salidas efectivas de caja. */
export interface MonthFlow {
  year: number;
  /** Mes de 1 a 12. */
  month: number;
  income: number;
  /** Gasto mensual del mes (cuotas por fecha límite de pago). */
  spent: number;
  /** Entradas efectivas a las cuentas operativas: ingresos, retiros del colchón y avances. */
  inflow: number;
  /** Salidas efectivas: gastos directos, pagos de tarjeta y traslados al colchón. */
  outflow: number;
}

/** Tipo de categoría que suma al gasto del mes. */
export type SpendingCategoryType = 'expense' | 'transfer';

/** Lo gastado en una categoría durante el mes. */
export interface CategorySpent {
  /** `null` agrupa los gastos sin categoría ("Sin categorizar"). */
  categoryId: number | null;
  name: string;
  type: SpendingCategoryType;
  spent: number;
}

/** Hasta dónde mira el comprometido. */
export type HorizonType = 'EndOfMonth' | 'NextIncome' | 'Next30Days' | 'CustomDate';

export const HORIZON_TYPES: readonly HorizonType[] = ['EndOfMonth', 'NextIncome', 'Next30Days', 'CustomDate'];

/** El horizonte pedido al backend; sin él se usa la preferencia guardada del usuario. */
export interface HorizonRequest {
  type: HorizonType;
  /** Último día incluido; solo con `CustomDate`. */
  endDate?: string;
}

/** El horizonte que aplicó el backend, con el período exacto. */
export interface SummaryHorizon {
  type: HorizonType;
  /** Lo pedido: difiere de `type` cuando `NextIncome` no tiene día de ingreso y cae a fin de mes. */
  requestedType: HorizonType;
  /** Hoy, fecha ISO. */
  startDate: string;
  /** Último día incluido, fecha ISO. */
  endDate: string;
  isFallback: boolean;
  expectedIncomeDay: number | null;
  nextIncomeDate: string | null;
  /** Fase 10: de dónde sale la próxima fecha de ingreso; null si no hay. */
  nextIncomeSource: NextIncomeSource | null;
  /**
   * Fase 10.1: fecha esperada del ingreso sin confirmar que detiene «hasta mi próximo ingreso» en hoy; null si no lo
   * detiene ninguno.
   */
  awaitedIncomeDate: string | null;
  /** Fase 10.1: hasta qué día mira `dueAfterHorizon` cuando el horizonte está detenido. */
  lookAheadEndDate: string | null;
  /** Fase 10: ingresos recurrentes del horizonte con fecha hoy o anterior que siguen pendientes (no son plata recibida). */
  pendingIncomes: PendingIncome[];
}

/** Un ingreso recurrente marcado para el horizonte, o el día de ingreso configurado. */
export type NextIncomeSource = 'recurring' | 'expectedIncomeDay';

/** Fase 10: un ingreso recurrente esperado que todavía no se confirma. */
export interface PendingIncome {
  occurrenceId: number;
  name: string;
  expectedDate: string;
  /** null si es variable. */
  amount: number | null;
  currency: string;
  /** La fecha esperada ya pasó (no solo es hoy). */
  isOverdue: boolean;
}

/**
 * Fase 10: proyección de las ocurrencias recurrentes pendientes del horizonte, calculada por el backend. Es informativa:
 * nada de esto es dinero recibido ni gastado, y no cambia el comprometido ni el disponible.
 */
export interface RecurringProjection {
  expectedIncome: number;
  expectedIncomeCount: number;
  overdueIncome: number;
  overdueIncomeCount: number;
  knownObligations: number;
  knownObligationCount: number;
  expectedExpenses: number;
  expectedExpenseCount: number;
  /** Ocurrencias variables sin valor esperado: no suman. */
  unknownAmountCount: number;
  /** Pagos y cargos de tarjeta que no se cuentan para no duplicar el extracto. */
  excludedCount: number;
  /** Disponible − obligaciones conocidas. */
  availableAfterObligations: number | null;
  /** Disponible − obligaciones conocidas − gastos esperados. */
  availableAfterExpected: number | null;
}

/** Desglose del gasto mensual. El interés estimado no suma al total. */
export interface ExpenseBreakdown {
  direct: number;
  installmentPrincipal: number;
  interest: number;
  fees: number;
  taxes: number;
  total: number;
  estimatedInterest: number;
}

/** Un extracto de tarjeta pendiente dentro del horizonte. */
export interface PendingObligation {
  accountId: number;
  accountName: string;
  statementYear: number;
  statementMonth: number;
  dueDate: string;
  /** Lo que falta pagar, ya descontados los pagos parciales. */
  amount: number;
  /** Parte de `amount` que es interés estimado: proyectado (sin corte) o pendiente de confirmar con el extracto. */
  estimatedInterest: number;
  isOverdue: boolean;
}

/** Flujo de caja del mes de las cuentas operativas. */
export interface CashFlowSummary {
  income: number;
  expenses: number;
  cardPayments: number;
  toCushion: number;
  fromCushion: number;
  cardAdvances: number;
  /** Fase 09: GMF confirmado (salida de caja). */
  taxes: number;
  /** Fase 09: reintegros del GMF recibidos (entrada de caja, no ingreso). */
  taxRefunds: number;
  inflow: number;
  outflow: number;
  net: number;
}

/**
 * Cifras de una moneda, tal como las calcula el backend. El frontend no recalcula ninguna: solo las presenta.
 * Ingresos, gastos y balances son del mes pedido; saldo, colchón, deuda, comprometido y disponible son de hoy.
 */
export interface CurrencyMonth {
  /** Código ISO de la moneda de las cuentas, por ejemplo `COP`. */
  currency: string;
  /** Ingresos del mes. */
  income: number;
  /** Cuántos movimientos de ingreso componen ese ingreso. */
  incomePayments: number;
  /** Gasto mensual: gastos directos + cuotas que vencen en el mes + intereses, comisiones e impuestos confirmados. */
  spent: number;
  /** Ingresos − gasto mensual. */
  balance: number;
  /** Gasto económico: compras con tarjeta completas en su fecha + gastos directos + costos financieros confirmados. */
  economicExpenses: number;
  /** Ingresos − gasto económico. */
  economicResult: number;
  /** Saldo de las cuentas operativas activas (sin colchón ni tarjetas). */
  operatingCash: number;
  cushionBalance: number;
  totalDebt: number;
  /** Parte de la deuda que es interés de extractos ya cortados sin confirmar (estimación). */
  totalDebtEstimated: number;
  /** Obligaciones pendientes dentro del horizonte, vencidas incluidas. */
  committed: number;
  /** Parte del comprometido que es interés estimado: de cortes futuros y de extractos cortados sin confirmar. */
  committedEstimated: number;
  voluntaryReserves: number;
  /** Saldo operativo − comprometido − reservas voluntarias. Puede ser negativo. */
  availableToSpend: number;
  /** El disponible depende de obligaciones con interés estimado (sin confirmar con el banco). */
  availableIsEstimated: boolean;
  /**
   * Fase 07: compras financiadas en esta moneda con tasa desconocida y cuotas sin confirmar. Sus intereses no están
   * proyectados: comprometido, disponible y deuda futura no incluyen ese costo. 0 si todo está proyectado.
   */
  incompleteProjections: number;
  /**
   * Fase 10.1: con el horizonte detenido por un ingreso sin confirmar, lo que vence después de hoy y antes del siguiente
   * ingreso. No está en `committed` ni descontado del disponible; null si el horizonte no está detenido.
   */
  dueAfterHorizon: number | null;
  breakdown: ExpenseBreakdown;
  obligations: PendingObligation[];
  flow: CashFlowSummary;
  /** Hasta 6 meses, incluido el pedido, del más antiguo al más reciente. */
  history: MonthFlow[];
  /** Gasto mensual por categoría, de mayor a menor; suma exactamente `spent`. */
  categories: CategorySpent[];
  /** Fase 10: proyección de los recurrentes pendientes del horizonte; null si no hay ocurrencias. */
  recurring: RecurringProjection | null;
}

/** Resumen del mes: una entrada por moneda con movimientos, saldos o deudas. */
export interface MonthSummary {
  year: number;
  month: number;
  /** Hoy en la zona del backend; `null` si el backend no lo envió. */
  today: string | null;
  horizon: SummaryHorizon | null;
  currencies: CurrencyMonth[];
  /**
   * Ingresos y gastos del mes sin categoría. Cuentan igual en todas las cifras; solo se agrupan
   * como «Sin categorizar» para que la persona los ordene.
   */
  uncategorized: number;
}

/** Componente del gasto mensual al que pertenece un ítem del detalle. */
export type ExpenseComponent = 'direct' | 'installmentPrincipal' | 'interest' | 'fee' | 'tax';

/** Un movimiento o cuota que compone el gasto mensual. */
export interface MonthlyExpenseItem {
  component: ExpenseComponent;
  /** null en el interés confirmado de un extracto que no está distribuido entre compras. */
  transactionId: number | null;
  installmentNumber: number | null;
  installmentCount: number;
  /** Fecha del movimiento original (ISO con hora). */
  date: string;
  /** Día en que cuenta en el gasto mensual: el de la compra directa o la fecha límite de la cuota. */
  recognitionDate: string;
  description: string | null;
  categoryId: number | null;
  categoryName: string;
  accountName: string;
  amount: number;
  isEstimated: boolean;
}

/** Detalle del gasto mensual de una moneda. */
export interface MonthlyExpenseDetail {
  currency: string;
  breakdown: ExpenseBreakdown;
  items: MonthlyExpenseItem[];
}

/** Año y mes, con el mes de 1 a 12. */
export interface SummaryMonth {
  year: number;
  month: number;
}

/** Desfase de la hora de Colombia (UTC−5, sin horario de verano), en milisegundos. */
const COLOMBIA_OFFSET_MS = -5 * 60 * 60 * 1000;

/** Fecha ISO (`yyyy-mm-dd`) de hoy en la hora de Colombia, que es la que usa el backend para el mes. */
export function todayInDashboardZone(now: Date = new Date()): string {
  return new Date(now.getTime() + COLOMBIA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Año y mes de una fecha ISO. */
export function monthOfDay(date: string): SummaryMonth {
  const [year, month] = date.split('-').map(Number);

  return { year, month };
}

/** Clave `yyyy-MM` de un mes. */
export function monthKey({ year, month }: SummaryMonth): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}
