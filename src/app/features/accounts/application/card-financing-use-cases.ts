import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  AmortizationMethod,
  CardFinancing,
  CardInterestRateDraft,
  CardRatesHistory,
  PreexistingDebtDraft,
  PreexistingDebtResult,
  PrepaymentDraft,
  PrepaymentResult,
  ScheduleHistory,
} from '../domain/card-financing';
import { CardFinancingRepository, FinancingCategoryOption, FinancingCategoryRepository } from '../domain/card-financing.repository';

@Injectable()
export class GetCardFinancingUseCase {
  private readonly repository = inject(CardFinancingRepository);

  execute(accountId: number): Observable<CardFinancing> {
    return this.repository.financing(accountId);
  }
}

@Injectable()
export class SetCardDefaultMethodUseCase {
  private readonly repository = inject(CardFinancingRepository);

  execute(accountId: number, method: AmortizationMethod): Observable<CardRatesHistory> {
    return this.repository.setDefaultMethod(accountId, method);
  }
}

@Injectable()
export class GetCardRatesUseCase {
  private readonly repository = inject(CardFinancingRepository);

  execute(accountId: number): Observable<CardRatesHistory> {
    return this.repository.rates(accountId);
  }
}

@Injectable()
export class AddCardRateUseCase {
  private readonly repository = inject(CardFinancingRepository);

  execute(accountId: number, draft: CardInterestRateDraft): Observable<CardRatesHistory> {
    return this.repository.addRate(accountId, draft);
  }
}

@Injectable()
export class DeleteCardRateUseCase {
  private readonly repository = inject(CardFinancingRepository);

  execute(accountId: number, rateId: number): Observable<CardRatesHistory> {
    return this.repository.deleteRate(accountId, rateId);
  }
}

/** Limpia la descripción: sin texto se envía como ausente. */
function trimmedDebt(draft: PreexistingDebtDraft): PreexistingDebtDraft {
  const description = draft.description?.trim() ?? '';

  return { ...draft, description: description || null };
}

@Injectable()
export class PreviewPreexistingDebtUseCase {
  private readonly repository = inject(CardFinancingRepository);

  execute(accountId: number, draft: PreexistingDebtDraft): Observable<PreexistingDebtResult> {
    return this.repository.previewPreexistingDebt(accountId, trimmedDebt(draft));
  }
}

@Injectable()
export class CreatePreexistingDebtUseCase {
  private readonly repository = inject(CardFinancingRepository);

  /** `idempotencyKey`: la misma en los reintentos de esta deuda. */
  execute(accountId: number, draft: PreexistingDebtDraft, idempotencyKey: string): Observable<PreexistingDebtResult> {
    return this.repository.createPreexistingDebt(accountId, trimmedDebt(draft), idempotencyKey);
  }
}

@Injectable()
export class DeletePreexistingDebtUseCase {
  private readonly repository = inject(CardFinancingRepository);

  execute(accountId: number, transactionId: number): Observable<void> {
    return this.repository.deletePreexistingDebt(accountId, transactionId);
  }
}

@Injectable()
export class PreviewPrepaymentUseCase {
  private readonly repository = inject(CardFinancingRepository);

  execute(accountId: number, transactionId: number, draft: PrepaymentDraft): Observable<PrepaymentResult> {
    return this.repository.previewPrepayment(accountId, transactionId, draft);
  }
}

@Injectable()
export class ApplyPrepaymentUseCase {
  private readonly repository = inject(CardFinancingRepository);

  /** Registra el abono tras la confirmación explícita. `idempotencyKey`: la misma en los reintentos de este abono. */
  execute(
    accountId: number,
    transactionId: number,
    draft: PrepaymentDraft,
    idempotencyKey: string,
  ): Observable<PrepaymentResult> {
    return this.repository.applyPrepayment(accountId, transactionId, draft, idempotencyKey);
  }
}

@Injectable()
export class ConfirmBankScheduleUseCase {
  private readonly repository = inject(CardFinancingRepository);

  execute(accountId: number, transactionId: number, installments: number): Observable<ScheduleHistory> {
    return this.repository.confirmSchedule(accountId, transactionId, installments);
  }
}

@Injectable()
export class GetScheduleHistoryUseCase {
  private readonly repository = inject(CardFinancingRepository);

  execute(accountId: number, transactionId: number): Observable<ScheduleHistory> {
    return this.repository.scheduleHistory(accountId, transactionId);
  }
}

@Injectable()
export class ListFinancingCategoriesUseCase {
  private readonly repository = inject(FinancingCategoryRepository);

  /** Categorías de gasto activas para la deuda preexistente (opcional). */
  execute(): Observable<FinancingCategoryOption[]> {
    return this.repository.expenseCategories();
  }
}

/** Todos los casos de uso de la financiación de la tarjeta, para registrarlos de una vez. */
export const CARD_FINANCING_USE_CASES = [
  GetCardFinancingUseCase,
  SetCardDefaultMethodUseCase,
  GetCardRatesUseCase,
  AddCardRateUseCase,
  DeleteCardRateUseCase,
  PreviewPreexistingDebtUseCase,
  CreatePreexistingDebtUseCase,
  DeletePreexistingDebtUseCase,
  PreviewPrepaymentUseCase,
  ApplyPrepaymentUseCase,
  ConfirmBankScheduleUseCase,
  GetScheduleHistoryUseCase,
  ListFinancingCategoriesUseCase,
];
