import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import {
  LINK_WINDOW_DAYS,
  LinkCandidate,
  ManualOccurrenceStatus,
  OccurrenceAdjustment,
  OccurrenceConfirmation,
  OccurrenceConfirmationDraft,
  OccurrenceQuery,
  RecurrenceAccountOption,
  RecurrenceCategoryOption,
  RecurrenceType,
  RecurringFromTransactionDraft,
  RecurringMovement,
  RecurringMovementDraft,
  RecurringOccurrence,
  UPCOMING_DAYS,
  accountsOf,
  flagsOf,
  plusDays,
} from '../domain/recurrence';
import {
  RecurrenceAccountOptionsRepository,
  RecurrenceCategoryOptionsRepository,
  RecurrenceLinkCandidatesRepository,
  RecurrenceRepository,
} from '../domain/recurrence.repository';

/** Un texto vacío no se envía. */
function clean(text: string | null | undefined): string | null {
  const trimmed = text?.trim() ?? '';

  return trimmed || null;
}

@Injectable()
export class ListRecurringMovementsUseCase {
  private readonly repository = inject(RecurrenceRepository);

  /** Activas primero; dentro de cada grupo, por próxima fecha y luego por nombre. */
  execute(): Observable<RecurringMovement[]> {
    return this.repository
      .list()
      .pipe(
        map((items) =>
          [...items].sort(
            (a, b) =>
              Number(a.status === 'paused') - Number(b.status === 'paused') ||
              (a.nextDate ?? '9999').localeCompare(b.nextDate ?? '9999') ||
              a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
          ),
        ),
      );
  }
}

@Injectable()
export class GetRecurringMovementUseCase {
  private readonly repository = inject(RecurrenceRepository);

  execute(id: number): Observable<RecurringMovement> {
    return this.repository.get(id);
  }
}

@Injectable()
export class SaveRecurringMovementUseCase {
  private readonly repository = inject(RecurrenceRepository);

  /**
   * Crea o modifica una regla. Solo envía las cuentas y marcas que el tipo admite, y deja el valor esperado vacío en una
   * regla variable; las reglas de negocio las valida el backend.
   */
  execute(id: number | null, draft: RecurringMovementDraft): Observable<RecurringMovement> {
    const accounts = accountsOf(draft.type);
    const flags = flagsOf(draft.type);
    const body: RecurringMovementDraft = {
      ...draft,
      name: draft.name.trim(),
      description: clean(draft.description),
      fromAccountId: accounts.from ? draft.fromAccountId : null,
      toAccountId: accounts.to ? draft.toAccountId : null,
      expectedAmount: draft.amountMode === 'variable' ? null : draft.expectedAmount,
      expectedMonth: draft.frequency === 'annual' ? draft.expectedMonth : null,
      isObligation: flags.obligation && draft.isObligation,
      drivesIncomeHorizon: flags.horizon && draft.drivesIncomeHorizon,
    };

    return id === null ? this.repository.create(body) : this.repository.update(id, body);
  }
}

@Injectable()
export class SetRecurringMovementPausedUseCase {
  private readonly repository = inject(RecurrenceRepository);

  /** Pausar conserva el historial y deja de generar ocurrencias; reanudar vuelve a generarlas. */
  execute(id: number, paused: boolean): Observable<RecurringMovement> {
    return paused ? this.repository.pause(id) : this.repository.resume(id);
  }
}

@Injectable()
export class DeleteRecurringMovementUseCase {
  private readonly repository = inject(RecurrenceRepository);

  execute(id: number): Observable<void> {
    return this.repository.remove(id);
  }
}

@Injectable()
export class ConvertTransactionToRecurringUseCase {
  private readonly repository = inject(RecurrenceRepository);

  execute(
    transactionId: number,
    draft: RecurringFromTransactionDraft,
  ): Observable<RecurringMovement> {
    return this.repository.fromTransaction(transactionId, { ...draft, name: clean(draft.name) });
  }
}

@Injectable()
export class ListOccurrencesUseCase {
  private readonly repository = inject(RecurrenceRepository);

  execute(query: OccurrenceQuery): Observable<RecurringOccurrence[]> {
    return this.repository.occurrences(query);
  }
}

@Injectable()
export class ListUpcomingOccurrencesUseCase {
  private readonly repository = inject(RecurrenceRepository);

  /** Las pendientes de los próximos `days` días y todas las vencidas, en el orden en que llegan del backend. */
  execute(accountId?: number, days = UPCOMING_DAYS): Observable<RecurringOccurrence[]> {
    const query: OccurrenceQuery = { status: 'pending', days };

    return this.repository.occurrences(accountId === undefined ? query : { ...query, accountId });
  }
}

@Injectable()
export class ConfirmOccurrenceUseCase {
  private readonly repository = inject(RecurrenceRepository);

  /** Sin borrador confirma con los valores de la ocurrencia; es el único paso que registra un movimiento real. */
  execute(
    occurrenceId: number,
    draft: OccurrenceConfirmationDraft | null = null,
  ): Observable<OccurrenceConfirmation> {
    return this.repository.confirm(
      occurrenceId,
      draft ? { ...draft, description: clean(draft.description) } : null,
    );
  }
}

@Injectable()
export class LinkOccurrenceUseCase {
  private readonly repository = inject(RecurrenceRepository);

  execute(occurrenceId: number, transactionId: number): Observable<RecurringOccurrence> {
    return this.repository.link(occurrenceId, transactionId);
  }
}

@Injectable()
export class SetOccurrenceStatusUseCase {
  private readonly repository = inject(RecurrenceRepository);

  /** Omitir, cancelar o reabrir: ninguno crea ni elimina movimientos. */
  execute(
    occurrenceId: number,
    status: ManualOccurrenceStatus,
    note: string | null = null,
  ): Observable<RecurringOccurrence> {
    return this.repository.setStatus(occurrenceId, status, clean(note));
  }
}

@Injectable()
export class AdjustOccurrenceUseCase {
  private readonly repository = inject(RecurrenceRepository);

  /** Cambia solo esta ocurrencia; la regla queda igual. */
  execute(occurrenceId: number, adjustment: OccurrenceAdjustment): Observable<RecurringOccurrence> {
    return this.repository.adjust(occurrenceId, { ...adjustment, note: clean(adjustment.note) });
  }
}

@Injectable()
export class SnoozeOccurrenceUseCase {
  private readonly repository = inject(RecurrenceRepository);

  /** Oculta el recordatorio hasta `until`; la fecha esperada no cambia. */
  execute(occurrenceId: number, until: string | null): Observable<RecurringOccurrence> {
    return this.repository.snooze(occurrenceId, until);
  }
}

@Injectable()
export class ListLinkCandidatesUseCase {
  private readonly repository = inject(RecurrenceLinkCandidatesRepository);

  /**
   * Movimientos del mismo tipo registrados cerca de la fecha esperada (en la cuenta de la ocurrencia), para vincular
   * uno en lugar de registrar otro. Solo es un filtro para elegir: el backend valida el vínculo.
   */
  execute(occurrence: RecurringOccurrence): Observable<LinkCandidate[]> {
    const accountId =
      occurrence.type === 'income' ? occurrence.toAccountId : occurrence.fromAccountId;

    return this.repository
      .list(
        plusDays(occurrence.expectedDate, -LINK_WINDOW_DAYS),
        plusDays(occurrence.expectedDate, LINK_WINDOW_DAYS),
        accountId,
      )
      .pipe(map((items) => items.filter((item) => item.type === occurrence.type)));
  }
}

@Injectable()
export class ListRecurrenceAccountsUseCase {
  private readonly repository = inject(RecurrenceAccountOptionsRepository);

  execute(): Observable<RecurrenceAccountOption[]> {
    return this.repository.list();
  }
}

@Injectable()
export class ListRecurrenceCategoriesUseCase {
  private readonly repository = inject(RecurrenceCategoryOptionsRepository);

  /** Solo las activas del tipo pedido. */
  execute(type: RecurrenceType): Observable<RecurrenceCategoryOption[]> {
    return this.repository
      .list(type)
      .pipe(map((items) => items.filter((item) => item.isActive && item.type === type)));
  }
}

/** Todos los casos de uso de recurrentes, para registrarlos de una vez. */
export const RECURRENCE_USE_CASES = [
  ListRecurringMovementsUseCase,
  GetRecurringMovementUseCase,
  SaveRecurringMovementUseCase,
  SetRecurringMovementPausedUseCase,
  DeleteRecurringMovementUseCase,
  ConvertTransactionToRecurringUseCase,
  ListOccurrencesUseCase,
  ListUpcomingOccurrencesUseCase,
  ConfirmOccurrenceUseCase,
  LinkOccurrenceUseCase,
  SetOccurrenceStatusUseCase,
  AdjustOccurrenceUseCase,
  SnoozeOccurrenceUseCase,
  ListLinkCandidatesUseCase,
  ListRecurrenceAccountsUseCase,
  ListRecurrenceCategoriesUseCase,
];
