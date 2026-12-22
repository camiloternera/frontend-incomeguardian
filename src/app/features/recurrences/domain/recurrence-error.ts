/**
 * Códigos de negocio que envía el backend para movimientos recurrentes, escritos tal cual los envía.
 * Comparar contra estas constantes en lugar de escribir los textos a mano.
 */
export const RecurrenceErrorCode = {
  NameInvalid: 'RECURRING_NAME_INVALID',
  DescriptionTooLong: 'RECURRING_DESCRIPTION_TOO_LONG',
  TypeInvalid: 'RECURRING_TYPE_INVALID',
  TypeLocked: 'RECURRING_TYPE_LOCKED',
  AccountsInvalid: 'RECURRING_ACCOUNTS_INVALID',
  CurrencyMismatch: 'RECURRING_CURRENCY_MISMATCH',
  AmountModeInvalid: 'RECURRING_AMOUNT_MODE_INVALID',
  AmountInvalid: 'RECURRING_AMOUNT_INVALID',
  AmountRequired: 'RECURRING_AMOUNT_REQUIRED',
  FrequencyInvalid: 'RECURRING_FREQUENCY_INVALID',
  DayInvalid: 'RECURRING_DAY_INVALID',
  DatesInvalid: 'RECURRING_DATES_INVALID',
  ReminderInvalid: 'RECURRING_REMINDER_INVALID',
  NotFound: 'RECURRING_NOT_FOUND',
  /** Eliminar una regla con historial: se sugiere pausarla o ponerle fecha de fin. */
  HasHistory: 'RECURRING_HAS_HISTORY',
  OccurrenceNotFound: 'RECURRING_OCCURRENCE_NOT_FOUND',
  OccurrenceNotPending: 'RECURRING_OCCURRENCE_NOT_PENDING',
  /** El movimiento de la ocurrencia reabierta sigue registrado: se reutiliza o se pide otro expresamente. */
  PreviousMovementExists: 'RECURRING_PREVIOUS_MOVEMENT_EXISTS',
  TransactionAlreadyLinked: 'RECURRING_TRANSACTION_ALREADY_LINKED',
  TransactionTypeMismatch: 'RECURRING_TRANSACTION_TYPE_MISMATCH',
  TransactionNotLinkable: 'RECURRING_TRANSACTION_NOT_LINKABLE',
  StatusInvalid: 'RECURRING_STATUS_INVALID',
  NoteTooLong: 'RECURRING_NOTE_TOO_LONG',
  SnoozeInvalid: 'RECURRING_SNOOZE_INVALID',
  RangeInvalid: 'RECURRING_RANGE_INVALID',
} as const;

export type RecurrenceErrorCode = (typeof RecurrenceErrorCode)[keyof typeof RecurrenceErrorCode];

const KNOWN_CODES: readonly string[] = Object.values(RecurrenceErrorCode);

/** Indica si el código recibido es uno de los que conoce este dominio. */
export function isRecurrenceErrorCode(code: string | undefined): code is RecurrenceErrorCode {
  return code !== undefined && KNOWN_CODES.includes(code);
}

/**
 * Fallo de negocio de los movimientos recurrentes, que ya trae el texto a mostrar. `code` es null cuando el backend
 * envió algo que este dominio no conoce (por ejemplo, una regla del registro de movimientos al confirmar): su mensaje
 * llega traducido por el backend.
 */
export class RecurrenceError extends Error {
  constructor(
    message: string,
    readonly code: RecurrenceErrorCode | null = null,
  ) {
    super(message);
    this.name = 'RecurrenceError';
  }
}
