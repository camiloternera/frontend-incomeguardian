/**
 * Códigos de negocio que envía el backend para presupuestos, escritos tal cual los envía.
 * Comparar contra estas constantes en lugar de escribir los textos a mano.
 */
export const BudgetErrorCode = {
  AmountInvalid: 'BUDGET_AMOUNT_INVALID',
  CurrencyUnsupported: 'BUDGET_CURRENCY_UNSUPPORTED',
  CategoryTypeInvalid: 'BUDGET_CATEGORY_TYPE_INVALID',
  CategoryNotFound: 'BUDGET_CATEGORY_NOT_FOUND',
  NotFound: 'BUDGET_NOT_FOUND',
  CategoryRequired: 'BUDGET_CATEGORY_REQUIRED',
  /** Los meses de la proyección deben estar entre 1 y 12. */
  ProjectionMonthsInvalid: 'BUDGET_PROJECTION_MONTHS_INVALID',
  PeriodInvalid: 'PERIOD_INVALID',
  /** El mes está cerrado: sus topes no se pueden cambiar. */
  PeriodClosed: 'PERIOD_CLOSED',
  // Presupuestos multidimensionales (fase 05.1).
  PlanNotFound: 'BUDGET_PLAN_NOT_FOUND',
  PlanNameRequired: 'BUDGET_PLAN_NAME_REQUIRED',
  PlanNameMaxLength: 'BUDGET_PLAN_NAME_MAX_LENGTH',
  PlanScopeInvalid: 'BUDGET_PLAN_SCOPE_INVALID',
  PlanMetricInvalid: 'BUDGET_PLAN_METRIC_INVALID',
  PlanScopeMetricInvalid: 'BUDGET_PLAN_SCOPE_METRIC_INVALID',
  PlanCategoriesRequired: 'BUDGET_PLAN_CATEGORIES_REQUIRED',
  PlanAccountsRequired: 'BUDGET_PLAN_ACCOUNTS_REQUIRED',
  PlanAccountNotFound: 'BUDGET_PLAN_ACCOUNT_NOT_FOUND',
  PlanAccountCurrencyMismatch: 'BUDGET_PLAN_ACCOUNT_CURRENCY_MISMATCH',
  PlanAccountNotCreditCard: 'BUDGET_PLAN_ACCOUNT_NOT_CREDIT_CARD',
  PlanPeriodInvalid: 'BUDGET_PLAN_PERIOD_INVALID',
  PlanAlertThresholdsInvalid: 'BUDGET_PLAN_ALERT_THRESHOLDS_INVALID',
  /** El presupuesto cubre meses cerrados: solo admite cambiar nombre, alertas y mes final. */
  PlanLocked: 'BUDGET_PLAN_LOCKED',
} as const;

export type BudgetErrorCode = (typeof BudgetErrorCode)[keyof typeof BudgetErrorCode];

const KNOWN_CODES: readonly string[] = Object.values(BudgetErrorCode);

/** Indica si el código recibido es uno de los que conoce este dominio. */
export function isBudgetErrorCode(code: string | undefined): code is BudgetErrorCode {
  return code !== undefined && KNOWN_CODES.includes(code);
}

/** Códigos que pertenecen a un campo del formulario, para mostrarlos junto a él. */
export const AMOUNT_ERROR_CODES: readonly BudgetErrorCode[] = [BudgetErrorCode.AmountInvalid];

export const CATEGORY_ERROR_CODES: readonly BudgetErrorCode[] = [
  BudgetErrorCode.CategoryTypeInvalid,
  BudgetErrorCode.CategoryNotFound,
  BudgetErrorCode.CategoryRequired,
];

export const CURRENCY_ERROR_CODES: readonly BudgetErrorCode[] = [BudgetErrorCode.CurrencyUnsupported];

/** Códigos de un presupuesto multidimensional que pertenecen a un campo del formulario. */
export const PLAN_NAME_ERROR_CODES: readonly BudgetErrorCode[] = [
  BudgetErrorCode.PlanNameRequired,
  BudgetErrorCode.PlanNameMaxLength,
];

export const PLAN_CATEGORY_ERROR_CODES: readonly BudgetErrorCode[] = [
  BudgetErrorCode.PlanCategoriesRequired,
  BudgetErrorCode.CategoryNotFound,
  BudgetErrorCode.CategoryTypeInvalid,
];

export const PLAN_ACCOUNT_ERROR_CODES: readonly BudgetErrorCode[] = [
  BudgetErrorCode.PlanAccountsRequired,
  BudgetErrorCode.PlanAccountNotFound,
  BudgetErrorCode.PlanAccountCurrencyMismatch,
  BudgetErrorCode.PlanAccountNotCreditCard,
];

export const PLAN_PERIOD_ERROR_CODES: readonly BudgetErrorCode[] = [
  BudgetErrorCode.PlanPeriodInvalid,
  BudgetErrorCode.PeriodInvalid,
  BudgetErrorCode.PeriodClosed,
];

export const PLAN_ALERT_ERROR_CODES: readonly BudgetErrorCode[] = [BudgetErrorCode.PlanAlertThresholdsInvalid];

/**
 * Fallo de negocio del flujo de presupuestos, que ya trae el texto a mostrar.
 * `code` es null cuando el backend envió algo que este dominio no conoce.
 */
export class BudgetError extends Error {
  constructor(
    message: string,
    readonly code: BudgetErrorCode | null = null,
  ) {
    super(message);
    this.name = 'BudgetError';
  }
}
