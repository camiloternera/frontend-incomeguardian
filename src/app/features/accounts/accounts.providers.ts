import { Provider } from '@angular/core';
import {
  ClearCardInterestUseCase,
  ConfirmCardInterestUseCase,
  CreateAccountUseCase,
  DeactivateAccountUseCase,
  GetAccountUseCase,
  GetCardStatementUseCase,
  ListAccountKindsUseCase,
  ListAccountsUseCase,
  UpdateAccountUseCase,
} from './application/account-use-cases';
import { CARD_FINANCING_USE_CASES } from './application/card-financing-use-cases';
import { FINANCIAL_PRODUCT_USE_CASES } from './application/financial-product-use-cases';
import { GMF_USE_CASES } from './application/gmf-use-cases';
import { GmfRepository } from './domain/gmf.repository';
import { RECONCILIATION_USE_CASES } from './application/reconciliation-use-cases';
import { ReconciliationRepository } from './domain/reconciliation.repository';
import { ReconciliationHttpRepository } from './infrastructure/reconciliation-http.repository';
import { GmfHttpRepository } from './infrastructure/gmf-http.repository';
import { AccountKindRepository, AccountRepository } from './domain/account.repository';
import { CardFinancingRepository, FinancingCategoryRepository } from './domain/card-financing.repository';
import { FinancialProductRepository } from './domain/financial-product.repository';
import { FinancialProductHttpRepository } from './infrastructure/financial-product-http.repository';
import { CardFinancingHttpRepository, FinancingCategoryHttpRepository } from './infrastructure/card-financing-http.repository';
import { AccountHttpRepository, AccountKindHttpRepository } from './infrastructure/account-http.repository';

/**
 * Enlaza los puertos de cuentas con sus adaptadores. Se registra en `accounts.routes.ts`
 * para que los adaptadores queden dentro del chunk diferido.
 */
export function provideAccounts(): Provider[] {
  return [
    { provide: AccountRepository, useClass: AccountHttpRepository },
    { provide: AccountKindRepository, useClass: AccountKindHttpRepository },
    { provide: CardFinancingRepository, useClass: CardFinancingHttpRepository },
    { provide: FinancingCategoryRepository, useClass: FinancingCategoryHttpRepository },
    { provide: FinancialProductRepository, useClass: FinancialProductHttpRepository },
    { provide: GmfRepository, useClass: GmfHttpRepository },
    { provide: ReconciliationRepository, useClass: ReconciliationHttpRepository },
    ListAccountKindsUseCase,
    ListAccountsUseCase,
    GetAccountUseCase,
    CreateAccountUseCase,
    UpdateAccountUseCase,
    DeactivateAccountUseCase,
    GetCardStatementUseCase,
    ConfirmCardInterestUseCase,
    ClearCardInterestUseCase,
    ...CARD_FINANCING_USE_CASES,
    ...FINANCIAL_PRODUCT_USE_CASES,
    ...GMF_USE_CASES,
    ...RECONCILIATION_USE_CASES,
  ];
}
