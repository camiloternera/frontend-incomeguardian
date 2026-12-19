import { Provider } from '@angular/core';
import {
  CategorizeTransactionUseCase,
  CategorizeTransactionsUseCase,
  ConfirmStoredDraftUseCase,
  DeleteStoredDraftUseCase,
  GetLastAccountsUseCase,
  ListStoredDraftsUseCase,
  SaveStoredDraftUseCase,
  SuggestCategoryUseCase,
  CreateTransactionCategoryUseCase,
  CreateTransactionUseCase,
  DeleteTransactionUseCase,
  GetExchangeRateUseCase,
  GetTransactionUseCase,
  PreviewInstallmentsUseCase,
  SummarizeTransactionsUseCase,
  UpdateTransactionUseCase,
  ListTransactionAccountOptionsUseCase,
  ListTransactionCategoryOptionsUseCase,
  ListTransactionsUseCase,
} from './application/transaction-use-cases';
import {
  ExchangeRateRepository,
  StoredDraftRepository,
  TransactionAccountOptionsRepository,
  TransactionCategoryOptionsRepository,
  TransactionRepository,
} from './domain/transaction.repository';
import {
  ExchangeRateHttpRepository,
  StoredDraftHttpRepository,
  TransactionAccountOptionsHttpRepository,
  TransactionCategoryOptionsHttpRepository,
  TransactionHttpRepository,
} from './infrastructure/transaction-http.repository';

/** Casos de uso del dominio; los tests los registran junto con puertos falsos. */
export const TRANSACTION_USE_CASES: Provider[] = [
  ListTransactionsUseCase,
  SummarizeTransactionsUseCase,
  CreateTransactionUseCase,
  UpdateTransactionUseCase,
  DeleteTransactionUseCase,
  GetTransactionUseCase,
  PreviewInstallmentsUseCase,
  GetExchangeRateUseCase,
  ListTransactionAccountOptionsUseCase,
  ListTransactionCategoryOptionsUseCase,
  CategorizeTransactionUseCase,
  CreateTransactionCategoryUseCase,
  CategorizeTransactionsUseCase,
  SuggestCategoryUseCase,
  GetLastAccountsUseCase,
  ListStoredDraftsUseCase,
  SaveStoredDraftUseCase,
  DeleteStoredDraftUseCase,
  ConfirmStoredDraftUseCase,
];

/**
 * Enlaza los puertos de movimientos con sus adaptadores. Se registra en `transactions.routes.ts`
 * para que los adaptadores queden dentro del chunk diferido.
 */
export function provideTransactions(): Provider[] {
  return [
    { provide: TransactionRepository, useClass: TransactionHttpRepository },
    { provide: TransactionAccountOptionsRepository, useClass: TransactionAccountOptionsHttpRepository },
    { provide: TransactionCategoryOptionsRepository, useClass: TransactionCategoryOptionsHttpRepository },
    { provide: ExchangeRateRepository, useClass: ExchangeRateHttpRepository },
    { provide: StoredDraftRepository, useClass: StoredDraftHttpRepository },
    ...TRANSACTION_USE_CASES,
  ];
}
