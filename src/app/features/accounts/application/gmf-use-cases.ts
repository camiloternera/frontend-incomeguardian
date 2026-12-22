import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { CalendarMonth } from '../domain/financial-product';
import {
  AccountTaxTreatments,
  GmfBaselineDraft,
  GmfBaselineKey,
  GmfCharge,
  GmfConfirmation,
  GmfConfirmationDraft,
  GmfMonth,
  GmfOperationExemptionDraft,
  GmfPending,
  GmfRefund,
  GmfRefundDraft,
  GmfStandaloneChargeDraft,
  TaxHolder,
  TaxHolderDraft,
  TaxTreatmentDraft,
} from '../domain/gmf';
import { GmfRepository } from '../domain/gmf.repository';

/** Una nota vacía no se envía. */
function cleanNote(note: string | null): string | null {
  const trimmed = note?.trim() ?? '';

  return trimmed || null;
}

@Injectable()
export class ListTaxHoldersUseCase {
  private readonly repository = inject(GmfRepository);

  /** Titulares: primero el propio usuario, luego por nombre. */
  execute(): Observable<TaxHolder[]> {
    return this.repository
      .holders()
      .pipe(
        map((items) =>
          [...items].sort(
            (a, b) => Number(b.isSelf) - Number(a.isSelf) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
          ),
        ),
      );
  }
}

@Injectable()
export class SaveTaxHolderUseCase {
  private readonly repository = inject(GmfRepository);

  execute(id: number | null, draft: TaxHolderDraft): Observable<TaxHolder> {
    const clean = { ...draft, name: draft.name.trim() };

    return id === null ? this.repository.createHolder(clean) : this.repository.updateHolder(id, clean);
  }
}

@Injectable()
export class DeleteTaxHolderUseCase {
  private readonly repository = inject(GmfRepository);

  execute(id: number): Observable<void> {
    return this.repository.deleteHolder(id);
  }
}

@Injectable()
export class GetAccountTaxTreatmentsUseCase {
  private readonly repository = inject(GmfRepository);

  execute(accountId: number): Observable<AccountTaxTreatments> {
    return this.repository.treatments(accountId);
  }
}

@Injectable()
export class SetAccountTaxTreatmentUseCase {
  private readonly repository = inject(GmfRepository);

  /** Registra el tratamiento desde una fecha; no crea movimientos ni recalcula GMF de meses anteriores. */
  execute(accountId: number, draft: TaxTreatmentDraft): Observable<AccountTaxTreatments> {
    return this.repository.setTreatment(accountId, { ...draft, note: cleanNote(draft.note) });
  }
}

@Injectable()
export class GetGmfMonthUseCase {
  private readonly repository = inject(GmfRepository);

  execute(month: CalendarMonth, accountId?: number): Observable<GmfMonth> {
    return accountId === undefined ? this.repository.month(month) : this.repository.month(month, accountId);
  }
}

@Injectable()
export class GetGmfPendingUseCase {
  private readonly repository = inject(GmfRepository);

  execute(): Observable<GmfPending> {
    return this.repository.pending();
  }
}

@Injectable()
export class SetGmfBaselineUseCase {
  private readonly repository = inject(GmfRepository);

  execute(draft: GmfBaselineDraft): Observable<GmfMonth> {
    return this.repository.setBaseline({ ...draft, note: cleanNote(draft.note) });
  }
}

@Injectable()
export class DeleteGmfBaselineUseCase {
  private readonly repository = inject(GmfRepository);

  execute(key: GmfBaselineKey): Observable<void> {
    return this.repository.deleteBaseline(key);
  }
}

@Injectable()
export class ConfirmGmfUseCase {
  private readonly repository = inject(GmfRepository);

  /** Confirma el cobro real (crea un solo gasto de impuestos), marca que no se cobró o vuelve a pendiente. */
  execute(transactionId: number, draft: GmfConfirmationDraft): Observable<GmfConfirmation> {
    return this.repository.confirm(transactionId, { ...draft, note: cleanNote(draft.note) });
  }
}

@Injectable()
export class SetGmfOperationExemptionUseCase {
  private readonly repository = inject(GmfRepository);

  execute(transactionId: number, draft: GmfOperationExemptionDraft): Observable<void> {
    const reference = draft.legalReference?.trim() ?? '';

    return this.repository.setOperationExemption(transactionId, {
      kind: draft.kind,
      legalReference: draft.kind === null ? null : reference || null,
    });
  }
}

@Injectable()
export class CreateGmfStandaloneChargeUseCase {
  private readonly repository = inject(GmfRepository);

  execute(draft: GmfStandaloneChargeDraft, idempotencyKey: string): Observable<GmfCharge> {
    return this.repository.createStandaloneCharge({ ...draft, note: cleanNote(draft.note) }, idempotencyKey);
  }
}

@Injectable()
export class DeleteGmfStandaloneChargeUseCase {
  private readonly repository = inject(GmfRepository);

  execute(id: number): Observable<void> {
    return this.repository.deleteStandaloneCharge(id);
  }
}

@Injectable()
export class SaveGmfRefundUseCase {
  private readonly repository = inject(GmfRepository);

  execute(id: number | null, draft: GmfRefundDraft): Observable<GmfRefund> {
    return this.repository.saveRefund(id, { ...draft, note: cleanNote(draft.note) });
  }
}

@Injectable()
export class DeleteGmfRefundUseCase {
  private readonly repository = inject(GmfRepository);

  execute(id: number): Observable<void> {
    return this.repository.deleteRefund(id);
  }
}

/** Todos los casos de uso del GMF, para registrarlos de una vez. */
export const GMF_USE_CASES = [
  ListTaxHoldersUseCase,
  SaveTaxHolderUseCase,
  DeleteTaxHolderUseCase,
  GetAccountTaxTreatmentsUseCase,
  SetAccountTaxTreatmentUseCase,
  GetGmfMonthUseCase,
  GetGmfPendingUseCase,
  SetGmfBaselineUseCase,
  DeleteGmfBaselineUseCase,
  ConfirmGmfUseCase,
  SetGmfOperationExemptionUseCase,
  CreateGmfStandaloneChargeUseCase,
  DeleteGmfStandaloneChargeUseCase,
  SaveGmfRefundUseCase,
  DeleteGmfRefundUseCase,
];
