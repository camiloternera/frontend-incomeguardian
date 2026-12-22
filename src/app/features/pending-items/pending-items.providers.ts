import { Provider } from '@angular/core';
import { PENDING_USE_CASES } from './application/pending-use-cases';
import { PendingAccountOptionsRepository, PendingRepository } from './domain/pending.repository';
import {
  PendingAccountOptionsHttpRepository,
  PendingHttpRepository,
} from './infrastructure/pending-http.repository';

/** Enlaza los puertos de la bandeja con sus adaptadores; se registra en `pending-items.routes.ts`. */
export function providePendingItems(): Provider[] {
  return [
    { provide: PendingRepository, useClass: PendingHttpRepository },
    { provide: PendingAccountOptionsRepository, useClass: PendingAccountOptionsHttpRepository },
    ...PENDING_USE_CASES,
  ];
}
