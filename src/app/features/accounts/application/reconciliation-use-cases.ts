import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { Reconciliation, ReconciliationDraft } from '../domain/reconciliation';
import { ReconciliationRepository } from '../domain/reconciliation.repository';

/** Una nota vacía no se envía. */
function cleanNote(note: string | null): string | null {
  const trimmed = note?.trim() ?? '';

  return trimmed || null;
}

@Injectable()
export class ListReconciliationsUseCase {
  private readonly repository = inject(ReconciliationRepository);

  /** De la fecha de referencia más reciente a la más antigua. */
  execute(accountId: number): Observable<Reconciliation[]> {
    return this.repository
      .list(accountId)
      .pipe(
        map((items) =>
          [...items].sort((a, b) => b.referenceDate.localeCompare(a.referenceDate) || b.id - a.id),
        ),
      );
  }
}

@Injectable()
export class GetReconciliationUseCase {
  private readonly repository = inject(ReconciliationRepository);

  /** Vuelve a pedirla: el backend recalcula con los movimientos actuales. */
  execute(id: number): Observable<Reconciliation> {
    return this.repository.get(id);
  }
}

@Injectable()
export class CreateReconciliationUseCase {
  private readonly repository = inject(ReconciliationRepository);

  execute(draft: ReconciliationDraft): Observable<Reconciliation> {
    return this.repository.create({ ...draft, note: cleanNote(draft.note) });
  }
}

@Injectable()
export class CompleteReconciliationUseCase {
  private readonly repository = inject(ReconciliationRepository);

  execute(id: number, note: string | null): Observable<Reconciliation> {
    return this.repository.complete(id, cleanNote(note));
  }
}

@Injectable()
export class DiscardReconciliationUseCase {
  private readonly repository = inject(ReconciliationRepository);

  execute(id: number, note: string | null): Observable<Reconciliation> {
    return this.repository.discard(id, cleanNote(note));
  }
}

export const RECONCILIATION_USE_CASES = [
  ListReconciliationsUseCase,
  GetReconciliationUseCase,
  CreateReconciliationUseCase,
  CompleteReconciliationUseCase,
  DiscardReconciliationUseCase,
];
