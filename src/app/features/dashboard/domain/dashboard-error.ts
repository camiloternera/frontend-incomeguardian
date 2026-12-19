/** Códigos de negocio que envía el backend para el Resumen, escritos tal cual. */
export const DashboardErrorCode = {
  PeriodInvalid: 'PERIOD_INVALID',
  RecentLimitInvalid: 'DASHBOARD_RECENT_LIMIT_INVALID',
  CushionCreditCard: 'ACCOUNT_CUSHION_CREDIT_CARD',
  CushionInactive: 'ACCOUNT_CUSHION_INACTIVE',
  AccountNotFound: 'ACCOUNT_NOT_FOUND',
  CushionGoalInvalid: 'USER_CUSHION_GOAL_INVALID',
  HorizonInvalid: 'DASHBOARD_HORIZON_INVALID',
  HorizonEndInvalid: 'DASHBOARD_HORIZON_END_INVALID',
  ExpectedIncomeDayInvalid: 'USER_EXPECTED_INCOME_DAY_INVALID',
  FinancialHorizonInvalid: 'USER_FINANCIAL_HORIZON_INVALID',
} as const;

export type DashboardErrorCode = (typeof DashboardErrorCode)[keyof typeof DashboardErrorCode];

/** Error del Resumen con el mensaje ya traducido y, si se conoce, su código. */
export class DashboardError extends Error {
  constructor(
    message: string,
    readonly code: DashboardErrorCode | null = null,
  ) {
    super(message);
    this.name = 'DashboardError';
  }
}
