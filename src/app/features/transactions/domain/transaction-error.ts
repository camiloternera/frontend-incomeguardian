import { TransactionMonth } from './transaction';

/**
 * Códigos de negocio que envía el backend para movimientos, escritos tal cual los envía.
 * Comparar contra estas constantes en lugar de escribir los textos a mano.
 */
export const TransactionErrorCode = {
  AmountInvalid: 'TRANSACTION_AMOUNT_INVALID',
  TypeInvalid: 'TRANSACTION_TYPE_INVALID',
  AccountRequired: 'TRANSACTION_ACCOUNT_REQUIRED',
  AccountsMustDiffer: 'TRANSACTION_ACCOUNTS_MUST_DIFFER',
  AccountNotFound: 'TRANSACTION_ACCOUNT_NOT_FOUND',
  AccountInactive: 'ACCOUNT_INACTIVE',
  /** Falta la categoría del movimiento. */
  CategoryRequired: 'TRANSACTION_CATEGORY_REQUIRED',
  CategoryNotFound: 'TRANSACTION_CATEGORY_NOT_FOUND',
  CategoryTypeMismatch: 'TRANSACTION_CATEGORY_TYPE_MISMATCH',
  /** La categoría de pago de tarjeta solo va en transferencias hacia una tarjeta. */
  CategoryCardPaymentOnly: 'TRANSACTION_CATEGORY_CARD_PAYMENT_ONLY',
  /** La categoría de avance solo va en avances (de tarjeta a cuenta normal). */
  CategoryCardAdvanceOnly: 'TRANSACTION_CATEGORY_CARD_ADVANCE_ONLY',
  /** Una transferencia hacia una tarjeta debe usar la categoría de pago de tarjeta. */
  CardPaymentCategoryRequired: 'TRANSACTION_CARD_PAYMENT_CATEGORY_REQUIRED',
  /** Un avance debe usar la categoría de avance. */
  CardAdvanceCategoryRequired: 'TRANSACTION_CARD_ADVANCE_CATEGORY_REQUIRED',
  DescriptionMaxLength: 'TRANSACTION_DESCRIPTION_MAX_LENGTH',
  /** Un movimiento real no puede tener una fecha que aún no llega. */
  DateFuture: 'TRANSACTION_DATE_FUTURE',
  PageInvalid: 'TRANSACTION_PAGE_INVALID',
  DateRangeInvalid: 'TRANSACTION_DATE_RANGE_INVALID',
  NotFound: 'TRANSACTION_NOT_FOUND',
  /** Alguna de las cuentas está en una moneda que ya no se admite (EUR). */
  AccountCurrencyUnsupported: 'TRANSACTION_ACCOUNT_CURRENCY_UNSUPPORTED',
  ExchangeRateUnavailable: 'EXCHANGE_RATE_UNAVAILABLE',
  ExchangeRateDateInvalid: 'EXCHANGE_RATE_DATE_INVALID',
  /** La fecha cae en un mes cerrado; el formulario muestra la nota de fecha cerrada. */
  PeriodClosed: 'PERIOD_CLOSED',
  /** Cuotas en un gasto que no es con tarjeta. */
  InstallmentsNotAllowed: 'TRANSACTION_INSTALLMENTS_NOT_ALLOWED',
  InstallmentsOutOfRange: 'TRANSACTION_INSTALLMENTS_OUT_OF_RANGE',
  InterestRateOutOfRange: 'TRANSACTION_INTEREST_RATE_OUT_OF_RANGE',
  /** Comisión en una transferencia que no es avance (por ejemplo, de tarjeta a tarjeta). */
  AdvanceFeeNotAllowed: 'TRANSACTION_ADVANCE_FEE_NOT_ALLOWED',
  /** Comisión de un avance en cero o negativa. */
  AdvanceFeeInvalid: 'TRANSACTION_ADVANCE_FEE_INVALID',
  /** La comisión de un avance se edita o elimina desde su avance. */
  ManagedByParent: 'TRANSACTION_MANAGED_BY_PARENT',
  /** El monto (más la comisión, en un avance) supera el saldo de la cuenta origen o el cupo de la tarjeta. */
  InsufficientFunds: 'TRANSACTION_INSUFFICIENT_FUNDS',
  /** Al crear una categoría desde el formulario: falta el nombre. */
  CategoryNameRequired: 'CATEGORY_NAME_REQUIRED',
  /** Al crear una categoría desde el formulario: el nombre supera el máximo. */
  CategoryNameMaxLength: 'CATEGORY_NAME_MAX_LENGTH',
  /** Al crear una categoría desde el formulario: otra categoría del usuario ya usa el nombre. */
  CategoryNameAlreadyExists: 'CATEGORY_NAME_ALREADY_EXISTS',
  /** La clave de idempotencia ya registró un movimiento con otros datos. */
  IdempotencyConflict: 'TRANSACTION_IDEMPOTENCY_CONFLICT',
  IdempotencyKeyInvalid: 'TRANSACTION_IDEMPOTENCY_KEY_INVALID',
  /** Categorización masiva sin movimientos. */
  BulkEmpty: 'TRANSACTIONS_BULK_EMPTY',
  /** Categorización masiva con más movimientos de los permitidos. */
  BulkTooMany: 'TRANSACTIONS_BULK_TOO_MANY',
  DraftNotFound: 'TRANSACTION_DRAFT_NOT_FOUND',
  /** El borrador ya se confirmó: su movimiento está en el historial. */
  DraftAlreadyConfirmed: 'TRANSACTION_DRAFT_ALREADY_CONFIRMED',
  /** El movimiento tiene intereses conciliados con el extracto: hay que quitarlos antes de editarlo o eliminarlo. */
  InterestConfirmed: 'TRANSACTION_INTEREST_CONFIRMED',
  /** Fase 07: condiciones de la financiación. */
  RateKindInvalid: 'TRANSACTION_RATE_KIND_INVALID',
  InterestRateRequired: 'TRANSACTION_INTEREST_RATE_REQUIRED',
  RateKindMismatch: 'TRANSACTION_RATE_KIND_MISMATCH',
  RateTypeInvalid: 'TRANSACTION_RATE_TYPE_INVALID',
  AmortizationMethodInvalid: 'TRANSACTION_AMORTIZATION_METHOD_INVALID',
  PromotionInvalid: 'TRANSACTION_PROMOTION_INVALID',
  /** La tarjeta no tiene tasa de referencia vigente en la fecha de la compra. */
  CardReferenceRateNotFound: 'CARD_REFERENCE_RATE_NOT_FOUND',
  /** La compra tiene abonos registrados: no se edita ni se elimina. */
  HasPrepayments: 'TRANSACTION_HAS_PREPAYMENTS',
  /** La compra tiene cuotas en un extracto conciliado. */
  StatementReconciled: 'TRANSACTION_STATEMENT_RECONCILED',
  /** Una deuda preexistente se gestiona desde la financiación de la tarjeta. */
  PreexistingDebtManagedByCard: 'PREEXISTING_DEBT_MANAGED_BY_CARD',
  /** Fase 09: un cobro o reintegro del GMF se gestiona desde la sección GMF. */
  GmfManaged: 'TRANSACTION_GMF_MANAGED',
  /** Fase 09: el movimiento tiene GMF confirmado: hay que elegir qué pasa con el cobro. */
  GmfChargeActionRequired: 'TRANSACTION_GMF_CHARGE_ACTION_REQUIRED',
  GmfStatusInvalid: 'GMF_STATUS_INVALID',
  GmfAmountInvalid: 'GMF_AMOUNT_INVALID',
  GmfNotApplicable: 'GMF_NOT_APPLICABLE',
  GmfChargeHasRefunds: 'GMF_CHARGE_HAS_REFUNDS',
  GmfChargeAccountMismatch: 'GMF_CHARGE_ACCOUNT_MISMATCH',
} as const;

export type TransactionErrorCode = (typeof TransactionErrorCode)[keyof typeof TransactionErrorCode];

const KNOWN_CODES: readonly string[] = Object.values(TransactionErrorCode);

/** Indica si el código recibido es uno de los que conoce este dominio. */
export function isTransactionErrorCode(code: string | undefined): code is TransactionErrorCode {
  return code !== undefined && KNOWN_CODES.includes(code);
}

/** Códigos que pertenecen a un campo del formulario, para mostrarlos junto a él. */
export const AMOUNT_ERROR_CODES: readonly TransactionErrorCode[] = [
  TransactionErrorCode.AmountInvalid,
  TransactionErrorCode.InsufficientFunds,
];

export const ACCOUNT_ERROR_CODES: readonly TransactionErrorCode[] = [
  TransactionErrorCode.AccountRequired,
  TransactionErrorCode.AccountsMustDiffer,
  TransactionErrorCode.AccountNotFound,
  TransactionErrorCode.AccountInactive,
  TransactionErrorCode.AccountCurrencyUnsupported,
];

export const CATEGORY_ERROR_CODES: readonly TransactionErrorCode[] = [
  TransactionErrorCode.CategoryRequired,
  TransactionErrorCode.CategoryNotFound,
  TransactionErrorCode.CategoryTypeMismatch,
  TransactionErrorCode.CategoryCardPaymentOnly,
  TransactionErrorCode.CategoryCardAdvanceOnly,
  TransactionErrorCode.CardPaymentCategoryRequired,
  TransactionErrorCode.CardAdvanceCategoryRequired,
];

/** Fallos al crear una categoría desde el formulario; se muestran junto a su nombre. */
export const NEW_CATEGORY_ERROR_CODES: readonly TransactionErrorCode[] = [
  TransactionErrorCode.CategoryNameRequired,
  TransactionErrorCode.CategoryNameMaxLength,
  TransactionErrorCode.CategoryNameAlreadyExists,
];

export const DESCRIPTION_ERROR_CODES: readonly TransactionErrorCode[] = [TransactionErrorCode.DescriptionMaxLength];

export const INSTALLMENT_ERROR_CODES: readonly TransactionErrorCode[] = [
  TransactionErrorCode.InstallmentsNotAllowed,
  TransactionErrorCode.InstallmentsOutOfRange,
  TransactionErrorCode.InterestRateOutOfRange,
  TransactionErrorCode.RateKindInvalid,
  TransactionErrorCode.InterestRateRequired,
  TransactionErrorCode.RateKindMismatch,
  TransactionErrorCode.RateTypeInvalid,
  TransactionErrorCode.AmortizationMethodInvalid,
  TransactionErrorCode.PromotionInvalid,
  TransactionErrorCode.CardReferenceRateNotFound,
];

export const ADVANCE_FEE_ERROR_CODES: readonly TransactionErrorCode[] = [
  TransactionErrorCode.AdvanceFeeNotAllowed,
  TransactionErrorCode.AdvanceFeeInvalid,
];

/** Fallos de la TRM: la transferencia entre monedas no se puede calcular ni crear. */
export const RATE_ERROR_CODES: readonly TransactionErrorCode[] = [
  TransactionErrorCode.ExchangeRateUnavailable,
  TransactionErrorCode.ExchangeRateDateInvalid,
];

/**
 * Fallo de negocio del flujo de movimientos, que ya trae el texto a mostrar.
 * `code` es null cuando el backend envió algo que este dominio no conoce.
 */
export class TransactionError extends Error {
  constructor(
    message: string,
    readonly code: TransactionErrorCode | null = null,
    /** Con `PERIOD_CLOSED`, el primer mes cerrado que bloquea (puede ser el de una cuota). */
    readonly closedMonth: TransactionMonth | null = null,
    /** El backend no alcanzó a responder: el movimiento pudo quedar guardado o no. */
    readonly outcomeUnknown = false,
  ) {
    super(message);
    this.name = 'TransactionError';
  }
}
