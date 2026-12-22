/**
 * Códigos de negocio que envía el backend para cuentas, escritos tal cual los envía.
 * Comparar contra estas constantes en lugar de escribir los textos a mano.
 */
export const AccountErrorCode = {
  NameRequired: 'ACCOUNT_NAME_REQUIRED',
  NameMaxLength: 'ACCOUNT_NAME_MAX_LENGTH',
  /** Cambiar el nombre de una cuenta que ya tiene movimientos. */
  NameLocked: 'ACCOUNT_NAME_LOCKED',
  NotFound: 'ACCOUNT_NOT_FOUND',
  CurrencyRequired: 'ACCOUNT_CURRENCY_REQUIRED',
  CurrencyInvalid: 'ACCOUNT_CURRENCY_INVALID',
  CurrencyLocked: 'ACCOUNT_CURRENCY_LOCKED',
  OpeningDateRequired: 'ACCOUNT_OPENING_DATE_REQUIRED',
  OpeningDateFuture: 'ACCOUNT_OPENING_DATE_FUTURE',
  /** Cambiar saldo inicial o moneda cuando ya hay meses cerrados desde la apertura. */
  LockedByClosedPeriod: 'ACCOUNT_LOCKED_BY_CLOSED_PERIOD',
  KindInvalid: 'ACCOUNT_KIND_INVALID',
  /** Cambiar el tipo de una cuenta que ya tiene movimientos. */
  KindLocked: 'ACCOUNT_KIND_LOCKED',
  StatementDayRequired: 'ACCOUNT_STATEMENT_DAY_REQUIRED',
  StatementDayInvalid: 'ACCOUNT_STATEMENT_DAY_INVALID',
  PaymentDayRequired: 'ACCOUNT_PAYMENT_DAY_REQUIRED',
  PaymentDayInvalid: 'ACCOUNT_PAYMENT_DAY_INVALID',
  CreditLimitInvalid: 'ACCOUNT_CREDIT_LIMIT_INVALID',
  /** Una tarjeta con deuda inicial positiva: la deuda va en negativo. */
  CardInitialBalancePositive: 'CREDIT_CARD_INITIAL_BALANCE_POSITIVE',
  /** Pedir el extracto de una cuenta que no es tarjeta. */
  NotCreditCard: 'ACCOUNT_NOT_CREDIT_CARD',
  /** Marcar una tarjeta de crédito como cuenta del colchón. */
  CushionCreditCard: 'ACCOUNT_CUSHION_CREDIT_CARD',
  /** Confirmar el interés de una cuota que no existe en la tarjeta. */
  InstallmentNotFound: 'CARD_INSTALLMENT_NOT_FOUND',
  /** Interés facturado negativo o con más de 3 decimales. */
  InterestAmountInvalid: 'CARD_INTEREST_AMOUNT_INVALID',
  /** El extracto aún no corta: su interés todavía no se puede confirmar. */
  InterestNotBilledYet: 'CARD_INTEREST_NOT_BILLED_YET',
  /** El total del extracto quedaría por debajo de lo ya confirmado por cuota. */
  StatementInterestBelowConfirmed: 'CARD_STATEMENT_INTEREST_BELOW_CONFIRMED',
  /** El mes de corte o de vencimiento está cerrado. */
  PeriodClosed: 'PERIOD_CLOSED',
  /** Fase 07: financiación de la tarjeta. */
  CardInterestRateInvalid: 'CARD_INTEREST_RATE_INVALID',
  CardInterestRateNotFound: 'CARD_INTEREST_RATE_NOT_FOUND',
  /** La tasa se cruza con otra ya registrada. */
  CardInterestRateOverlap: 'CARD_INTEREST_RATE_OVERLAP',
  CardReferenceRateNotFound: 'CARD_REFERENCE_RATE_NOT_FOUND',
  AmortizationMethodInvalid: 'TRANSACTION_AMORTIZATION_METHOD_INVALID',
  RateKindInvalid: 'TRANSACTION_RATE_KIND_INVALID',
  InterestRateRequired: 'TRANSACTION_INTEREST_RATE_REQUIRED',
  RateKindMismatch: 'TRANSACTION_RATE_KIND_MISMATCH',
  RateTypeInvalid: 'TRANSACTION_RATE_TYPE_INVALID',
  PreexistingDebtInvalid: 'PREEXISTING_DEBT_INVALID',
  /** Intereses facturados en una deuda que no está dentro del saldo inicial. */
  PreexistingDebtBilledInterestNotIncluded: 'PREEXISTING_DEBT_BILLED_INTEREST_NOT_INCLUDED',
  PreexistingDebtNotFound: 'PREEXISTING_DEBT_NOT_FOUND',
  /** Lo detallado superaría la deuda del saldo inicial. */
  PreexistingDebtExceedsOpeningBalance: 'PREEXISTING_DEBT_EXCEEDS_OPENING_BALANCE',
  PreexistingDebtManagedByCard: 'PREEXISTING_DEBT_MANAGED_BY_CARD',
  /** El saldo inicial quedaría por debajo de las deudas preexistentes detalladas. */
  OpeningBalanceBelowDetailedDebt: 'ACCOUNT_OPENING_BALANCE_BELOW_DETAILED_DEBT',
  PrepaymentInvalid: 'PREPAYMENT_INVALID',
  PrepaymentPaymentRequired: 'PREPAYMENT_PAYMENT_REQUIRED',
  PrepaymentScheduleInvalid: 'PREPAYMENT_SCHEDULE_INVALID',
  PrepaymentPaymentNotFound: 'PREPAYMENT_PAYMENT_NOT_FOUND',
  PrepaymentNoFutureInstallments: 'PREPAYMENT_NO_FUTURE_INSTALLMENTS',
  /** El pago elegido no alcanza para el abono. */
  PrepaymentPaymentInsufficient: 'PREPAYMENT_PAYMENT_INSUFFICIENT',
  /** Parte del pago elegido cubre un extracto que quedaría sin pagar. */
  PrepaymentPaymentCoversStatement: 'PREPAYMENT_PAYMENT_COVERS_STATEMENT',
  PrepaymentScheduleNotPending: 'PREPAYMENT_SCHEDULE_NOT_PENDING',
  TransactionHasPrepayments: 'TRANSACTION_HAS_PREPAYMENTS',
  TransactionStatementReconciled: 'TRANSACTION_STATEMENT_RECONCILED',
  /** Fase 08: entidades y productos financieros. */
  InstitutionNotFound: 'FINANCIAL_INSTITUTION_NOT_FOUND',
  InstitutionNameRequired: 'FINANCIAL_INSTITUTION_NAME_REQUIRED',
  InstitutionNameMaxLength: 'FINANCIAL_INSTITUTION_NAME_MAX_LENGTH',
  InstitutionKindInvalid: 'FINANCIAL_INSTITUTION_KIND_INVALID',
  /** Ya existe una entidad (global o propia) con ese nombre: se elige de la lista. */
  InstitutionAlreadyExists: 'FINANCIAL_INSTITUTION_ALREADY_EXISTS',
  ProductInvalid: 'ACCOUNT_PRODUCT_INVALID',
  /** `creditCard` solo en tarjetas y el resto solo en cuentas normales. */
  ProductKindMismatch: 'ACCOUNT_PRODUCT_KIND_MISMATCH',
  /** Un depósito de bajo monto debe estar en COP. */
  ProductCurrencyInvalid: 'ACCOUNT_PRODUCT_CURRENCY_INVALID',
  ProductChangeDateInvalid: 'ACCOUNT_PRODUCT_CHANGE_DATE_INVALID',
  ProductUnchanged: 'ACCOUNT_PRODUCT_UNCHANGED',
  /** Fase 08: depósitos de bajo monto. */
  LowAmountNotApplicable: 'LOW_AMOUNT_NOT_APPLICABLE',
  LowAmountBaselineInvalid: 'LOW_AMOUNT_BASELINE_INVALID',
  LowAmountBaselineNotFound: 'LOW_AMOUNT_BASELINE_NOT_FOUND',
  LowAmountExemptionInvalid: 'LOW_AMOUNT_EXEMPTION_INVALID',
  LowAmountExemptionNotApplicable: 'LOW_AMOUNT_EXEMPTION_NOT_APPLICABLE',
  /** Fase 09: GMF, titulares, tratamientos y conciliación. */
  GmfStatusInvalid: 'GMF_STATUS_INVALID',
  GmfAmountInvalid: 'GMF_AMOUNT_INVALID',
  GmfNotApplicable: 'GMF_NOT_APPLICABLE',
  GmfChargeHasRefunds: 'GMF_CHARGE_HAS_REFUNDS',
  GmfChargeAccountMismatch: 'GMF_CHARGE_ACCOUNT_MISMATCH',
  GmfChargeNotFound: 'GMF_CHARGE_NOT_FOUND',
  GmfChargeHasSource: 'GMF_CHARGE_HAS_SOURCE',
  GmfRefundExceedsCharge: 'GMF_REFUND_EXCEEDS_CHARGE',
  GmfRefundNotFound: 'GMF_REFUND_NOT_FOUND',
  GmfNoteTooLong: 'GMF_NOTE_TOO_LONG',
  GmfHolderNameInvalid: 'GMF_HOLDER_NAME_INVALID',
  GmfHolderKindInvalid: 'GMF_HOLDER_KIND_INVALID',
  GmfHolderAlreadyExists: 'GMF_HOLDER_ALREADY_EXISTS',
  GmfHolderSelfExists: 'GMF_HOLDER_SELF_EXISTS',
  GmfHolderNotFound: 'GMF_HOLDER_NOT_FOUND',
  GmfHolderInUse: 'GMF_HOLDER_IN_USE',
  GmfTreatmentInvalid: 'GMF_TREATMENT_INVALID',
  GmfTreatmentDateInvalid: 'GMF_TREATMENT_DATE_INVALID',
  GmfTreatmentNotEligible: 'GMF_TREATMENT_NOT_ELIGIBLE',
  GmfInstitutionRequired: 'GMF_INSTITUTION_REQUIRED',
  /** El titular ya tiene otra cuenta marcada en esas fechas (salvo inconsistencia del banco). */
  GmfMarkedAccountConflict: 'GMF_MARKED_ACCOUNT_CONFLICT',
  GmfOperatingModeConflict: 'GMF_OPERATING_MODE_CONFLICT',
  GmfBaselineInvalid: 'GMF_BASELINE_INVALID',
  GmfBaselineNotFound: 'GMF_BASELINE_NOT_FOUND',
  GmfOperationExemptionInvalid: 'GMF_OPERATION_EXEMPTION_INVALID',
  TransactionNotFound: 'TRANSACTION_NOT_FOUND',
  TransactionGmfManaged: 'TRANSACTION_GMF_MANAGED',
  IdempotencyConflict: 'TRANSACTION_IDEMPOTENCY_CONFLICT',
  /** Fase 10.1: el primer envío de esta misma operación sí quedó guardado. */
  OperationAlreadyRecorded: 'OPERATION_ALREADY_RECORDED',
  /** Fase 10: conciliación manual. */
  ReconciliationBalanceInvalid: 'RECONCILIATION_BALANCE_INVALID',
  ReconciliationDateInvalid: 'RECONCILIATION_DATE_INVALID',
  /** Las tarjetas de crédito no se concilian así. */
  ReconciliationCardNotSupported: 'RECONCILIATION_CARD_NOT_SUPPORTED',
  ReconciliationAlreadyOpen: 'RECONCILIATION_ALREADY_OPEN',
  ReconciliationNotFound: 'RECONCILIATION_NOT_FOUND',
  ReconciliationNotOpen: 'RECONCILIATION_NOT_OPEN',
  /** Completar con diferencia todavía pendiente. */
  ReconciliationDifferencePending: 'RECONCILIATION_DIFFERENCE_PENDING',
  ReconciliationNoteTooLong: 'RECONCILIATION_NOTE_TOO_LONG',
} as const;

export type AccountErrorCode = (typeof AccountErrorCode)[keyof typeof AccountErrorCode];

const KNOWN_CODES: readonly string[] = Object.values(AccountErrorCode);

/** Indica si el código recibido es uno de los que conoce este dominio. */
export function isAccountErrorCode(code: string | undefined): code is AccountErrorCode {
  return code !== undefined && KNOWN_CODES.includes(code);
}

/** Códigos que pertenecen a un campo del formulario, para mostrarlos junto a él. */
export const NAME_ERROR_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.NameRequired,
  AccountErrorCode.NameMaxLength,
  AccountErrorCode.NameLocked,
];

export const CURRENCY_ERROR_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.CurrencyRequired,
  AccountErrorCode.CurrencyInvalid,
  AccountErrorCode.CurrencyLocked,
];

export const KIND_ERROR_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.KindInvalid,
  AccountErrorCode.KindLocked,
];

export const CREDIT_LIMIT_ERROR_CODES: readonly AccountErrorCode[] = [AccountErrorCode.CreditLimitInvalid];

export const STATEMENT_DAY_ERROR_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.StatementDayRequired,
  AccountErrorCode.StatementDayInvalid,
];

export const PAYMENT_DAY_ERROR_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.PaymentDayRequired,
  AccountErrorCode.PaymentDayInvalid,
];

export const OPENING_DATE_ERROR_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.OpeningDateRequired,
  AccountErrorCode.OpeningDateFuture,
];

/** Códigos del selector de entidad o del registro de una entidad propia. */
export const INSTITUTION_ERROR_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.InstitutionNotFound,
  AccountErrorCode.InstitutionNameRequired,
  AccountErrorCode.InstitutionNameMaxLength,
  AccountErrorCode.InstitutionKindInvalid,
  AccountErrorCode.InstitutionAlreadyExists,
];

/** Códigos del producto financiero y de su fecha efectiva. */
export const PRODUCT_ERROR_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.ProductInvalid,
  AccountErrorCode.ProductKindMismatch,
  AccountErrorCode.ProductCurrencyInvalid,
  AccountErrorCode.ProductChangeDateInvalid,
  AccountErrorCode.ProductUnchanged,
];

/** Códigos que devuelven las acciones de confirmar o quitar intereses del extracto. */
export const INTEREST_ERROR_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.InstallmentNotFound,
  AccountErrorCode.InterestAmountInvalid,
  AccountErrorCode.InterestNotBilledYet,
  AccountErrorCode.StatementInterestBelowConfirmed,
  AccountErrorCode.PeriodClosed,
];

/** Fase 09: códigos que se muestran junto a la configuración tributaria de la cuenta. */
export const TAX_TREATMENT_ERROR_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.GmfTreatmentInvalid,
  AccountErrorCode.GmfTreatmentDateInvalid,
  AccountErrorCode.GmfTreatmentNotEligible,
  AccountErrorCode.GmfInstitutionRequired,
  AccountErrorCode.GmfMarkedAccountConflict,
  AccountErrorCode.GmfOperatingModeConflict,
  AccountErrorCode.GmfHolderNotFound,
  AccountErrorCode.GmfNoteTooLong,
];

/** Fase 09: conflictos que se pueden registrar como inconsistencia del banco. */
export const BANK_INCONSISTENCY_CODES: readonly AccountErrorCode[] = [
  AccountErrorCode.GmfMarkedAccountConflict,
  AccountErrorCode.GmfOperatingModeConflict,
];

/**
 * Fallo de negocio del flujo de cuentas, que ya trae el texto a mostrar.
 * `code` es null cuando el backend envió algo que este dominio no conoce.
 */
export class AccountError extends Error {
  constructor(
    message: string,
    readonly code: AccountErrorCode | null = null,
  ) {
    super(message);
    this.name = 'AccountError';
  }
}
