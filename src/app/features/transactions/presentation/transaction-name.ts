import { Transaction } from '../domain/transaction';

type NamedTransaction = Pick<Transaction, 'description' | 'type' | 'isCardAdvance' | 'parentTransactionId'> &
  Partial<Pick<Transaction, 'taxNature'>>;

/**
 * Clave de traducción con la que se nombra un movimiento sin descripción: la comisión de un avance,
 * un avance o, en cualquier otro caso, su tipo.
 */
export function transactionNameKey(transaction: NamedTransaction): string {
  // Fase 09: el cobro o el reintegro del GMF se nombran por lo que son, tengan o no movimiento original.
  if (transaction.taxNature === 'gmfCharge' || transaction.taxNature === 'gmfRefund') {
    return `transactions.list.${transaction.taxNature}`;
  }

  if (transaction.parentTransactionId !== null) {
    return 'transactions.list.feeOf';
  }

  return transaction.isCardAdvance ? 'transactions.list.advance' : `transactions.types.${transaction.type}`;
}

/** Nombre visible de un movimiento: su descripción o, si no tiene, lo que es. */
export function transactionName(transaction: NamedTransaction, translate: (key: string) => string): string {
  return transaction.description || translate(transactionNameKey(transaction));
}
