import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { Transaction } from '../domain/transaction';
import { TransactionError, TransactionErrorCode } from '../domain/transaction-error';
import { IDEMPOTENCY_HEADER, StoredDraftHttpRepository, TransactionHttpRepository } from './transaction-http.repository';

const URL = `${environment.apiUrl}/api/v1/transactions`;
const DTO = {
  id: 9,
  type: 'expense',
  amount: 35000,
  date: '2026-11-01T17:00:00Z',
  fromAccountId: 2,
  toAccountId: null,
  categoryId: null,
  description: null,
};
const EXPENSE = {
  type: 'expense' as const,
  amount: 35000,
  date: '2026-11-01T17:00:00Z',
  fromAccountId: 2,
  categoryId: null,
  description: null,
};
const KEY = '3f2b8c1e-8a4d-4c1e-9b7a-1d2e3f4a5b6c';

describe('TransactionHttpRepository · registro rápido, categorización masiva y borradores', () => {
  let http: HttpTestingController;
  let repository: TransactionHttpRepository;
  let drafts: StoredDraftHttpRepository;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), TransactionHttpRepository, StoredDraftHttpRepository],
    });
    http = TestBed.inject(HttpTestingController);
    repository = TestBed.inject(TransactionHttpRepository);
    drafts = TestBed.inject(StoredDraftHttpRepository);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('envía la clave de idempotencia y la repite al reintentar un envío sin respuesta', async () => {
    let result: Transaction | null = null;
    repository.create(EXPENSE, KEY).subscribe((transaction) => (result = transaction));

    const first = http.expectOne(URL);
    expect(first.request.headers.get(IDEMPOTENCY_HEADER)).toBe(KEY);
    first.error(new ProgressEvent('error'), { status: 0 });
    await vi.advanceTimersByTimeAsync(1000);

    const retry = http.expectOne(URL);
    expect(retry.request.headers.get(IDEMPOTENCY_HEADER)).toBe(KEY);
    // El primero sí se guardó: el backend devuelve el original (200) en lugar de crear otro.
    retry.flush({ isSuccess: true, data: DTO });

    expect(result!.id).toBe(9);
  });

  it('no reintenta un error del backend', () => {
    let error: unknown = null;
    repository.create(EXPENSE, KEY).subscribe({ error: (thrown) => (error = thrown) });

    http
      .expectOne(URL)
      .flush(
        { isSuccess: false, data: null, errors: [{ code: TransactionErrorCode.IdempotencyConflict }] },
        { status: 409, statusText: 'Conflict' },
      );

    expect(error).toBeInstanceOf(TransactionError);
    expect((error as TransactionError).code).toBe(TransactionErrorCode.IdempotencyConflict);
  });

  it('sin clave no reintenta: el backend no podría reconocer el reintento', () => {
    let failed = false;
    repository.create(EXPENSE).subscribe({ error: () => (failed = true) });

    const request = http.expectOne(URL);
    expect(request.request.headers.has(IDEMPOTENCY_HEADER)).toBe(false);
    request.error(new ProgressEvent('error'), { status: 0 });

    expect(failed).toBe(true);
  });

  it('categoriza varios movimientos en una sola petición', () => {
    let changed = -1;
    repository.categorizeMany([9, 10], 4).subscribe((result) => (changed = result.changed));

    const request = http.expectOne(`${URL}/categorize`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ transactionIds: [9, 10], categoryId: 4 });
    request.flush({ isSuccess: true, data: { count: 2, changed: 2, categoryId: 4, items: [DTO, { ...DTO, id: 10 }] } });

    expect(changed).toBe(2);
  });

  it('una sugerencia vacía es una respuesta válida, no un error', () => {
    let suggestion: unknown = 'pendiente';
    repository.suggestCategory('expense', 'D1').subscribe((value) => (suggestion = value));

    const request = http.expectOne((req) => req.url === `${URL}/category-suggestion`);
    expect(request.request.params.get('type')).toBe('expense');
    expect(request.request.params.get('description')).toBe('D1');
    request.flush({ isSuccess: true, data: null });

    expect(suggestion).toBeNull();
  });

  it('lee la última cuenta usada por tipo', () => {
    let expense: number | null = null;
    repository.lastAccounts().subscribe((last) => (expense = last.expenseAccountId));

    http
      .expectOne(`${URL}/last-accounts`)
      .flush({ isSuccess: true, data: { incomeAccountId: null, expenseAccountId: 3, transferFromAccountId: null, transferToAccountId: null } });

    expect(expense).toBe(3);
  });

  it('confirma un borrador con los datos finales del formulario', () => {
    let id = 0;
    drafts.confirm(500, EXPENSE).subscribe((transaction) => (id = transaction.id));

    const request = http.expectOne(`${URL}/drafts/500/confirm`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toMatchObject({ type: 'expense', amount: 35000, fromAccountId: 2 });
    request.flush({ isSuccess: true, data: DTO });

    expect(id).toBe(9);
  });
});
