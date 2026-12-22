import { Routes } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { accountsRoutes } from '../accounts.routes';
import { Account, AccountDraft, AccountKindOption } from '../domain/account';
import { AccountError, AccountErrorCode } from '../domain/account-error';
import { AccountKindRepository, AccountRepository } from '../domain/account.repository';
import { CardStatement } from '../domain/card-statement';
import { CardFinancingRepository, FinancingCategoryRepository } from '../domain/card-financing.repository';
import { FakeCardFinancingRepository, FakeFinancingCategoryRepository } from './card-financing-repository.fake';
import { FinancialProductRepository } from '../domain/financial-product.repository';
import { FakeFinancialProductRepository } from './financial-product-repository.fake';
import { GmfRepository } from '../domain/gmf.repository';
import { FakeGmfRepository } from './gmf-repository.fake';
import { ReconciliationRepository } from '../domain/reconciliation.repository';
import { FakeReconciliationRepository } from './reconciliation-repository.fake';
import { CardMonth } from '../domain/credit-card-calendar';

/** Repositorio en memoria para los tests de presentation; `failWith` fuerza el siguiente error. */
export class FakeAccountRepository extends AccountRepository {
  accounts: Account[] = [
    {
      id: 5,
      name: 'Visa 4417',
      // Cuenta normal con saldo negativo, como antes de las tarjetas; los tests de tarjetas agregan las suyas.
      kind: 'standard',
      accountKindId: 1,
      creditLimit: null,
      statementDay: null,
      paymentDay: null,
      availableCredit: null,
      nextStatementDate: null,
      nextPaymentDueDate: null,
      isCushion: false,
      financialInstitutionId: null,
      financialInstitution: null,
      financialProduct: null,
      lowAmount: null,
      warnings: [],
      initialBalance: -250000,
      currentBalance: -250000,
      currency: 'COP',
      currencyId: 1,
      isActive: true,
      hasTransactions: true,
      openingDate: '2026-10-20T00:00:00Z',
      createdAt: '2026-10-20T00:00:00Z',
      updatedAt: null,
    },
    {
      id: 2,
      name: 'Bancolombia',
      kind: 'standard',
      accountKindId: 1,
      creditLimit: null,
      statementDay: null,
      paymentDay: null,
      availableCredit: null,
      nextStatementDate: null,
      nextPaymentDueDate: null,
      isCushion: false,
      financialInstitutionId: null,
      financialInstitution: null,
      financialProduct: null,
      lowAmount: null,
      warnings: [],
      initialBalance: 1250000,
      currentBalance: 1250000,
      currency: 'COP',
      currencyId: 1,
      isActive: true,
      hasTransactions: false,
      openingDate: '2026-10-01T00:00:00Z',
      createdAt: '2026-10-01T00:00:00Z',
      updatedAt: null,
    },
    {
      id: 8,
      name: 'Wise',
      kind: 'standard',
      accountKindId: 1,
      creditLimit: null,
      statementDay: null,
      paymentDay: null,
      availableCredit: null,
      nextStatementDate: null,
      nextPaymentDueDate: null,
      isCushion: false,
      financialInstitutionId: null,
      financialInstitution: null,
      financialProduct: null,
      lowAmount: null,
      warnings: [],
      initialBalance: 320.5,
      currentBalance: 320.5,
      currency: 'USD',
      currencyId: 2,
      isActive: false,
      hasTransactions: false,
      openingDate: '2026-09-01T00:00:00Z',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-10-02T00:00:00Z',
    },
  ];
  /** Extracto que devuelve `statement`, con el mes pedido. */
  statementResult: CardStatement = {
    accountId: 5,
    month: { year: 2026, month: 11 },
    statementDay: 15,
    periodStart: '2026-10-16',
    periodEnd: '2026-11-15',
    paymentDueDate: '2026-12-02',
    total: 250000,
    paymentsTotal: 0,
    balanceDue: 250000,
    status: 'open',
    openingDebt: 250000,
    items: [],
    payments: [],
    previous: null,
    next: null,
    interest: {
      status: 'projected',
      projected: 0,
      confirmed: 0,
      estimated: 0,
      individuallyConfirmed: 0,
      statementBilledInterest: null,
      unallocated: 0,
      difference: null,
      statementConfirmedAt: null,
    },
    principal: 0,
    fees: 0,
    projectedTotal: 250000,
    confirmedTotal: 250000,
    isEstimated: false,
    canConfirmInterest: false,
  };
  /** Llamadas de confirmar o quitar intereses, en orden, para que los tests las comprueben. */
  interestCalls: { action: string; accountId: number; target: number | CardMonth; billedInterest?: number }[] = [];
  /** Cuántas veces se pidió un extracto. */
  statementCalls = 0;
  failWith: AccountError | null = null;
  /** Advertencias que el backend devolvería al guardar (p. ej. entidad repetida). */
  nextWarnings: string[] = [];
  lastDraft: AccountDraft | null = null;
  lastStatementMonth: CardMonth | undefined = undefined;

  list(): Observable<Account[]> {
    return this.respond(() => [...this.accounts]);
  }

  get(id: number): Observable<Account> {
    return this.respond(() => this.find(id));
  }

  create(draft: AccountDraft): Observable<Account> {
    this.lastDraft = draft;
    return this.respond(() =>
      this.fromDraft(99, draft, {
        isActive: true,
        hasTransactions: false,
        createdAt: '2026-10-31T00:00:00Z',
        updatedAt: null,
      }),
    );
  }

  update(id: number, draft: AccountDraft): Observable<Account> {
    this.lastDraft = draft;
    return this.respond(() => this.fromDraft(id, draft, this.find(id)));
  }

  deactivate(id: number): Observable<void> {
    return this.respond(() => {
      this.accounts = this.accounts.map((account) =>
        account.id === id ? { ...account, isActive: false } : account,
      );
    });
  }

  statement(id: number, month?: CardMonth): Observable<CardStatement> {
    this.lastStatementMonth = month;
    this.statementCalls++;
    return this.respond(() => ({ ...this.statementResult, accountId: id, month: month ?? this.statementResult.month }));
  }

  confirmInstallmentInterest(accountId: number, installmentId: number, billedInterest: number): Observable<void> {
    this.interestCalls.push({ action: 'confirmInstallment', accountId, target: installmentId, billedInterest });
    return this.respond(() => undefined);
  }

  clearInstallmentInterest(accountId: number, installmentId: number): Observable<void> {
    this.interestCalls.push({ action: 'clearInstallment', accountId, target: installmentId });
    return this.respond(() => undefined);
  }

  confirmStatementInterest(accountId: number, month: CardMonth, billedInterest: number): Observable<void> {
    this.interestCalls.push({ action: 'confirmStatement', accountId, target: month, billedInterest });
    return this.respond(() => undefined);
  }

  clearStatementInterest(accountId: number, month: CardMonth): Observable<void> {
    this.interestCalls.push({ action: 'clearStatement', accountId, target: month });
    return this.respond(() => undefined);
  }

  private fromDraft(
    id: number,
    draft: AccountDraft,
    rest: Pick<Account, 'isActive' | 'hasTransactions' | 'createdAt' | 'updatedAt'>,
  ): Account {
    return {
      id,
      ...draft,
      // Ids del catálogo falso de `@core/currencies/currency-catalog.testing`.
      currency: draft.currencyId === 2 ? 'USD' : 'COP',
      currentBalance: draft.initialBalance,
      availableCredit: draft.creditLimit === null ? null : draft.creditLimit + draft.initialBalance,
      nextStatementDate: null,
      nextPaymentDueDate: null,
      isCushion: false,
      lowAmount: null,
      ...rest,
      // `rest` puede ser la cuenta completa (al editar): lo de la fase 08 sale del borrador.
      financialInstitutionId: draft.financialInstitutionId ?? null,
      financialInstitution: null,
      // Una tarjeta siempre es `creditCard`; sin producto elegido queda sin clasificar.
      financialProduct: draft.kind === 'credit_card' ? 'creditCard' : (draft.financialProduct ?? null),
      warnings: this.nextWarnings,
    };
  }

  private find(id: number): Account {
    const account = this.accounts.find((item) => item.id === id);

    if (!account) {
      throw new AccountError('Not found', AccountErrorCode.NotFound);
    }

    return account;
  }

  private respond<T>(value: () => T): Observable<T> {
    const error = this.failWith;
    this.failWith = null;

    if (error) {
      return throwError(() => error);
    }

    try {
      return of(value());
    } catch (thrown) {
      return throwError(() => thrown);
    }
  }
}

/** El catálogo de tipos que devuelve hoy el backend: 1 cuenta normal, 2 tarjeta. */
export const FAKE_ACCOUNT_KINDS: AccountKindOption[] = [
  { id: 1, code: 'standard', name: 'Cuenta' },
  { id: 2, code: 'credit_card', name: 'Tarjeta de crédito' },
];

/** Catálogo de tipos en memoria; `kinds` se puede reemplazar antes de crear el componente. */
export class FakeAccountKindRepository extends AccountKindRepository {
  kinds: AccountKindOption[] = [...FAKE_ACCOUNT_KINDS];

  list(): Observable<AccountKindOption[]> {
    return of(this.kinds);
  }
}

/** Las rutas reales del dominio montadas en `/accounts`, con el repositorio falso en lugar del HTTP. */
export function fakeAccountsRoutes(
  fake: FakeAccountRepository,
  kinds: FakeAccountKindRepository = new FakeAccountKindRepository(),
  financing: FakeCardFinancingRepository = new FakeCardFinancingRepository(),
  categories: FakeFinancingCategoryRepository = new FakeFinancingCategoryRepository(),
  products: FakeFinancialProductRepository = new FakeFinancialProductRepository(),
  gmf: FakeGmfRepository = new FakeGmfRepository(),
  reconciliations: FakeReconciliationRepository = new FakeReconciliationRepository(),
): Routes {
  const [root] = accountsRoutes;

  return [
    {
      path: 'accounts',
      children: [
        {
          ...root,
          providers: [
            ...(root.providers ?? []),
            { provide: AccountRepository, useValue: fake },
            { provide: AccountKindRepository, useValue: kinds },
            { provide: CardFinancingRepository, useValue: financing },
            { provide: FinancingCategoryRepository, useValue: categories },
            { provide: FinancialProductRepository, useValue: products },
            { provide: GmfRepository, useValue: gmf },
            { provide: ReconciliationRepository, useValue: reconciliations },
          ],
        },
      ],
    },
  ];
}
