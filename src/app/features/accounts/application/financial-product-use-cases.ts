import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import {
  AccountProducts,
  CalendarMonth,
  DebitBaselineDraft,
  ExemptionKind,
  FinancialInstitution,
  FinancialInstitutionDraft,
  FinancialParameter,
  FinancialProductOption,
  LowAmountStatus,
  PARAMETER_CODES,
  ProductChangeDraft,
} from '../domain/financial-product';
import { FinancialProductRepository } from '../domain/financial-product.repository';

@Injectable()
export class ListFinancialInstitutionsUseCase {
  private readonly repository = inject(FinancialProductRepository);

  /** Entidades visibles, por nombre (sin distinguir mayúsculas ni tildes). */
  execute(): Observable<FinancialInstitution[]> {
    return this.repository
      .institutions()
      .pipe(map((items) => [...items].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))));
  }
}

@Injectable()
export class CreateFinancialInstitutionUseCase {
  private readonly repository = inject(FinancialProductRepository);

  execute(draft: FinancialInstitutionDraft): Observable<FinancialInstitution> {
    return this.repository.createInstitution({ ...draft, name: draft.name.trim() });
  }
}

@Injectable()
export class ListFinancialProductsUseCase {
  private readonly repository = inject(FinancialProductRepository);

  execute(): Observable<FinancialProductOption[]> {
    return this.repository.products();
  }
}

@Injectable()
export class GetLowAmountParametersUseCase {
  private readonly repository = inject(FinancialProductRepository);

  /** Parámetros de un depósito de bajo monto vigentes el día `YYYY-MM-DD` (UVT y límites); los demás se omiten. */
  execute(day: string): Observable<FinancialParameter[]> {
    const codes: readonly string[] = Object.values(PARAMETER_CODES);

    return this.repository.parameters(day).pipe(map((items) => items.filter((item) => codes.includes(item.code))));
  }
}

@Injectable()
export class GetAccountProductsUseCase {
  private readonly repository = inject(FinancialProductRepository);

  execute(accountId: number): Observable<AccountProducts> {
    return this.repository.accountProducts(accountId);
  }
}

@Injectable()
export class ChangeAccountProductUseCase {
  private readonly repository = inject(FinancialProductRepository);

  /** Cambia el producto desde una fecha; no crea movimientos ni cambia el saldo. */
  execute(accountId: number, draft: ProductChangeDraft): Observable<AccountProducts> {
    return this.repository.changeProduct(accountId, draft);
  }
}

@Injectable()
export class GetLowAmountStatusUseCase {
  private readonly repository = inject(FinancialProductRepository);

  /** Estado del mes indicado; sin mes, el mes en curso. */
  execute(accountId: number, month?: CalendarMonth): Observable<LowAmountStatus> {
    return this.repository.lowAmount(accountId, month);
  }
}

@Injectable()
export class SetDebitBaselineUseCase {
  private readonly repository = inject(FinancialProductRepository);

  execute(accountId: number, draft: DebitBaselineDraft): Observable<LowAmountStatus> {
    const note = draft.note?.trim() ?? '';

    return this.repository.setBaseline(accountId, { ...draft, note: note || null });
  }
}

@Injectable()
export class DeleteDebitBaselineUseCase {
  private readonly repository = inject(FinancialProductRepository);

  execute(accountId: number, month: CalendarMonth): Observable<LowAmountStatus> {
    return this.repository.deleteBaseline(accountId, month);
  }
}

@Injectable()
export class SetMovementExemptionUseCase {
  private readonly repository = inject(FinancialProductRepository);

  execute(accountId: number, transactionId: number, kind: ExemptionKind | null): Observable<LowAmountStatus> {
    return this.repository.setExemption(accountId, transactionId, kind);
  }
}

/** Todos los casos de uso de productos financieros, para registrarlos de una vez. */
export const FINANCIAL_PRODUCT_USE_CASES = [
  ListFinancialInstitutionsUseCase,
  CreateFinancialInstitutionUseCase,
  ListFinancialProductsUseCase,
  GetLowAmountParametersUseCase,
  GetAccountProductsUseCase,
  ChangeAccountProductUseCase,
  GetLowAmountStatusUseCase,
  SetDebitBaselineUseCase,
  DeleteDebitBaselineUseCase,
  SetMovementExemptionUseCase,
];
