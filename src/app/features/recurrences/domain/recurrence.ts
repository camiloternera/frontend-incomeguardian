/**
 * Movimientos recurrentes (fase 10). Una regla genera ocurrencias (movimientos previstos) que nunca cambian saldos: solo
 * confirmar una ocurrencia crea el movimiento real. Omitirla o cancelarla no tiene efecto financiero, y posponerla solo
 * oculta el recordatorio (la fecha esperada no cambia). Vencidas, diferencias y proyecciones las calcula el backend.
 */

export type RecurrenceType = 'income' | 'expense' | 'transfer';
export const RECURRENCE_TYPES: readonly RecurrenceType[] = ['income', 'expense', 'transfer'];

/** `fixed` siempre el mismo valor; `estimated` un valor aproximado; `variable` sin valor esperado. */
export type AmountMode = 'fixed' | 'estimated' | 'variable';
export const AMOUNT_MODES: readonly AmountMode[] = ['fixed', 'estimated', 'variable'];

/** Semanal (día 1–7, lunes a domingo), quincenal (día d y d+15), mensual (1–31) o anual (mes y día). */
export type Frequency = 'weekly' | 'biweekly' | 'monthly' | 'annual';
export const FREQUENCIES: readonly Frequency[] = ['weekly', 'biweekly', 'monthly', 'annual'];

export type RuleStatus = 'active' | 'paused';

export type OccurrenceStatus = 'pending' | 'confirmed' | 'skipped' | 'cancelled';
export const OCCURRENCE_STATUSES: readonly OccurrenceStatus[] = [
  'pending',
  'confirmed',
  'skipped',
  'cancelled',
];

/** Estados que la persona puede fijar a mano: ninguno tiene efecto financiero. */
export type ManualOccurrenceStatus = 'skipped' | 'cancelled' | 'pending';

/**
 * Cómo entra la regla en la proyección, según el backend: `income`, `expectedExpense`, `obligation`, `cardCharge`,
 * `cardPayment`, `savings` o `internalTransfer`. Se conserva tal cual llega.
 */
export type ProjectionRole = string;

/** Límites del backend, para que el formulario no deje escribir de más. */
export const RECURRING_NAME_MAX_LENGTH = 80;
export const RECURRING_DESCRIPTION_MAX_LENGTH = 500;
export const RECURRING_NOTE_MAX_LENGTH = 200;
export const RECURRING_REMINDER_MAX_DAYS = 60;
/** Días hacia adelante de la vista de próximos. */
export const UPCOMING_DAYS = 30;

export interface RecurringOccurrence {
  id: number;
  recurringMovementId: number;
  name: string;
  type: RecurrenceType;
  projectionRole: ProjectionRole;
  isObligation: boolean;
  /** Fecha calculada por la regla (`YYYY-MM-DD`). */
  scheduledDate: string;
  /** Fecha financiera esperada; puede ajustarse solo en esta ocurrencia. */
  expectedDate: string;
  /** null en una regla variable. */
  expectedAmount: number | null;
  amountMode: AmountMode;
  currency: string;
  fromAccountId: number | null;
  fromAccountName: string | null;
  toAccountId: number | null;
  toAccountName: string | null;
  categoryId: number | null;
  categoryName: string | null;
  status: OccurrenceStatus;
  isOverdue: boolean;
  isDueToday: boolean;
  /** Días hasta la fecha esperada (negativo si ya pasó). */
  daysUntil: number;
  remindFrom: string;
  snoozedUntil: string | null;
  isAdjusted: boolean;
  transactionId: number | null;
  actualAmount: number | null;
  actualDate: string | null;
  /** Valor real − valor esperado, calculado por el backend. */
  amountDifference: number | null;
  createdTransaction: boolean;
  confirmedAt: string | null;
  /** `transactionDeleted`, `transactionTypeChanged` o `unlinked`. */
  unlinkReason: string | null;
  note: string | null;
  ruleStatus: RuleStatus;
  /** Pendiente reabierta: el movimiento real que tenía y que sigue registrado. */
  previousMovement: PreviousMovement | null;
}

/** Movimiento real que se conservó al desvincular una ocurrencia. */
export interface PreviousMovement {
  transactionId: number;
  amount: number;
  /** `YYYY-MM-DD`. */
  date: string;
}

export interface RecurringMovement {
  id: number;
  name: string;
  description: string | null;
  type: RecurrenceType;
  fromAccountId: number | null;
  fromAccountName: string | null;
  toAccountId: number | null;
  toAccountName: string | null;
  categoryId: number | null;
  categoryName: string | null;
  currencyId: number;
  currency: string;
  expectedAmount: number | null;
  amountMode: AmountMode;
  frequency: Frequency;
  expectedDay: number;
  expectedMonth: number | null;
  startDate: string;
  endDate: string | null;
  reminderDaysBefore: number;
  status: RuleStatus;
  isObligation: boolean;
  drivesIncomeHorizon: boolean;
  projectionRole: ProjectionRole;
  /** Próxima fecha pendiente (la más antigua, aunque esté vencida); null si no hay. */
  nextDate: string | null;
  pendingCount: number;
  overdueCount: number;
  sourceTransactionId: number | null;
  createdAt: string;
  /** Historial de ocurrencias; solo llega en el detalle. */
  occurrences: RecurringOccurrence[];
}

/** Datos para crear o modificar una regla. */
export interface RecurringMovementDraft {
  name: string;
  description: string | null;
  type: RecurrenceType;
  fromAccountId: number | null;
  toAccountId: number | null;
  categoryId: number | null;
  expectedAmount: number | null;
  amountMode: AmountMode;
  frequency: Frequency;
  expectedDay: number;
  expectedMonth: number | null;
  startDate: string;
  endDate: string | null;
  reminderDaysBefore: number;
  isObligation: boolean;
  drivesIncomeHorizon: boolean;
}

/** Convertir un movimiento existente en recurrente: lo demás se toma del movimiento. */
export interface RecurringFromTransactionDraft {
  name: string | null;
  frequency: Frequency;
  amountMode: AmountMode;
  expectedDay: number | null;
  reminderDaysBefore: number;
  isObligation: boolean;
  drivesIncomeHorizon: boolean;
  endDate: string | null;
}

/** Lo que se puede cambiar antes de confirmar; lo que no se envía lo toma el backend de la ocurrencia. */
export interface OccurrenceConfirmationDraft {
  amount: number | null;
  /** `YYYY-MM-DD`. */
  date: string | null;
  fromAccountId: number | null;
  toAccountId: number | null;
  categoryId: number | null;
  description: string | null;
  withoutCategory: boolean;
  /** La persona decidió registrar otro movimiento aunque el anterior de la ocurrencia siga existiendo. */
  createAnother?: boolean;
}

export interface OccurrenceConfirmation {
  occurrence: RecurringOccurrence;
  transactionId: number;
  /** Ya estaba confirmada: se devolvió el mismo movimiento sin crear otro. */
  replayed: boolean;
}

export interface OccurrenceAdjustment {
  expectedDate: string | null;
  expectedAmount: number | null;
  note: string | null;
}

export interface OccurrenceQuery {
  from?: string;
  to?: string;
  status?: OccurrenceStatus | 'overdue';
  recurringMovementId?: number;
  accountId?: number;
  days?: number;
}

/** Una cuenta que se puede elegir en una regla; vive aquí porque un dominio no importa de otro. */
export interface RecurrenceAccountOption {
  id: number;
  name: string;
  currency: string;
  isActive: boolean;
  isCreditCard: boolean;
}

export interface RecurrenceCategoryOption {
  id: number;
  name: string;
  type: RecurrenceType | null;
  isActive: boolean;
}

/** Un movimiento ya registrado que se puede vincular a una ocurrencia en lugar de confirmarla. */
export interface LinkCandidate {
  id: number;
  type: RecurrenceType | null;
  amount: number;
  /** `YYYY-MM-DD` en hora de Colombia. */
  date: string;
  description: string | null;
}

/** Días alrededor de la fecha esperada en que se buscan movimientos para vincular. */
export const LINK_WINDOW_DAYS = 15;

/** Qué cuentas pide cada tipo: origen para gasto, destino para ingreso y ambas para una transferencia. */
export function accountsOf(type: RecurrenceType): { from: boolean; to: boolean } {
  return { from: type !== 'income', to: type !== 'expense' };
}

/** La marca de obligación aplica a gastos y transferencias; la del horizonte, solo a ingresos. */
export function flagsOf(type: RecurrenceType): { obligation: boolean; horizon: boolean } {
  return { obligation: type !== 'income', horizon: type === 'income' };
}

/** Días que acepta el campo «día esperado» según la frecuencia. */
export function dayRange(frequency: Frequency): { min: number; max: number } {
  return frequency === 'weekly' ? { min: 1, max: 7 } : { min: 1, max: 31 };
}

/** Desfase de la hora de Colombia (UTC−5, sin horario de verano), en milisegundos. */
const COLOMBIA_OFFSET_MS = -5 * 60 * 60 * 1000;

/** Hoy en Colombia (`YYYY-MM-DD`), la zona que usa el backend. */
export function todayInColombia(now: Date = new Date()): string {
  return new Date(now.getTime() + COLOMBIA_OFFSET_MS).toISOString().slice(0, 10);
}

/** Suma días a una fecha `YYYY-MM-DD`. */
export function plusDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);

  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}

export function isRecurrenceType(value: unknown): value is RecurrenceType {
  return RECURRENCE_TYPES.includes(value as RecurrenceType);
}
