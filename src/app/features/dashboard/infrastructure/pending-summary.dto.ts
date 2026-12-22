/** `DtoExitPendingItem` del backend. */
export interface PendingSummaryItemDto {
  kind: string;
  key: string;
  priority: string;
  date: string | null;
  title: string;
  amount: number | null;
  currency: string | null;
  accountId: number | null;
  accountName: string | null;
  targetType: string;
  targetId: number;
  daysUntil: number | null;
  optional: boolean;
}

/** Respuesta de `GET /api/v1/pending-items/summary`. */
export interface PendingSummaryDto {
  total: number;
  high: number;
  counts?: { kind: string; count: number }[] | null;
  top?: PendingSummaryItemDto[] | null;
}
