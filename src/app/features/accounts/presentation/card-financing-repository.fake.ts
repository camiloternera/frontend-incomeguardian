import { Observable, of, throwError } from 'rxjs';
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

/** Financiación de una tarjeta sin compras ni tasas. */
export function emptyFinancing(accountId = 9): CardFinancing {
  return {
    accountId,
    currency: 'COP',
    currentReferenceRate: null,
    defaultAmortizationMethod: 'fixedPayment',
    openingBalance: { openingDebt: 0, detailedPrincipal: 0, detailedBilledInterest: 0, residual: 0, isReconciled: true },
    totals: {
      pendingPrincipal: 0,
      projectedInterest: 0,
      confirmedInterest: 0,
      pendingConfirmationInterest: 0,
      remainingInstallments: 0,
      incompleteProjections: 0,
    },
    purchases: [],
  };
}

/** Comparación antes/después de un abono a capital de 100.000 que reduce el plazo. */
export function samplePrepayment(overrides: Partial<PrepaymentResult> = {}): PrepaymentResult {
  return {
    transactionId: 41,
    kind: 'principal',
    strategy: 'reduceTerm',
    amount: 100000,
    prepaidInstallments: null,
    before: { principal: 300000, installments: 6, projectedInterest: 12000, nextInstallmentAmount: 52000, lastStatementDate: '2027-05-15' },
    after: { principal: 200000, installments: 4, projectedInterest: 6000, nextInstallmentAmount: 52000, lastStatementDate: '2027-03-15' },
    interestSaved: 6000,
    projectionIncomplete: false,
    scheduleStatus: 'confirmed',
    beforeSchedule: [],
    afterSchedule: [],
    prepaymentId: null,
    paymentTransactionId: null,
    ...overrides,
  };
}

/** Financiación en memoria para los tests de presentation; anota cada llamada. `failWith` fuerza el siguiente error. */
export class FakeCardFinancingRepository extends CardFinancingRepository {
  financingResult: CardFinancing = emptyFinancing();
  ratesResult: CardRatesHistory = { accountId: 9, currentRate: null, defaultAmortizationMethod: 'fixedPayment', rates: [] };
  debtResult: PreexistingDebtResult = {
    transactionId: null,
    pendingPrincipal: 0,
    projectedInterest: 0,
    projectionIncomplete: false,
    financing: null,
    schedule: [],
    openingBalance: { openingDebt: 0, detailedPrincipal: 0, detailedBilledInterest: 0, residual: 0, isReconciled: true },
  };
  prepaymentResult: PrepaymentResult = samplePrepayment();
  historyResult: ScheduleHistory = { transactionId: 41, scheduleStatus: 'confirmed', prepayments: [], revisions: [] };
  failWith: unknown = null;
  calls: { action: string; accountId: number; args?: unknown }[] = [];

  financing(accountId: number): Observable<CardFinancing> {
    this.calls.push({ action: 'financing', accountId });
    return this.respond(() => this.financingResult);
  }

  setDefaultMethod(accountId: number, method: AmortizationMethod): Observable<CardRatesHistory> {
    this.calls.push({ action: 'setDefaultMethod', accountId, args: method });
    return this.respond(() => {
      this.financingResult = { ...this.financingResult, defaultAmortizationMethod: method };
      return { ...this.ratesResult, defaultAmortizationMethod: method };
    });
  }

  rates(accountId: number): Observable<CardRatesHistory> {
    this.calls.push({ action: 'rates', accountId });
    return this.respond(() => this.ratesResult);
  }

  addRate(accountId: number, draft: CardInterestRateDraft): Observable<CardRatesHistory> {
    this.calls.push({ action: 'addRate', accountId, args: draft });
    return this.respond(() => this.ratesResult);
  }

  deleteRate(accountId: number, rateId: number): Observable<CardRatesHistory> {
    this.calls.push({ action: 'deleteRate', accountId, args: rateId });
    return this.respond(() => this.ratesResult);
  }

  previewPreexistingDebt(accountId: number, draft: PreexistingDebtDraft): Observable<PreexistingDebtResult> {
    this.calls.push({ action: 'previewDebt', accountId, args: draft });
    return this.respond(() => this.debtResult);
  }

  /** Claves de idempotencia recibidas al registrar deudas y abonos, en orden. */
  readonly keys: string[] = [];

  createPreexistingDebt(accountId: number, draft: PreexistingDebtDraft, idempotencyKey: string): Observable<PreexistingDebtResult> {
    this.keys.push(idempotencyKey);
    this.calls.push({ action: 'createDebt', accountId, args: draft });
    return this.respond(() => ({ ...this.debtResult, transactionId: 99 }));
  }

  deletePreexistingDebt(accountId: number, transactionId: number): Observable<void> {
    this.calls.push({ action: 'deleteDebt', accountId, args: transactionId });
    return this.respond(() => undefined);
  }

  previewPrepayment(accountId: number, transactionId: number, draft: PrepaymentDraft): Observable<PrepaymentResult> {
    this.calls.push({ action: 'previewPrepayment', accountId, args: { transactionId, draft } });
    return this.respond(() => this.prepaymentResult);
  }

  applyPrepayment(accountId: number, transactionId: number, draft: PrepaymentDraft, idempotencyKey: string): Observable<PrepaymentResult> {
    this.keys.push(idempotencyKey);
    this.calls.push({ action: 'applyPrepayment', accountId, args: { transactionId, draft } });
    return this.respond(() => ({ ...this.prepaymentResult, prepaymentId: 7, paymentTransactionId: 70 }));
  }

  confirmSchedule(accountId: number, transactionId: number, installments: number): Observable<ScheduleHistory> {
    this.calls.push({ action: 'confirmSchedule', accountId, args: { transactionId, installments } });
    return this.respond(() => ({ ...this.historyResult, scheduleStatus: 'confirmed' }));
  }

  scheduleHistory(accountId: number, transactionId: number): Observable<ScheduleHistory> {
    this.calls.push({ action: 'scheduleHistory', accountId, args: transactionId });
    return this.respond(() => this.historyResult);
  }

  /** Llamadas de una acción, en orden. */
  callsOf(action: string): { action: string; accountId: number; args?: unknown }[] {
    return this.calls.filter((call) => call.action === action);
  }

  private respond<T>(value: () => T): Observable<T> {
    const error = this.failWith;
    this.failWith = null;

    return error ? throwError(() => error) : of(value());
  }
}

/** Categorías de gasto en memoria. */
export class FakeFinancingCategoryRepository extends FinancingCategoryRepository {
  categories: FinancingCategoryOption[] = [{ id: 3, name: 'Hogar' }];

  expenseCategories(): Observable<FinancingCategoryOption[]> {
    return of(this.categories);
  }
}
