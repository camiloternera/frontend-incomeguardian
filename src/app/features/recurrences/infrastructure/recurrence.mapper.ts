import {
  AMOUNT_MODES,
  AmountMode,
  FREQUENCIES,
  Frequency,
  OCCURRENCE_STATUSES,
  OccurrenceConfirmation,
  OccurrenceConfirmationDraft,
  OccurrenceStatus,
  RecurrenceType,
  RecurringFromTransactionDraft,
  RecurringMovement,
  RecurringMovementDraft,
  RecurringOccurrence,
  RuleStatus,
  isRecurrenceType,
} from '../domain/recurrence';
import {
  ConfirmOccurrenceRequestDto,
  OccurrenceConfirmationDto,
  RecurringFromTransactionRequestDto,
  RecurringMovementDto,
  RecurringMovementRequestDto,
  RecurringOccurrenceDto,
} from './recurrence.dto';

/** El backend envió un valor que la app no conoce: se trata como respuesta inválida. */
export class UnknownRecurrenceValueError extends Error {
  constructor(value: string) {
    super(`Unknown recurrence value: ${value}`);
    this.name = 'UnknownRecurrenceValueError';
  }
}

function oneOf<T extends string>(values: readonly T[], value: string): T {
  if (!values.includes(value as T)) {
    throw new UnknownRecurrenceValueError(value);
  }

  return value as T;
}

function typeOf(value: string): RecurrenceType {
  if (!isRecurrenceType(value)) {
    throw new UnknownRecurrenceValueError(value);
  }

  return value;
}

/** Solo el día (`YYYY-MM-DD`) de una fecha que puede llegar con hora. */
function day(value: string): string;
function day(value: string | null): string | null;
function day(value: string | null): string | null {
  return value === null ? null : value.slice(0, 10);
}

export function toOccurrence(dto: RecurringOccurrenceDto): RecurringOccurrence {
  return {
    id: dto.id,
    recurringMovementId: dto.recurringMovementId,
    name: dto.name,
    type: typeOf(dto.type),
    projectionRole: dto.projectionRole,
    isObligation: dto.isObligation,
    scheduledDate: day(dto.scheduledDate),
    expectedDate: day(dto.expectedDate),
    expectedAmount: dto.expectedAmount ?? null,
    amountMode: oneOf<AmountMode>(AMOUNT_MODES, dto.amountMode),
    currency: dto.currency,
    fromAccountId: dto.fromAccountId ?? null,
    fromAccountName: dto.fromAccountName ?? null,
    toAccountId: dto.toAccountId ?? null,
    toAccountName: dto.toAccountName ?? null,
    categoryId: dto.categoryId ?? null,
    categoryName: dto.categoryName ?? null,
    status: oneOf<OccurrenceStatus>(OCCURRENCE_STATUSES, dto.status),
    isOverdue: dto.isOverdue,
    isDueToday: dto.isDueToday,
    daysUntil: dto.daysUntil,
    remindFrom: day(dto.remindFrom),
    snoozedUntil: day(dto.snoozedUntil ?? null),
    isAdjusted: dto.isAdjusted,
    transactionId: dto.transactionId ?? null,
    actualAmount: dto.actualAmount ?? null,
    actualDate: day(dto.actualDate ?? null),
    amountDifference: dto.amountDifference ?? null,
    createdTransaction: dto.createdTransaction,
    confirmedAt: dto.confirmedAt ?? null,
    unlinkReason: dto.unlinkReason ?? null,
    note: dto.note ?? null,
    ruleStatus: oneOf<RuleStatus>(['active', 'paused'], dto.ruleStatus),
    previousMovement: dto.previousMovement
      ? { ...dto.previousMovement, date: day(dto.previousMovement.date) }
      : null,
  };
}

export function toRecurringMovement(dto: RecurringMovementDto): RecurringMovement {
  return {
    id: dto.id,
    name: dto.name,
    description: dto.description ?? null,
    type: typeOf(dto.type),
    fromAccountId: dto.fromAccountId ?? null,
    fromAccountName: dto.fromAccountName ?? null,
    toAccountId: dto.toAccountId ?? null,
    toAccountName: dto.toAccountName ?? null,
    categoryId: dto.categoryId ?? null,
    categoryName: dto.categoryName ?? null,
    currencyId: dto.currencyId,
    currency: dto.currency,
    expectedAmount: dto.expectedAmount ?? null,
    amountMode: oneOf<AmountMode>(AMOUNT_MODES, dto.amountMode),
    frequency: oneOf<Frequency>(FREQUENCIES, dto.frequency),
    expectedDay: dto.expectedDay,
    expectedMonth: dto.expectedMonth ?? null,
    startDate: day(dto.startDate),
    endDate: day(dto.endDate ?? null),
    reminderDaysBefore: dto.reminderDaysBefore,
    status: oneOf<RuleStatus>(['active', 'paused'], dto.status),
    isObligation: dto.isObligation,
    drivesIncomeHorizon: dto.drivesIncomeHorizon,
    projectionRole: dto.projectionRole,
    nextDate: day(dto.nextDate ?? null),
    pendingCount: dto.pendingCount,
    overdueCount: dto.overdueCount,
    sourceTransactionId: dto.sourceTransactionId ?? null,
    createdAt: dto.createdAt,
    occurrences: (dto.occurrences ?? []).map(toOccurrence),
  };
}

export function toConfirmation(dto: OccurrenceConfirmationDto): OccurrenceConfirmation {
  return {
    occurrence: toOccurrence(dto.occurrence),
    transactionId: dto.transaction.id,
    replayed: dto.replayed,
  };
}

export function toMovementRequest(draft: RecurringMovementDraft): RecurringMovementRequestDto {
  return { ...draft };
}

export function toFromTransactionRequest(
  draft: RecurringFromTransactionDraft,
): RecurringFromTransactionRequestDto {
  return { ...draft };
}

/** Mediodía en Colombia (UTC−5) del día elegido, sin depender de la zona horaria del navegador. */
function toUtcNoon(date: string): string {
  return `${date}T17:00:00.000Z`;
}

/** Solo se envía lo que la persona cambió; lo demás lo toma el backend de la ocurrencia. */
export function toConfirmRequest(
  draft: OccurrenceConfirmationDraft | null,
): ConfirmOccurrenceRequestDto | null {
  if (!draft) {
    return null;
  }

  const body: ConfirmOccurrenceRequestDto = {};

  if (draft.amount !== null) body.amount = draft.amount;
  if (draft.date !== null) body.date = toUtcNoon(draft.date);
  if (draft.fromAccountId !== null) body.fromAccountId = draft.fromAccountId;
  if (draft.toAccountId !== null) body.toAccountId = draft.toAccountId;
  if (draft.withoutCategory) {
    body.withoutCategory = true;
  } else if (draft.categoryId !== null) {
    body.categoryId = draft.categoryId;
  }
  if (draft.description !== null) body.description = draft.description;
  if (draft.createAnother) body.createAnother = true;

  return body;
}
