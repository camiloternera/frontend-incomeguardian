/** `DtoExitPendingItem` del backend. */
export interface PendingItemDto {
  kind: string;
  key: string;
  priority: string;
  date: string | null;
  title: string;
  amount: number | null;
  currencyId: number | null;
  currency: string | null;
  accountId: number | null;
  accountName: string | null;
  secondaryAccountId: number | null;
  secondaryAccountName: string | null;
  targetType: string;
  targetId: number;
  daysUntil: number | null;
  optional: boolean;
  type: string | null;
}

export interface PendingCountDto {
  kind: string;
  count: number;
}

/** Respuesta de `GET /api/v1/pending-items`. */
export interface PendingItemsDto {
  items: PendingItemDto[];
  counts: PendingCountDto[];
  uncategorizedTotal: number;
}

/** Lo que este dominio lee de `GET /api/v1/accounts`. */
export interface PendingAccountOptionDto {
  id: number;
  name: string;
  isActive: boolean;
}
