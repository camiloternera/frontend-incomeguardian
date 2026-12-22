import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { PendingAccountOption, PendingInbox, PendingQuery } from '../domain/pending-item';
import { PendingAccountOptionsRepository, PendingRepository } from '../domain/pending.repository';

@Injectable()
export class GetPendingInboxUseCase {
  private readonly repository = inject(PendingRepository);

  /** Los pendientes filtrados y ordenados por el backend (prioridad o fecha). */
  execute(query: PendingQuery): Observable<PendingInbox> {
    return this.repository.inbox(query);
  }
}

@Injectable()
export class ListPendingAccountsUseCase {
  private readonly repository = inject(PendingAccountOptionsRepository);

  /** Solo las cuentas activas, por nombre. */
  execute(): Observable<PendingAccountOption[]> {
    return this.repository
      .list()
      .pipe(
        map((items) =>
          items
            .filter((item) => item.isActive)
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
        ),
      );
  }
}

export const PENDING_USE_CASES = [GetPendingInboxUseCase, ListPendingAccountsUseCase];
