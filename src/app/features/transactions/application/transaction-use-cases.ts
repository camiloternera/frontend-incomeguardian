import { Injectable, inject } from '@angular/core';
import { Observable, map, of } from 'rxjs';
import {
  BulkCategorizeResult,
  CategorySuggestion,
  ExchangeRate,
  LastAccounts,
  StoredDraft,
  StoredDraftInput,
  InstallmentPreview,
  InstallmentPreviewRequest,
  Transaction,
  TransactionAccountOption,
  TransactionCategoryOption,
  TransactionDraft,
  TransactionPage,
  TransactionQuery,
  TransactionRange,
  TransactionSummary,
  TransactionType,
  GmfChargeAction,
} from '../domain/transaction';
import {
  ExchangeRateRepository,
  StoredDraftRepository,
  TransactionAccountOptionsRepository,
  TransactionCategoryOptionsRepository,
  TransactionBudgetImpactRepository,
  TransactionLowAmountImpactRepository,
  TransactionGmfPreviewRepository,
  TransactionRepository,
  CardReferenceRateRepository,
} from '../domain/transaction.repository';
import { CardReferenceRate } from '../domain/financing-terms';
import { BudgetPlanImpactItem, BudgetPlanImpactRequest } from '../domain/budget-plan-impact';
import { LowAmountImpactItem, LowAmountImpactRequest } from '../domain/low-amount-impact';
import { GmfPreview, GmfPreviewRequest } from '../domain/gmf-preview';

/** Ordena por nombre sin distinguir mayúsculas ni tildes. */
function byName<T extends { name: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** Recorta la descripción y la deja en null si queda vacía. */
function trimmed(draft: TransactionDraft): TransactionDraft {
  const description = draft.description?.trim() || null;
  return { ...draft, description };
}

@Injectable()
export class ListTransactionsUseCase {
  private readonly repository = inject(TransactionRepository);

  execute(query: TransactionQuery): Observable<TransactionPage> {
    return this.repository.list(query);
  }
}

@Injectable()
export class SummarizeTransactionsUseCase {
  private readonly repository = inject(TransactionRepository);

  execute(range: TransactionRange): Observable<TransactionSummary> {
    return this.repository.summary(range);
  }
}

@Injectable()
export class CreateTransactionUseCase {
  private readonly repository = inject(TransactionRepository);

  /** `idempotencyKey`: la misma en los reintentos de este movimiento, una nueva para el siguiente. */
  execute(draft: TransactionDraft, idempotencyKey?: string): Observable<Transaction> {
    return this.repository.create(trimmed(draft), idempotencyKey);
  }
}

@Injectable()
export class UpdateTransactionUseCase {
  private readonly repository = inject(TransactionRepository);

  execute(id: number, draft: TransactionDraft): Observable<Transaction> {
    return this.repository.update(id, trimmed(draft));
  }
}

@Injectable()
export class DeleteTransactionUseCase {
  private readonly repository = inject(TransactionRepository);

  /** `gmfCharge`: qué pasa con el GMF confirmado (fase 09); solo cuando el backend lo pide. */
  execute(id: number, gmfCharge?: GmfChargeAction | null): Observable<void> {
    return gmfCharge ? this.repository.remove(id, gmfCharge) : this.repository.remove(id);
  }
}

@Injectable()
export class GetTransactionUseCase {
  private readonly repository = inject(TransactionRepository);

  execute(id: number): Observable<Transaction> {
    return this.repository.get(id);
  }
}

@Injectable()
export class PreviewInstallmentsUseCase {
  private readonly repository = inject(TransactionRepository);

  execute(request: InstallmentPreviewRequest): Observable<InstallmentPreview> {
    return this.repository.previewInstallments(request);
  }
}

@Injectable()
export class GetCardReferenceRateUseCase {
  private readonly repository = inject(CardReferenceRateRepository);

  /** Tasa de referencia de la tarjeta para el día de la compra; se sugiere, nunca se impone. */
  execute(cardId: number, day: string): Observable<CardReferenceRate> {
    return this.repository.reference(cardId, day);
  }
}

@Injectable()
export class GetExchangeRateUseCase {
  private readonly repository = inject(ExchangeRateRepository);

  /** TRM vigente para la fecha `YYYY-MM-DD`; hoy en Colombia si se omite. */
  execute(date?: string): Observable<ExchangeRate> {
    return this.repository.trm(date);
  }
}

@Injectable()
export class ListTransactionAccountOptionsUseCase {
  private readonly repository = inject(TransactionAccountOptionsRepository);

  /** Todas las cuentas ordenadas por nombre; el formulario decide cuáles se pueden elegir. */
  execute(): Observable<TransactionAccountOption[]> {
    return this.repository.list().pipe(map(byName));
  }
}

@Injectable()
export class CategorizeTransactionUseCase {
  private readonly repository = inject(TransactionRepository);

  /** Cambia solo la categoría del movimiento; `null` lo deja sin categoría. */
  execute(id: number, categoryId: number | null): Observable<Transaction> {
    return this.repository.categorize(id, categoryId);
  }
}

@Injectable()
export class CreateTransactionCategoryUseCase {
  private readonly repository = inject(TransactionCategoryOptionsRepository);

  /** Crea una categoría del tipo del movimiento sin salir del formulario. */
  execute(type: TransactionType, name: string): Observable<TransactionCategoryOption> {
    return this.repository.create(type, name.trim());
  }
}

@Injectable()
export class ListTransactionCategoryOptionsUseCase {
  private readonly repository = inject(TransactionCategoryOptionsRepository);

  /** Categorías del tipo de movimiento pedido (o todas), ordenadas por nombre. */
  execute(type?: TransactionType): Observable<TransactionCategoryOption[]> {
    return this.repository.list(type).pipe(map(byName));
  }
}

@Injectable()
export class CategorizeTransactionsUseCase {
  private readonly repository = inject(TransactionRepository);

  /** Misma categoría (o ninguna) para todos; si alguno no la admite, no cambia ninguno. */
  execute(ids: readonly number[], categoryId: number | null): Observable<BulkCategorizeResult> {
    return this.repository.categorizeMany([...new Set(ids)], categoryId);
  }
}

/** Descripción comparable: sin espacios de sobra y en minúsculas, como la normaliza el backend. */
export function normalizeDescription(description: string | null | undefined): string {
  return (description ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

@Injectable()
export class SuggestCategoryUseCase {
  private readonly repository = inject(TransactionRepository);

  /** Sugerencia desde el historial propio; null sin descripción. Nunca se aplica sola. */
  execute(type: 'income' | 'expense', description: string | null): Observable<CategorySuggestion | null> {
    const text = (description ?? '').replace(/\s+/g, ' ').trim();

    return text ? this.repository.suggestCategory(type, text) : of(null);
  }
}

@Injectable()
export class GetLastAccountsUseCase {
  private readonly repository = inject(TransactionRepository);

  execute(): Observable<LastAccounts> {
    return this.repository.lastAccounts();
  }
}

/** Recorta la descripción del borrador y la deja en null si queda vacía. */
function trimmedInput(input: StoredDraftInput): StoredDraftInput {
  return { ...input, description: input.description?.trim() || null };
}

@Injectable()
export class ListStoredDraftsUseCase {
  private readonly repository = inject(StoredDraftRepository);

  execute(): Observable<StoredDraft[]> {
    return this.repository.list();
  }
}

@Injectable()
export class SaveStoredDraftUseCase {
  private readonly repository = inject(StoredDraftRepository);

  /** Crea el borrador, o reemplaza sus datos si ya tiene id. */
  execute(input: StoredDraftInput, id: number | null = null): Observable<StoredDraft> {
    return id === null ? this.repository.create(trimmedInput(input)) : this.repository.update(id, trimmedInput(input));
  }
}

@Injectable()
export class DeleteStoredDraftUseCase {
  private readonly repository = inject(StoredDraftRepository);

  execute(id: number): Observable<void> {
    return this.repository.remove(id);
  }
}

@Injectable()
export class ConfirmStoredDraftUseCase {
  private readonly repository = inject(StoredDraftRepository);

  /** Registra el borrador con los datos finales; reintentarlo devuelve el mismo movimiento. */
  execute(id: number, draft: TransactionDraft): Observable<Transaction> {
    return this.repository.confirm(id, trimmed(draft));
  }
}

@Injectable()
export class GetBudgetPlanImpactUseCase {
  private readonly repository = inject(TransactionBudgetImpactRepository);

  /** Presupuestos que afectaría el movimiento, por mes y luego por nombre. Solo consulta: no guarda nada. */
  execute(request: BudgetPlanImpactRequest): Observable<BudgetPlanImpactItem[]> {
    return this.repository
      .impact(request)
      .pipe(
        map((items) =>
          [...items].sort(
            (a, b) => a.year * 12 + a.month - (b.year * 12 + b.month) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
          ),
        ),
      );
  }
}

@Injectable()
export class GetLowAmountImpactUseCase {
  private readonly repository = inject(TransactionLowAmountImpactRepository);

  /** Cuentas de bajo monto que tocaría el movimiento. Solo consulta: no guarda ni bloquea nada. */
  execute(request: LowAmountImpactRequest): Observable<LowAmountImpactItem[]> {
    return this.repository.impact(request);
  }
}

@Injectable()
export class GetGmfPreviewUseCase {
  private readonly repository = inject(TransactionGmfPreviewRepository);

  /** GMF estimado del movimiento (fase 09). Solo consulta: no guarda ni bloquea nada. */
  execute(request: GmfPreviewRequest): Observable<GmfPreview> {
    return this.repository.preview(request);
  }
}
