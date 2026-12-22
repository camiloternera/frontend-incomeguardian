/** `DtoExitReconciliation` del backend. */
export interface ReconciliationDto {
  id: number;
  accountId: number;
  accountName: string;
  currencyId: number;
  currency: string;
  referenceDate: string;
  isHistorical: boolean;
  observedBalance: number;
  calculatedBalance: number;
  difference: number;
  hasDifference: boolean;
  currentCalculatedBalance: number;
  currentDifference: number;
  status: string;
  note: string | null;
  resolvedCalculatedBalance: number | null;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
  intervalStart: string;
  intervalEnd: string;
  accountBalance: number;
  canComplete: boolean;
  noLongerMatches?: boolean | null;
}
