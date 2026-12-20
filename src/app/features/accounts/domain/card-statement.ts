import { CardMonth } from './credit-card-calendar';

/**
 * Estado de un extracto: su ciclo aún no empieza (`upcoming`), está en curso y no corta (`open`),
 * cortó sin abonos (`due`), con abonos parciales (`partial`), pagado (`paid`, también un ciclo en curso
 * con cargos ya cubiertos) o vencido con saldo (`overdue`).
 */
export const STATEMENT_STATUSES = ['upcoming', 'open', 'due', 'partial', 'paid', 'overdue'] as const;
export type StatementStatus = (typeof STATEMENT_STATUSES)[number];

/** Indica si el valor recibido es un estado de extracto conocido. */
export function isStatementStatus(value: unknown): value is StatementStatus {
  return typeof value === 'string' && (STATEMENT_STATUSES as readonly string[]).includes(value);
}

/** Qué cobra una línea del extracto: la cuota de una compra, la de un avance o la comisión de un avance. */
export const STATEMENT_ITEM_KINDS = ['purchase', 'advance', 'fee'] as const;
export type StatementItemKind = (typeof STATEMENT_ITEM_KINDS)[number];

/** Clase de la línea; lo que no se reconoce se trata como compra. */
export function toStatementItemKind(value: unknown): StatementItemKind {
  return typeof value === 'string' && (STATEMENT_ITEM_KINDS as readonly string[]).includes(value)
    ? (value as StatementItemKind)
    : 'purchase';
}

/**
 * Estado del interés de una cuota o de un extracto. El interés que calcula IncomeGuardian es una estimación
 * (`projected` mientras el extracto no corta, `pendingConfirmation` cuando ya cortó); solo el valor que el usuario
 * confirma con el extracto del banco es `confirmed`. La fecha de corte nunca confirma un interés.
 */
export const INTEREST_STATUSES = ['projected', 'pendingConfirmation', 'confirmed'] as const;
export type InterestStatus = (typeof INTEREST_STATUSES)[number];

/** Estado del interés; lo que no se reconoce se trata como proyectado (estimación), nunca como confirmado. */
export function toInterestStatus(value: unknown): InterestStatus {
  return typeof value === 'string' && (INTEREST_STATUSES as readonly string[]).includes(value)
    ? (value as InterestStatus)
    : 'projected';
}

/** Una cuota que cobra el extracto: de una compra, de un avance o su comisión. Las de una sola cuota también aparecen. */
export interface StatementItem {
  transactionId: number;
  kind: StatementItemKind;
  description: string | null;
  categoryName: string | null;
  /** Día de la compra, `YYYY-MM-DD`. */
  purchaseDate: string;
  /** Número de la cuota y total de cuotas de la compra. */
  number: number;
  installments: number;
  principal: number;
  /** Interés PROYECTADO por IncomeGuardian (estimación original). */
  interest: number;
  /** Capital más interés proyectado. */
  amount: number;
  /** La cuota, para confirmar su interés; 0 si el backend no la informa. */
  installmentId: number;
  /** Fecha límite de la cuota, `YYYY-MM-DD`; null si el backend no la informa. */
  dueDate: string | null;
  /** Interés facturado confirmado por el usuario; null si no se conoce, 0 si el banco no cobró. */
  billedInterest: number | null;
  /** Facturado menos proyectado; null sin confirmar. */
  interestDifference: number | null;
  interestStatus: InterestStatus;
  /** La cuota no tiene confirmación propia pero el total del extracto sí: su interés va en «no distribuido». */
  coveredByStatement: boolean;
  /** Valor vigente: capital más el interés facturado o, sin confirmar, el proyectado (sin interés si lo cubre el total). */
  total: number;
}

/** Conciliación de intereses del extracto, tal cual la calcula el backend. */
export interface StatementInterest {
  status: InterestStatus;
  /** Suma de los intereses proyectados. */
  projected: number;
  /** Interés confirmado: el total del extracto si existe; si no, la suma por cuota. */
  confirmed: number;
  /** Interés que todavía es estimación. */
  estimated: number;
  /** Suma de los intereses confirmados por cuota. */
  individuallyConfirmed: number;
  /** Interés total del extracto confirmado; null si no se registró. */
  statementBilledInterest: number | null;
  /** Parte del total del extracto sin distribuir entre compras. */
  unallocated: number;
  /** Confirmado menos proyectado de lo confirmado; null si nada está confirmado. */
  difference: number | null;
  /** Instante ISO 8601 en UTC; null sin total del extracto. */
  statementConfirmedAt: string | null;
}

/** Un pago a la tarjeta abonado (del todo o en parte) a este extracto. */
export interface StatementPayment {
  transactionId: number;
  /** Instante ISO 8601 en UTC. */
  date: string;
  fromAccountId: number;
  fromAccountName: string;
  /** Monto completo del pago; puede abonarse a varios extractos. */
  paymentAmount: number;
  /** Parte del pago abonada a este extracto. */
  appliedAmount: number;
}

/** Extracto mensual de una tarjeta. */
export interface CardStatement {
  accountId: number;
  /** Mes de corte. */
  month: CardMonth;
  statementDay: number;
  /** Ciclo del extracto, ambos días incluidos (`YYYY-MM-DD`). */
  periodStart: string;
  periodEnd: string;
  paymentDueDate: string;
  /** openingDebt más las cuotas, con el interés confirmado y, donde no lo hay, el proyectado (ver `isEstimated`). */
  total: number;
  /** Lo abonado a este extracto. */
  paymentsTotal: number;
  /** Lo que falta por pagar, nunca negativo. */
  balanceDue: number;
  status: StatementStatus;
  /** "Saldo anterior": la deuda inicial, solo en el primer extracto tras la apertura; 0 en los demás. */
  openingDebt: number;
  items: StatementItem[];
  payments: StatementPayment[];
  /** Extractos vecinos; null si no hay más en esa dirección. */
  previous: CardMonth | null;
  next: CardMonth | null;
  interest: StatementInterest;
  /** Capital de las cuotas (sin comisiones). */
  principal: number;
  /** Comisiones facturadas. */
  fees: number;
  /** Total con los intereses proyectados originales. */
  projectedTotal: number;
  /** Total confirmado; null mientras haya intereses estimados. */
  confirmedTotal: number | null;
  /** `total` y `balanceDue` dependen de intereses estimados. */
  isEstimated: boolean;
  /** El extracto ya cortó y sus meses están abiertos: se puede confirmar o corregir el interés. */
  canConfirmInterest: boolean;
}

/**
 * Indica si al extracto todavía le falta un pago. Un extracto cuyo ciclo aún no empieza no se paga:
 * sus cuotas se cobran más adelante.
 */
export function canPayStatement(statement: Pick<CardStatement, 'balanceDue' | 'status'>): boolean {
  return statement.status !== 'upcoming' && statement.balanceDue > 0;
}

/** Cuántos decimales admite el backend en un interés facturado. */
export const BILLED_INTEREST_DECIMALS = 3;

/** Indica si el valor sirve como interés facturado: 0 o mayor, con máximo 3 decimales. */
export function isValidBilledInterest(value: number | null): value is number {
  if (value === null || !Number.isFinite(value) || value < 0) {
    return false;
  }

  return Math.abs(Math.round(value * 10 ** BILLED_INTEREST_DECIMALS) - value * 10 ** BILLED_INTEREST_DECIMALS) < 1e-6;
}

/** Indica si la línea es una cuota cuyo interés se puede confirmar (tiene id y no es una comisión). */
export function canConfirmItemInterest(item: Pick<StatementItem, 'installmentId' | 'kind'>): boolean {
  return item.installmentId > 0 && item.kind !== 'fee';
}
