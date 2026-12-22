import { Routes } from '@angular/router';
import { FakePeriodRepository, provideFakePeriods } from '@features/periods/testing';
import { Observable, of, switchMap, tap, throwError } from 'rxjs';
import {
  BulkCategorizeResult,
  CategorySuggestion,
  CurrencySummary,
  LastAccounts,
  StoredDraft,
  StoredDraftInput,
  ExchangeRate,
  InstallmentPreview,
  InstallmentPreviewRequest,
  Transaction,
  TransactionAccountOption,
  TransactionCategoryOption,
  TransactionCurrency,
  TransactionDraft,
  TransactionPage,
  TransactionQuery,
  TransactionRange,
  TransactionSummary,
  TransactionType,
  UNCATEGORIZED_FILTER,
  previewDestinationAmount,
  GmfChargeAction,
} from '../domain/transaction';
import {
  CardReferenceRateRepository,
  ExchangeRateRepository,
  StoredDraftRepository,
  TransactionAccountOptionsRepository,
  TransactionBudgetImpactRepository,
  TransactionLowAmountImpactRepository,
  TransactionGmfPreviewRepository,
  TransactionCategoryOptionsRepository,
  TransactionRepository,
} from '../domain/transaction.repository';
import { BudgetPlanImpactItem, BudgetPlanImpactRequest } from '../domain/budget-plan-impact';
import { LowAmountImpactItem, LowAmountImpactRequest } from '../domain/low-amount-impact';
import { GmfPreview, GmfPreviewRequest } from '../domain/gmf-preview';
import { CardReferenceRate } from '../domain/financing-terms';
import { TransactionError, TransactionErrorCode } from '../domain/transaction-error';
import { transactionsRoutes } from '../transactions.routes';

/** Devuelve el error pendiente (una sola vez) o el valor calculado. */
function respond<T>(owner: { failWith: unknown }, value: () => T): Observable<T> {
  const error = owner.failWith;
  owner.failWith = null;

  if (error) {
    return throwError(() => error);
  }

  try {
    return of(value());
  } catch (thrown) {
    return throwError(() => thrown);
  }
}

/** Cuentas en memoria: dos en pesos, una en dólares, una en euros y una desactivada. */
export class FakeTransactionAccountOptionsRepository extends TransactionAccountOptionsRepository {
  accounts: TransactionAccountOption[] = [
    { id: 2, name: 'Bancolombia', currency: 'COP', currentBalance: 1250000, isActive: true, isCreditCard: false, availableCredit: null, nextStatementDate: null },
    { id: 3, name: 'Nequi', currency: 'COP', currentBalance: 85000, isActive: true, isCreditCard: false, availableCredit: null, nextStatementDate: null },
    { id: 8, name: 'Wise', currency: 'USD', currentBalance: 320.5, isActive: true, isCreditCard: false, availableCredit: null, nextStatementDate: null },
    { id: 9, name: 'Revolut', currency: 'EUR', currentBalance: 40, isActive: true, isCreditCard: false, availableCredit: null, nextStatementDate: null },
    { id: 10, name: 'Davivienda', currency: 'COP', currentBalance: 0, isActive: false, isCreditCard: false, availableCredit: null, nextStatementDate: null },
  ];
  failWith: unknown = null;

  list(): Observable<TransactionAccountOption[]> {
    return respond(this, () => [...this.accounts]);
  }
}

/** Categorías en memoria de cada tipo; recuerda el último tipo pedido. */
export class FakeTransactionCategoryOptionsRepository extends TransactionCategoryOptionsRepository {
  categories: TransactionCategoryOption[] = [
    { id: 1, name: 'Mercado', type: 'expense', isActive: true, code: null },
    { id: 2, name: 'Salario', type: 'income', isActive: true, code: null },
    { id: 3, name: 'Transporte', type: 'expense', isActive: true, code: null },
    { id: 4, name: 'Ahorro', type: 'transfer', isActive: true, code: null },
    { id: 5, name: 'Arriendo viejo', type: 'expense', isActive: false, code: null },
  ];
  failWith: unknown = null;
  lastType: TransactionType | undefined = undefined;

  list(type?: TransactionType): Observable<TransactionCategoryOption[]> {
    this.lastType = type;

    return respond(this, () => this.categories.filter((category) => type === undefined || category.type === type));
  }

  /** Categorías creadas desde el formulario, en orden. */
  created: { type: TransactionType; name: string }[] = [];
  /** Error que devolverá la próxima creación. */
  createFailWith: unknown = null;

  create(type: TransactionType, name: string): Observable<TransactionCategoryOption> {
    this.created.push({ type, name });
    const failure = this.createFailWith;
    this.createFailWith = null;

    if (failure) {
      return throwError(() => failure);
    }

    const category: TransactionCategoryOption = {
      id: Math.max(0, ...this.categories.map((item) => item.id)) + 1,
      name,
      type,
      isActive: true,
      code: null,
    };
    this.categories = [...this.categories, category];

    return of(category);
  }
}

/** TRM en memoria: 3.950 pesos por dólar; recuerda las fechas consultadas. */
export class FakeExchangeRateRepository extends ExchangeRateRepository {
  rate: ExchangeRate = {
    base: 'USD',
    quote: 'COP',
    rate: 3950,
    validFrom: '2026-11-01',
    validTo: '2026-11-03',
    source: 'BanRep',
  };
  failWith: unknown = null;
  requestedDates: (string | undefined)[] = [];

  trm(date?: string): Observable<ExchangeRate> {
    this.requestedDates.push(date);

    return respond(this, () => this.rate);
  }
}

/** Movimientos en memoria; filtra y pagina como el backend y recuerda la última consulta y el último borrador. */
export class FakeTransactionRepository extends TransactionRepository {
  transactions: Transaction[] = [
    transaction(1, 'expense', 52300, { fromAccountId: 2, fromCurrency: 'COP', categoryId: 1, description: 'Mercado semanal' }),
    transaction(2, 'income', 4500000, { toAccountId: 2, toCurrency: 'COP', categoryId: 2, description: 'Salario' }),
    transaction(3, 'transfer', 400000, {
      fromAccountId: 2,
      toAccountId: 8,
      fromCurrency: 'COP',
      toCurrency: 'USD',
      destinationAmount: 101.27,
      exchangeRate: 3950,
      exchangeRateDate: '2026-11-02',
    }),
  ];
  failWith: unknown = null;
  lastQuery: TransactionQuery | null = null;
  /** Rangos pedidos al resumen, en orden. */
  summaryRanges: TransactionRange[] = [];
  /** Error que devolverá la próxima consulta del resumen; el listado usa `failWith`. */
  summaryFailWith: unknown = null;
  lastDraft: TransactionDraft | null = null;
  /** TRM con la que el falso calcula el monto destino de una transferencia entre monedas. */
  rate = 3950;

  constructor(private readonly accounts?: FakeTransactionAccountOptionsRepository) {
    super();
  }

  list(query: TransactionQuery): Observable<TransactionPage> {
    this.lastQuery = query;

    return respond(this, () => {
      const search = query.search?.trim().toLocaleLowerCase();
      const matching = this.transactions.filter(
        (item) =>
          (query.fromDate === undefined || item.date >= query.fromDate) &&
          (query.toDate === undefined || item.date <= query.toDate) &&
          (!search || (item.description ?? '').toLocaleLowerCase().includes(search)) &&
          (query.categoryId === undefined ||
            (query.categoryId === UNCATEGORIZED_FILTER
              ? item.categoryId === null && item.type !== 'transfer'
              : item.categoryId === query.categoryId)) &&
          (query.accountId === undefined ||
            item.fromAccountId === query.accountId || item.toAccountId === query.accountId),
      );
      const start = (query.page - 1) * query.pageSize;

      return {
        items: matching.slice(start, start + query.pageSize),
        page: query.page,
        pageSize: query.pageSize,
        totalItems: matching.length,
      };
    });
  }

  /** Suma como el backend: cada moneda aparte, ingresos en la destino y gastos en la origen. */
  summary(range: TransactionRange): Observable<TransactionSummary> {
    this.summaryRanges.push(range);
    const owner = { failWith: this.summaryFailWith };
    this.summaryFailWith = null;

    return respond(owner, () => {
      const matching = this.transactions.filter((item) => item.date >= range.fromDate && item.date <= range.toDate);
      const byCurrency = new Map<string, CurrencySummary>();
      const entry = (currency: string) => {
        const current = byCurrency.get(currency) ?? {
          currency,
          income: 0,
          expense: 0,
          transfersIn: 0,
          transfersOut: 0,
          net: 0,
        };
        byCurrency.set(currency, current);
        return current;
      };

      for (const item of matching) {
        const from = item.fromCurrency ?? this.currencyOf(item.fromAccountId) ?? 'COP';
        const to = item.toCurrency ?? this.currencyOf(item.toAccountId) ?? 'COP';

        if (item.type === 'income') {
          entry(to).income += item.amount;
        } else if (item.type === 'expense') {
          entry(from).expense += item.amount;
        } else {
          entry(from).transfersOut += item.amount;
          entry(to).transfersIn += item.destinationAmount ?? item.amount;
        }
      }

      const currencies = [...byCurrency.values()]
        .map((item) => ({ ...item, net: item.income + item.transfersIn - item.expense - item.transfersOut }))
        .sort((a, b) => a.currency.localeCompare(b.currency));

      return { totalItems: matching.length, currencies };
    });
  }

  /** Claves de idempotencia recibidas, en orden (undefined si no se envió). */
  readonly idempotencyKeys: (string | undefined)[] = [];
  /** Movimiento creado con cada clave: reenviarla devuelve el mismo, como el backend. */
  private readonly byKey = new Map<string, Transaction>();
  /** Id del próximo movimiento creado. */
  nextId = 99;

  create(draft: TransactionDraft, idempotencyKey?: string): Observable<Transaction> {
    this.lastDraft = draft;
    this.idempotencyKeys.push(idempotencyKey);
    const replayed = idempotencyKey ? this.byKey.get(idempotencyKey) : undefined;

    if (replayed) {
      return of(replayed);
    }

    return respond(this, () => {
      const fromAccountId = draft.type === 'income' ? null : draft.fromAccountId;
      const toAccountId = draft.type === 'expense' ? null : draft.toAccountId;
      const fromCurrency = this.currencyOf(fromAccountId);
      const toCurrency = this.currencyOf(toAccountId);
      const cross = draft.type === 'transfer' && fromCurrency !== toCurrency;
      const created = transaction(this.nextId++, draft.type, draft.amount, {
        date: draft.date,
        categoryId: draft.categoryId,
        description: draft.description,
        fromAccountId,
        toAccountId,
        fromCurrency,
        toCurrency,
        destinationAmount: cross
          ? previewDestinationAmount(
              draft.amount,
              fromCurrency as TransactionCurrency,
              toCurrency as TransactionCurrency,
              this.rate,
            )
          : draft.type === 'transfer'
            ? draft.amount
            : null,
        exchangeRate: cross ? this.rate : null,
      });
      this.transactions = [created, ...this.transactions];
      if (idempotencyKey) {
        this.byKey.set(idempotencyKey, created);
      }

      return created;
    });
  }

  /** Pedidos de categorización masiva, en orden. */
  categorizedMany: { ids: readonly number[]; categoryId: number | null }[] = [];
  /** Error que devolverá la próxima categorización masiva. */
  categorizeManyFailWith: unknown = null;

  categorizeMany(ids: readonly number[], categoryId: number | null): Observable<BulkCategorizeResult> {
    this.categorizedMany.push({ ids, categoryId });
    const owner = { failWith: this.categorizeManyFailWith };
    this.categorizeManyFailWith = null;

    return respond(owner, () => {
      const found = ids.map((id) => this.transactions.find((item) => item.id === id));

      if (found.some((item) => !item)) {
        throw new TransactionError('Not found', TransactionErrorCode.NotFound);
      }

      // Atómico, como el backend: o cambian todos o ninguno.
      const changed = found.filter((item) => item!.categoryId !== categoryId).length;
      const items = found.map((item) => ({ ...item!, categoryId }));
      this.transactions = this.transactions.map((item) => items.find((updated) => updated.id === item.id) ?? item);

      return { count: ids.length, changed, items };
    });
  }

  /** Sugerencia que devuelve el falso y las descripciones consultadas. */
  suggestion: CategorySuggestion | null = null;
  readonly suggestedFor: { type: string; description: string }[] = [];

  suggestCategory(type: 'income' | 'expense', description: string): Observable<CategorySuggestion | null> {
    this.suggestedFor.push({ type, description });

    return of(this.suggestion);
  }

  last: LastAccounts = { incomeAccountId: null, expenseAccountId: null, transferFromAccountId: null, transferToAccountId: null };

  lastAccounts(): Observable<LastAccounts> {
    return of(this.last);
  }

  /** Último movimiento editado y sus datos, y los ids eliminados. */
  lastUpdate: { id: number; draft: TransactionDraft } | null = null;
  readonly removed: number[] = [];

  update(id: number, draft: TransactionDraft): Observable<Transaction> {
    this.lastUpdate = { id, draft };

    return respond(this, () => {
      const index = this.transactions.findIndex((item) => item.id === id);

      if (index < 0) {
        throw new TransactionError('Not found', TransactionErrorCode.NotFound);
      }

      const updated = transaction(id, draft.type, draft.amount, {
        date: draft.date,
        categoryId: draft.categoryId,
        description: draft.description,
        fromAccountId: draft.type === 'income' ? null : draft.fromAccountId,
        toAccountId: draft.type === 'expense' ? null : draft.toAccountId,
        installments: draft.type === 'expense' ? draft.installments : 1,
        annualInterestRate: draft.type === 'expense' ? draft.annualInterestRate : null,
      });
      this.transactions = this.transactions.map((item, position) => (position === index ? updated : item));

      return updated;
    });
  }

  /** Cambios de categoría pedidos, en orden. */
  categorized: { id: number; categoryId: number | null }[] = [];

  categorize(id: number, categoryId: number | null): Observable<Transaction> {
    this.categorized.push({ id, categoryId });

    return respond(this, () => {
      const found = this.transactions.find((item) => item.id === id);

      if (!found) {
        throw new TransactionError('Not found', TransactionErrorCode.NotFound);
      }

      // Solo cambia la categoría: el monto y las cuentas quedan igual.
      const updated = { ...found, categoryId };
      this.transactions = this.transactions.map((item) => (item.id === id ? updated : item));

      return updated;
    });
  }

  /** Fase 09: acción sobre el GMF de cada eliminación pedida, en orden (null sin acción). */
  readonly removedGmfActions: (GmfChargeAction | null)[] = [];

  remove(id: number, gmfCharge?: GmfChargeAction | null): Observable<void> {
    this.removed.push(id);
    this.removedGmfActions.push(gmfCharge ?? null);

    return respond(this, () => {
      const found = this.transactions.find((item) => item.id === id);

      if (!found) {
        throw new TransactionError('Not found', TransactionErrorCode.NotFound);
      }
      // Fase 09: como el backend, un GMF confirmado exige decidir qué pasa con el cobro.
      if (found.gmfConfirmedAmount != null && !gmfCharge) {
        throw new TransactionError('GMF action required', TransactionErrorCode.GmfChargeActionRequired);
      }

      this.transactions = this.transactions.filter((item) => item.id !== id);
    });
  }

  get(id: number): Observable<Transaction> {
    return respond(this, () => {
      const found = this.transactions.find((item) => item.id === id);

      if (!found) {
        throw new TransactionError('Not found', TransactionErrorCode.NotFound);
      }

      return found;
    });
  }

  /** Último pedido de plan de cuotas y la respuesta que devuelve; por defecto, cuotas iguales sin interés. */
  lastPreview: InstallmentPreviewRequest | null = null;
  previewResult: InstallmentPreview | null = null;

  previewInstallments(request: InstallmentPreviewRequest): Observable<InstallmentPreview> {
    this.lastPreview = request;

    return respond(this, () => {
      if (this.previewResult) {
        return this.previewResult;
      }

      const amount = Math.round((request.amount / request.installments) * 100) / 100;
      const schedule = Array.from({ length: request.installments }, (_, index) => {
        const month = ((10 + index) % 12) + 1;
        const year = 2026 + Math.floor((10 + index) / 12);

        return {
          number: index + 1,
          year,
          month,
          statementDate: `${year}-${String(month).padStart(2, '0')}-15`,
          principal: amount,
          interest: 0,
          amount,
        };
      });

      return {
        installmentAmount: amount,
        totalInterest: 0,
        totalAmount: request.amount,
        principal: request.amount,
        estimatedInterest: 0,
        projectedTotal: request.amount,
        interestIsEstimated: true,
        withoutInterest: true,
        schedule,
        budgetImpact: [],
      };
    });
  }

  private currencyOf(id: number | null): string | null {
    return id === null ? null : (this.accounts?.accounts.find((item) => item.id === id)?.currency ?? 'COP');
  }
}

/** Arma un movimiento de prueba con valores por defecto razonables. */
export function transaction(
  id: number,
  type: Transaction['type'],
  amount: number,
  overrides: Partial<Transaction> = {},
): Transaction {
  return {
    id,
    type,
    amount,
    date: '2026-11-02T17:00:00Z',
    fromAccountId: null,
    toAccountId: null,
    categoryId: null,
    description: null,
    fromCurrency: null,
    toCurrency: null,
    destinationAmount: null,
    exchangeRate: null,
    exchangeRateDate: null,
    installments: 1,
    annualInterestRate: null,
    installmentAmount: null,
    schedule: [],
    canModify: true,
    isCardAdvance: false,
    advanceFee: null,
    feeTransactionId: null,
    parentTransactionId: null,
    ...overrides,
  };
}

/** Borradores en memoria; confirmar uno lo registra en el falso de movimientos una sola vez. */
export class FakeStoredDraftRepository extends StoredDraftRepository {
  drafts: StoredDraft[] = [];
  failWith: unknown = null;
  /** Movimiento con el que se confirmó cada borrador. */
  readonly confirmed = new Map<number, Transaction>();
  private nextId = 500;

  constructor(private readonly transactions: FakeTransactionRepository) {
    super();
  }

  list(): Observable<StoredDraft[]> {
    return respond(this, () => [...this.drafts]);
  }

  create(input: StoredDraftInput): Observable<StoredDraft> {
    return respond(this, () => {
      const draft: StoredDraft = { ...input, id: this.nextId++, createdAt: '2026-11-02T17:00:00Z', updatedAt: null };
      this.drafts = [draft, ...this.drafts];

      return draft;
    });
  }

  update(id: number, input: StoredDraftInput): Observable<StoredDraft> {
    return respond(this, () => {
      const current = this.find(id);
      const updated: StoredDraft = { ...current, ...input, updatedAt: '2026-11-02T18:00:00Z' };
      this.drafts = this.drafts.map((item) => (item.id === id ? updated : item));

      return updated;
    });
  }

  remove(id: number): Observable<void> {
    return respond(this, () => {
      this.find(id);
      this.drafts = this.drafts.filter((item) => item.id !== id);
    });
  }

  confirm(id: number, draft: TransactionDraft): Observable<Transaction> {
    const previous = this.confirmed.get(id);

    if (previous) {
      return of(previous);
    }

    const owner = { failWith: this.failWith };
    this.failWith = null;

    return respond(owner, () => this.find(id)).pipe(
      switchMap(() => this.transactions.create(draft)),
      tap((created) => {
        this.confirmed.set(id, created);
        this.drafts = this.drafts.filter((item) => item.id !== id);
      }),
    );
  }

  private find(id: number): StoredDraft {
    const found = this.drafts.find((item) => item.id === id);

    if (!found) {
      throw new TransactionError('Not found', TransactionErrorCode.DraftNotFound);
    }

    return found;
  }
}

/** Impacto en presupuestos en memoria: devuelve `items` y anota cada consulta. */
export class FakeTransactionBudgetImpactRepository extends TransactionBudgetImpactRepository {
  items: BudgetPlanImpactItem[] = [];
  failWith: unknown = null;
  requests: BudgetPlanImpactRequest[] = [];

  impact(request: BudgetPlanImpactRequest): Observable<BudgetPlanImpactItem[]> {
    this.requests.push(request);
    const error = this.failWith;

    return error ? throwError(() => error) : of([...this.items]);
  }
}

/** GMF estimado en memoria (fase 09): devuelve `result` (null = sin estimación) y anota cada consulta. */
export class FakeTransactionGmfPreviewRepository extends TransactionGmfPreviewRepository {
  result: GmfPreview | null = null;
  failWith: unknown = null;
  requests: GmfPreviewRequest[] = [];

  preview(request: GmfPreviewRequest): Observable<GmfPreview> {
    this.requests.push(request);
    const error = this.failWith ?? (this.result ? null : new Error('no preview'));

    return error ? throwError(() => error) : of({ ...this.result! });
  }
}

/** Impacto en depósitos de bajo monto en memoria: devuelve `items` y anota cada consulta. */
export class FakeTransactionLowAmountImpactRepository extends TransactionLowAmountImpactRepository {
  items: LowAmountImpactItem[] = [];
  failWith: unknown = null;
  requests: LowAmountImpactRequest[] = [];

  impact(request: LowAmountImpactRequest): Observable<LowAmountImpactItem[]> {
    this.requests.push(request);
    const error = this.failWith;

    return error ? throwError(() => error) : of([...this.items]);
  }
}

/** Tasa de referencia en memoria: por defecto la tarjeta no tiene tasa; anota cada consulta. */
export class FakeCardReferenceRateRepository extends CardReferenceRateRepository {
  result: CardReferenceRate = { annualRate: null, defaultAmortizationMethod: 'fixedPayment' };
  failWith: unknown = null;
  requests: { cardId: number; day: string }[] = [];

  reference(cardId: number, day: string): Observable<CardReferenceRate> {
    this.requests.push({ cardId, day });
    const error = this.failWith;

    return error ? throwError(() => error) : of({ ...this.result });
  }
}

/** Los puertos falsos del dominio, enlazados entre sí. */
export class TransactionFakes {
  readonly accounts = new FakeTransactionAccountOptionsRepository();
  readonly categories = new FakeTransactionCategoryOptionsRepository();
  readonly rates = new FakeExchangeRateRepository();
  readonly transactions = new FakeTransactionRepository(this.accounts);
  readonly drafts = new FakeStoredDraftRepository(this.transactions);
  /** Impacto en presupuestos del formulario; sin presupuestos afectados por defecto. */
  readonly budgetImpact = new FakeTransactionBudgetImpactRepository();
  /** Tasa de referencia de la tarjeta (fase 07); sin tasa por defecto. */
  readonly referenceRates = new FakeCardReferenceRateRepository();
  /** Impacto en depósitos de bajo monto (fase 08); ninguna cuenta de bajo monto por defecto. */
  readonly lowAmountImpact = new FakeTransactionLowAmountImpactRepository();
  /** GMF estimado (fase 09); sin estimación por defecto (el aviso no aparece). */
  readonly gmfPreview = new FakeTransactionGmfPreviewRepository();
  /** El cierre de períodos que usa la nota de fecha cerrada del formulario. */
  readonly periods = new FakePeriodRepository();
}

/** Las rutas reales del dominio montadas en `/transactions`, con los puertos falsos en lugar de los HTTP. */
export function fakeTransactionsRoutes(fakes = new TransactionFakes()): Routes {
  const [root] = transactionsRoutes;

  return [
    {
      path: 'transactions',
      children: [
        {
          ...root,
          providers: [
            ...(root.providers ?? []),
            { provide: TransactionRepository, useValue: fakes.transactions },
            { provide: TransactionAccountOptionsRepository, useValue: fakes.accounts },
            { provide: TransactionCategoryOptionsRepository, useValue: fakes.categories },
            { provide: ExchangeRateRepository, useValue: fakes.rates },
            { provide: StoredDraftRepository, useValue: fakes.drafts },
            { provide: TransactionBudgetImpactRepository, useValue: fakes.budgetImpact },
            { provide: CardReferenceRateRepository, useValue: fakes.referenceRates },
            { provide: TransactionLowAmountImpactRepository, useValue: fakes.lowAmountImpact },
            { provide: TransactionGmfPreviewRepository, useValue: fakes.gmfPreview },
            ...provideFakePeriods(fakes.periods),
          ],
        },
      ],
    },
  ];
}
