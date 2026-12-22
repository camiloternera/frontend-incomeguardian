/** `DtoExitRecurringOccurrence` del backend. */
export interface RecurringOccurrenceDto {
  id: number;
  recurringMovementId: number;
  name: string;
  type: string;
  projectionRole: string;
  isObligation: boolean;
  scheduledDate: string;
  expectedDate: string;
  expectedAmount: number | null;
  amountMode: string;
  currencyId: number;
  currency: string;
  fromAccountId: number | null;
  fromAccountName: string | null;
  toAccountId: number | null;
  toAccountName: string | null;
  categoryId: number | null;
  categoryName: string | null;
  status: string;
  isOverdue: boolean;
  isDueToday: boolean;
  daysUntil: number;
  remindFrom: string;
  snoozedUntil: string | null;
  isAdjusted: boolean;
  transactionId: number | null;
  actualAmount: number | null;
  actualDate: string | null;
  amountDifference: number | null;
  createdTransaction: boolean;
  confirmedAt: string | null;
  unlinkReason: string | null;
  note: string | null;
  ruleStatus: string;
  previousMovement?: { transactionId: number; amount: number; date: string } | null;
}

/** `DtoExitRecurringMovement` del backend. */
export interface RecurringMovementDto {
  id: number;
  name: string;
  description: string | null;
  type: string;
  fromAccountId: number | null;
  fromAccountName: string | null;
  toAccountId: number | null;
  toAccountName: string | null;
  categoryId: number | null;
  categoryName: string | null;
  currencyId: number;
  currency: string;
  expectedAmount: number | null;
  amountMode: string;
  frequency: string;
  expectedDay: number;
  expectedMonth: number | null;
  startDate: string;
  endDate: string | null;
  reminderDaysBefore: number;
  status: string;
  isObligation: boolean;
  drivesIncomeHorizon: boolean;
  projectionRole: string;
  nextDate: string | null;
  pendingCount: number;
  overdueCount: number;
  sourceTransactionId: number | null;
  createdAt: string;
  occurrences?: RecurringOccurrenceDto[] | null;
}

/** `DtoEntranceRecurringMovement`. */
export interface RecurringMovementRequestDto {
  name: string;
  description: string | null;
  type: string;
  fromAccountId: number | null;
  toAccountId: number | null;
  categoryId: number | null;
  expectedAmount: number | null;
  amountMode: string;
  frequency: string;
  expectedDay: number;
  expectedMonth: number | null;
  startDate: string;
  endDate: string | null;
  reminderDaysBefore: number;
  isObligation: boolean;
  drivesIncomeHorizon: boolean;
}

/** `DtoEntranceRecurringFromTransaction`. */
export interface RecurringFromTransactionRequestDto {
  name: string | null;
  frequency: string;
  amountMode: string;
  expectedDay: number | null;
  reminderDaysBefore: number;
  isObligation: boolean;
  drivesIncomeHorizon: boolean;
  endDate: string | null;
}

/** `DtoEntranceConfirmOccurrence`; lo omitido se toma de la ocurrencia. */
export interface ConfirmOccurrenceRequestDto {
  amount?: number;
  date?: string;
  fromAccountId?: number;
  toAccountId?: number;
  categoryId?: number;
  description?: string;
  withoutCategory?: boolean;
  createAnother?: boolean;
}

/** `DtoExitOccurrenceConfirmation`: el movimiento real solo se lee por su id. */
export interface OccurrenceConfirmationDto {
  occurrence: RecurringOccurrenceDto;
  transaction: { id: number };
  replayed: boolean;
}

/** Lo que este dominio lee de `GET /api/v1/accounts`. */
export interface RecurrenceAccountOptionDto {
  id: number;
  name: string;
  currency: string;
  isActive: boolean;
  kind?: string | null;
}

/** Lo que este dominio lee de `GET /api/v1/categories`. */
export interface RecurrenceCategoryOptionDto {
  id: number;
  name: string;
  isActive: boolean;
  /** 1 Ingreso, 2 Gasto, 3 Transferencia. */
  transactionTypeId: number;
}

/** Lo que este dominio lee de `GET /api/v1/transactions` para vincular un movimiento. */
export interface LinkCandidatePageDto {
  items: { id: number; type: string; amount: number; date: string; description?: string | null }[];
}
