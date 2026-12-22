import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, OperatorFunction, catchError, map, pipe, retry, throwError, timer } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import { GENERIC_ERROR_KEY, apiErrorCode, apiErrorData, resolveApiError } from '@core/http/api-error';
import {
  BulkCategorizeResult,
  CategorySuggestion,
  ExchangeRate,
  LastAccounts,
  StoredDraft,
  StoredDraftInput,
  InstallmentPreview,
  InstallmentPreviewRequest,
  InstallmentScheduleItem,
  Transaction,
  TransactionAccountOption,
  TransactionCategoryOption,
  TransactionDraft,
  TransactionMonth,
  TransactionPage,
  TransactionQuery,
  TransactionRange,
  TransactionSummary,
  TransactionType,
  UNCATEGORIZED_FILTER,
  isTransactionType,
  toInstallmentInterestStatus,
  GmfChargeAction,
} from '../domain/transaction';
import { TransactionError, isTransactionErrorCode } from '../domain/transaction-error';
import {
  CardReferenceRateRepository,
  ExchangeRateRepository,
  StoredDraftRepository,
  TransactionAccountOptionsRepository,
  TransactionCategoryOptionsRepository,
  TransactionRepository,
} from '../domain/transaction.repository';
import { TRANSACTION_ERROR_KEYS, TRANSACTION_ERROR_PARAMS } from './transaction-error-messages';
import { toFinancingFields, toTransactionFinancing } from './financing-terms.mapper';
import { AMORTIZATION_METHODS, CardReferenceRate, financingCode } from '../domain/financing-terms';
import {
  BulkCategorizeDto,
  CardReferenceRateDto,
  CategorySuggestionDto,
  ExchangeRateDto,
  LastAccountsDto,
  StoredDraftDto,
  StoredDraftRequestDto,
  InstallmentPreviewDto,
  InstallmentPreviewRequestDto,
  InstallmentScheduleItemDto,
  TransactionAccountOptionDto,
  TransactionCategoryOptionDto,
  TransactionDto,
  TransactionPageDto,
  TransactionRequestDto,
  TransactionSummaryDto,
} from './transaction.dto';

/** Respuesta con un valor que la app no conoce: se trata como inválida en vez de inventar uno. */
class InvalidResponseError extends Error {
  constructor(
    message: string,
    readonly outcomeUnknown = false,
  ) {
    super(message);
  }
}

/** Identificador que usa el backend (`transactionTypeId`) para el tipo de movimiento de una categoría. */
const CATEGORY_TYPE_IDS: Record<TransactionType, number> = { income: 1, expense: 2, transfer: 3 };

const CATEGORY_TYPES_BY_ID = new Map<number, TransactionType>(
  Object.entries(CATEGORY_TYPE_IDS).map(([type, id]) => [id, type as TransactionType]),
);

/** Día `YYYY-MM-DD`: tal cual si ya lo es; si es un instante, el día en hora de Colombia. */
function toDay(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }

  // `en-CA` formatea las fechas como `YYYY-MM-DD`.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(value));
}

function toScheduleItem(dto: InstallmentScheduleItemDto): InstallmentScheduleItem {
  return {
    number: dto.number,
    year: dto.year,
    month: dto.month,
    statementDate: toDay(dto.statementDate),
    principal: dto.principal,
    interest: dto.interest,
    amount: dto.amount,
    // Solo el detalle trae el estado del interés; la vista previa no lo envía.
    ...(dto.interestStatus !== undefined
      ? { billedInterest: dto.billedInterest ?? null, interestStatus: toInstallmentInterestStatus(dto.interestStatus) }
      : {}),
    // Fase 07: solo si el backend lo informa, para no confundir «sin dato» con «tasa conocida».
    ...(dto.rateUnknown !== undefined && dto.rateUnknown !== null
      ? { annualRate: dto.annualRate ?? null, rateUnknown: dto.rateUnknown }
      : {}),
  };
}

function toPreview(dto: InstallmentPreviewDto): InstallmentPreview {
  return {
    installmentAmount: dto.installmentAmount,
    totalInterest: dto.totalInterest,
    totalAmount: dto.totalAmount,
    principal: dto.principal ?? dto.totalAmount - dto.totalInterest,
    estimatedInterest: dto.estimatedInterest ?? dto.totalInterest,
    projectedTotal: dto.projectedTotal ?? dto.totalAmount,
    interestIsEstimated: dto.interestIsEstimated ?? true,
    withoutInterest: dto.withoutInterest ?? dto.totalInterest === 0,
    schedule: (dto.schedule ?? []).map(toScheduleItem),
    budgetImpact: (dto.budgetImpact ?? []).map((item) => ({
      year: item.year,
      month: item.month,
      dueDate: toDay(item.dueDate),
      installmentNumber: item.installmentNumber,
      categoryId: item.categoryId,
      currencyId: item.currencyId,
      currency: item.currency,
      budgetAmount: item.budgetAmount ?? null,
      currentSpent: item.currentSpent,
      installmentAmount: item.installmentAmount,
      projectedSpent: item.projectedSpent,
      projectedAvailable: item.projectedAvailable ?? null,
      percentUsed: item.percentUsed ?? null,
      overrun: item.overrun ?? 0,
    })),
    // Fase 07: solo si el backend los informa.
    ...(dto.projectionIncomplete !== undefined && dto.projectionIncomplete !== null
      ? {
          projectionIncomplete: dto.projectionIncomplete,
          referenceAnnualRate: dto.referenceAnnualRate ?? null,
          financing: toTransactionFinancing(dto.financing),
        }
      : {}),
  };
}

/** Solo se envían la tasa y la categoría cuando hay. */
function toPreviewRequest(request: InstallmentPreviewRequest): InstallmentPreviewRequestDto {
  const body: InstallmentPreviewRequestDto = {
    fromAccountId: request.fromAccountId,
    amount: request.amount,
    date: request.date,
    installments: request.installments,
  };

  if (request.annualInterestRate !== null) {
    body.annualInterestRate = request.annualInterestRate;
  }
  if (request.categoryId !== null) {
    body.categoryId = request.categoryId;
  }
  if (request.isAdvance) {
    body.isAdvance = true;
  }

  return { ...body, ...toFinancingFields(request.financing) };
}

function toTransaction(dto: TransactionDto): Transaction {
  if (!isTransactionType(dto.type)) {
    throw new InvalidResponseError(String(dto.type));
  }

  return {
    id: dto.id,
    type: dto.type,
    amount: dto.amount,
    date: dto.date,
    fromAccountId: dto.fromAccountId ?? null,
    toAccountId: dto.toAccountId ?? null,
    categoryId: dto.categoryId ?? null,
    description: dto.description ?? null,
    // El backend actual puede no enviar los campos de multimoneda todavía.
    fromCurrency: dto.fromCurrency ?? null,
    toCurrency: dto.toCurrency ?? null,
    destinationAmount: dto.destinationAmount ?? null,
    exchangeRate: dto.exchangeRate ?? null,
    exchangeRateDate: dto.exchangeRateDate ?? null,
    installments: dto.installments ?? 1,
    annualInterestRate: dto.annualInterestRate ?? null,
    installmentAmount: dto.installmentAmount ?? null,
    schedule: (dto.schedule ?? []).map(toScheduleItem),
    // Un backend que aún no envía el campo no bloquea nada: él sigue validando el mes cerrado.
    canModify: dto.canModify ?? true,
    isCardAdvance: dto.isCardAdvance ?? false,
    advanceFee: dto.advanceFee ?? null,
    feeTransactionId: dto.feeTransactionId ?? null,
    parentTransactionId: dto.parentTransactionId ?? null,
    // Fase 07: solo si el backend los informa; sin ellos la compra no tiene condiciones ni es deuda preexistente.
    ...(dto.financing ? { financing: toTransactionFinancing(dto.financing) } : {}),
    ...(dto.isPreexistingDebt ? { isPreexistingDebt: true } : {}),
    ...(dto.hasPrepayments ? { hasPrepayments: true } : {}),
    // Fase 09: solo si el backend los informa.
    ...(dto.taxNature === 'gmfCharge' || dto.taxNature === 'gmfRefund' ? { taxNature: dto.taxNature } : {}),
    ...(dto.gmfChargeTransactionId != null ? { gmfChargeTransactionId: dto.gmfChargeTransactionId } : {}),
    ...(dto.gmfConfirmedAmount != null ? { gmfConfirmedAmount: dto.gmfConfirmedAmount } : {}),
  };
}

function toPage(dto: TransactionPageDto): TransactionPage {
  return {
    items: dto.items.map(toTransaction),
    page: dto.page,
    pageSize: dto.pageSize,
    totalItems: dto.totalItems,
  };
}

function toSummary(dto: TransactionSummaryDto): TransactionSummary {
  return {
    totalItems: dto.totalItems,
    currencies: (dto.currencies ?? []).map((item) => ({
      currency: item.currency,
      income: item.income,
      expense: item.expense,
      transfersIn: item.transfersIn,
      transfersOut: item.transfersOut,
      net: item.net,
    })),
  };
}

/** Arma el cuerpo de creación con solo las cuentas que aplican al tipo y sin campos vacíos. */
function toRequest(draft: TransactionDraft): TransactionRequestDto {
  const body: TransactionRequestDto = { type: draft.type, amount: draft.amount, date: draft.date };

  if (draft.type !== 'income') {
    body.fromAccountId = draft.fromAccountId;
  }
  if (draft.type !== 'expense') {
    body.toAccountId = draft.toAccountId;
  }
  if (draft.categoryId !== null) {
    body.categoryId = draft.categoryId;
  }
  if (draft.description !== null) {
    body.description = draft.description;
  }
  // Una sola cuota es el valor por defecto: no se envía. En una transferencia solo la lleva un avance.
  if (draft.type !== 'income' && draft.installments !== undefined && draft.installments > 1) {
    body.installments = draft.installments;
  }
  // Un avance lleva su tasa aun a 1 cuota; una compra, solo a 2 cuotas o más (a 1 cuota el
  // backend no cobra interés, así que una tasa que quedó escrita no se envía).
  const rateApplies = draft.type === 'transfer' || (draft.type === 'expense' && (draft.installments ?? 1) > 1);

  if (rateApplies && draft.annualInterestRate != null) {
    body.annualInterestRate = draft.annualInterestRate;
  }
  // Sin comisión no se envía: en un PUT, eso la quita.
  if (draft.type === 'transfer' && draft.advanceFee != null) {
    body.advanceFee = draft.advanceFee;
  }
  // Fase 07: la financiación solo aplica cuando aplica la tasa (compra a cuotas o avance).
  if (rateApplies) {
    Object.assign(body, toFinancingFields(draft.financing));
  }
  // Fase 09: la confirmación del GMF solo viaja si se eligió; el importe solo en `confirmed`.
  if (draft.gmf) {
    body.gmf = draft.gmf.status === 'confirmed' && draft.gmf.amount != null
      ? { status: draft.gmf.status, amount: draft.gmf.amount }
      : { status: draft.gmf.status };
  }
  if (draft.gmfChargeAction) {
    body.gmfChargeAction = draft.gmfChargeAction;
  }

  return body;
}

/** Filtros del listado: solo se envían los que tienen valor. */
function toListParams(query: TransactionQuery): HttpParams {
  let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);

  // El backend interpreta las fechas como DateTime: se envían instantes UTC con `Z`.
  if (query.fromDate !== undefined) {
    params = params.set('fromDate', query.fromDate);
  }
  if (query.toDate !== undefined) {
    params = params.set('toDate', query.toDate);
  }
  // Texto vacío o solo espacios no filtra: no se envía.
  const search = query.search?.trim();
  if (search) {
    params = params.set('search', search);
  }
  // «Sin categorizar» no es una categoría: el backend lo pide con su propio parámetro.
  if (query.categoryId === UNCATEGORIZED_FILTER) {
    params = params.set('uncategorized', true);
  } else if (query.categoryId !== undefined) {
    params = params.set('categoryId', query.categoryId);
  }
  if (query.accountId !== undefined) {
    params = params.set('accountId', query.accountId);
  }

  return params;
}

/** El saldo actual cae al inicial mientras el backend no lo calcule. */
function toAccountOption(dto: TransactionAccountOptionDto): TransactionAccountOption {
  return {
    id: dto.id,
    name: dto.name,
    currency: dto.currency,
    currentBalance: dto.currentBalance ?? dto.initialBalance,
    isActive: dto.isActive,
    isCreditCard: dto.kind === 'credit_card',
    availableCredit: dto.availableCredit ?? null,
    nextStatementDate: dto.nextStatementDate ? toDay(dto.nextStatementDate) : null,
  };
}

/** Una categoría con un tipo desconocido conserva su nombre, pero no aplica a ningún movimiento. */
function toCategoryOption(dto: TransactionCategoryOptionDto): TransactionCategoryOption {
  return {
    id: dto.id,
    name: dto.name,
    type: CATEGORY_TYPES_BY_ID.get(dto.transactionTypeId) ?? null,
    isActive: dto.isActive !== false,
    code: dto.code ?? null,
  };
}

function toExchangeRate(dto: ExchangeRateDto): ExchangeRate {
  if (dto.base !== 'USD' || dto.quote !== 'COP') {
    throw new InvalidResponseError(`${dto.base}/${dto.quote}`);
  }

  return {
    base: 'USD',
    quote: 'COP',
    rate: dto.rate,
    validFrom: dto.validFrom,
    validTo: dto.validTo,
    source: dto.source,
  };
}

/** Encabezado con el que el backend reconoce los reintentos de un mismo movimiento. */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';

/** Reintentos automáticos de una creación cuando la respuesta no llegó (sin conexión, corte de red). */
export const CREATE_RETRIES = 2;

/**
 * Reintenta solo cuando la petición no obtuvo respuesta (status 0): con la misma clave de
 * idempotencia el backend devuelve el movimiento original si la primera sí alcanzó a guardarse.
 * Un error del backend (4xx/5xx) no se reintenta.
 */
function retryUnanswered<T>(delayMs = 800): OperatorFunction<T, T> {
  return retry({
    count: CREATE_RETRIES,
    delay: (error: unknown, attempt: number) =>
      error instanceof HttpErrorResponse && error.status === 0 ? timer(delayMs * attempt) : throwError(() => error),
  });
}

function toBulkResult(dto: BulkCategorizeDto): BulkCategorizeResult {
  return { count: dto.count, changed: dto.changed, items: (dto.items ?? []).map(toTransaction) };
}

function toLastAccounts(dto: LastAccountsDto): LastAccounts {
  return {
    incomeAccountId: dto.incomeAccountId ?? null,
    expenseAccountId: dto.expenseAccountId ?? null,
    transferFromAccountId: dto.transferFromAccountId ?? null,
    transferToAccountId: dto.transferToAccountId ?? null,
  };
}

function toStoredDraft(dto: StoredDraftDto): StoredDraft {
  if (!isTransactionType(dto.type)) {
    throw new InvalidResponseError(String(dto.type));
  }

  return {
    id: dto.id,
    type: dto.type,
    amount: dto.amount ?? null,
    date: dto.date ?? null,
    fromAccountId: dto.fromAccountId ?? null,
    toAccountId: dto.toAccountId ?? null,
    categoryId: dto.categoryId ?? null,
    description: dto.description ?? null,
    installments: dto.installments ?? null,
    annualInterestRate: dto.annualInterestRate ?? null,
    advanceFee: dto.advanceFee ?? null,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt ?? null,
  };
}

function toStoredDraftRequest(input: StoredDraftInput): StoredDraftRequestDto {
  return { ...input };
}

/** Como `unwrap`, pero un `data` nulo es una respuesta válida (por ejemplo, «sin sugerencia»). */
function unwrapNullable<T>(): OperatorFunction<ApiResponse<T | null>, T | null> {
  return map((response) => {
    if (!response?.isSuccess) {
      throw response;
    }

    return response.data ?? null;
  });
}

/** Extrae `data` del sobre de respuesta; un éxito sin `data` se trata como fallo. */
function unwrap<T>(outcomeUnknown = false): OperatorFunction<ApiResponse<T>, T> {
  return map((response) => {
    // Un 2xx es éxito salvo que el sobre diga lo contrario.
    if (!response?.isSuccess) {
      throw response;
    }
    if (response.data === null || response.data === undefined) {
      throw new InvalidResponseError('Successful response did not include data', outcomeUnknown);
    }

    return response.data;
  });
}

/** Convierte cualquier fallo del backend en un `TransactionError` traducido que conserva su código. */
function toTransactionError(error: unknown, transloco: TranslocoService): TransactionError {
  if (error instanceof InvalidResponseError) {
    return new TransactionError(transloco.translate(GENERIC_ERROR_KEY), null, null, error.outcomeUnknown);
  }

  const code = apiErrorCode(error);
  const message = resolveApiError(error, TRANSACTION_ERROR_KEYS, (key) =>
    transloco.translate(key, TRANSACTION_ERROR_PARAMS),
  );

  return new TransactionError(
    message,
    isTransactionErrorCode(code) ? code : null,
    toMonth(apiErrorData(error)),
    isOutcomeUnknown(error),
  );
}

/** Sin respuesta (red) o con un corte del proxy no se sabe si el backend alcanzó a guardar. */
const UNKNOWN_OUTCOME_STATUSES: readonly number[] = [0, 408, 502, 503, 504];

function isOutcomeUnknown(error: unknown): boolean {
  return error instanceof HttpErrorResponse && UNKNOWN_OUTCOME_STATUSES.includes(error.status);
}

/** El mes de los datos de un error (`{ year, month }`), si lo trae. */
function toMonth(data: unknown): TransactionMonth | null {
  if (typeof data !== 'object' || data === null) {
    return null;
  }

  const { year, month } = data as { year?: unknown; month?: unknown };

  return typeof year === 'number' && typeof month === 'number' ? { year, month } : null;
}

/** Operador común a los adaptadores: todo fallo sale como `TransactionError`. */
function toErrors<T>(transloco: TranslocoService): OperatorFunction<T, T> {
  return pipe(catchError((error: unknown) => throwError(() => toTransactionError(error, transloco))));
}

@Injectable()
export class TransactionHttpRepository extends TransactionRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly baseUrl = `${environment.apiUrl}/api/v1/transactions`;

  list(query: TransactionQuery): Observable<TransactionPage> {
    return this.http
      .get<ApiResponse<TransactionPageDto>>(this.baseUrl, { params: toListParams(query) })
      .pipe(unwrap(), map(toPage), toErrors(this.transloco));
  }

  summary(range: TransactionRange): Observable<TransactionSummary> {
    const params = new HttpParams().set('fromDate', range.fromDate).set('toDate', range.toDate);

    return this.http
      .get<ApiResponse<TransactionSummaryDto>>(`${this.baseUrl}/summary`, { params })
      .pipe(unwrap(), map(toSummary), toErrors(this.transloco));
  }

  /** Sin clave no se reintenta: sin ella el backend no puede reconocer un reintento y crearía otro movimiento. */
  create(draft: TransactionDraft, idempotencyKey?: string): Observable<Transaction> {
    if (!idempotencyKey) {
    return this.http
      .post<ApiResponse<TransactionDto>>(this.baseUrl, toRequest(draft))
      .pipe(unwrap(true), map(toTransaction), toErrors(this.transloco));
    }

    const headers = new HttpHeaders({ [IDEMPOTENCY_HEADER]: idempotencyKey });

    return this.http
      .post<ApiResponse<TransactionDto>>(this.baseUrl, toRequest(draft), { headers })
      .pipe(retryUnanswered(), unwrap(true), map(toTransaction), toErrors(this.transloco));
  }

  categorizeMany(ids: readonly number[], categoryId: number | null): Observable<BulkCategorizeResult> {
    return this.http
      .post<ApiResponse<BulkCategorizeDto>>(`${this.baseUrl}/categorize`, { transactionIds: ids, categoryId })
      .pipe(unwrap(), map(toBulkResult), toErrors(this.transloco));
  }

  suggestCategory(type: 'income' | 'expense', description: string): Observable<CategorySuggestion | null> {
    const params = new HttpParams().set('type', type).set('description', description);

    return this.http
      .get<ApiResponse<CategorySuggestionDto | null>>(`${this.baseUrl}/category-suggestion`, { params })
      .pipe(
        unwrapNullable(),
        map((dto) => (dto ? { categoryId: dto.categoryId, categoryName: dto.categoryName, uses: dto.uses } : null)),
        toErrors(this.transloco),
      );
  }

  lastAccounts(): Observable<LastAccounts> {
    return this.http
      .get<ApiResponse<LastAccountsDto>>(`${this.baseUrl}/last-accounts`)
      .pipe(unwrap(), map(toLastAccounts), toErrors(this.transloco));
  }

  get(id: number): Observable<Transaction> {
    return this.http
      .get<ApiResponse<TransactionDto>>(`${this.baseUrl}/${id}`)
      .pipe(unwrap(), map(toTransaction), toErrors(this.transloco));
  }

  update(id: number, draft: TransactionDraft): Observable<Transaction> {
    return this.http
      .put<ApiResponse<TransactionDto>>(`${this.baseUrl}/${id}`, toRequest(draft))
      .pipe(unwrap(), map(toTransaction), toErrors(this.transloco));
  }

  remove(id: number, gmfCharge?: GmfChargeAction | null): Observable<void> {
    const options = gmfCharge ? { params: new HttpParams().set('gmfCharge', gmfCharge) } : {};

    return this.http
      .delete<ApiResponse<boolean>>(`${this.baseUrl}/${id}`, options)
      .pipe(unwrap(), map(() => undefined), toErrors(this.transloco));
  }

  categorize(id: number, categoryId: number | null): Observable<Transaction> {
    return this.http
      .patch<ApiResponse<TransactionDto>>(`${this.baseUrl}/${id}/category`, { categoryId })
      .pipe(unwrap(), map(toTransaction), toErrors(this.transloco));
  }

  previewInstallments(request: InstallmentPreviewRequest): Observable<InstallmentPreview> {
    return this.http
      .post<ApiResponse<InstallmentPreviewDto>>(`${this.baseUrl}/installments/preview`, toPreviewRequest(request))
      .pipe(unwrap(), map(toPreview), toErrors(this.transloco));
  }
}

/** Borradores del usuario en `/api/v1/transactions/drafts`. */
@Injectable()
export class StoredDraftHttpRepository extends StoredDraftRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/transactions/drafts`;

  list(): Observable<StoredDraft[]> {
    return this.http.get<ApiResponse<StoredDraftDto[]>>(this.url).pipe(
      unwrap(),
      map((dtos) => dtos.map(toStoredDraft)),
      toErrors(this.transloco),
    );
  }

  create(input: StoredDraftInput): Observable<StoredDraft> {
    return this.http
      .post<ApiResponse<StoredDraftDto>>(this.url, toStoredDraftRequest(input))
      .pipe(unwrap(), map(toStoredDraft), toErrors(this.transloco));
  }

  update(id: number, input: StoredDraftInput): Observable<StoredDraft> {
    return this.http
      .put<ApiResponse<StoredDraftDto>>(`${this.url}/${id}`, toStoredDraftRequest(input))
      .pipe(unwrap(), map(toStoredDraft), toErrors(this.transloco));
  }

  remove(id: number): Observable<void> {
    return this.http
      .delete<ApiResponse<boolean>>(`${this.url}/${id}`)
      .pipe(unwrap(), map(() => undefined), toErrors(this.transloco));
  }

  /** Confirmar es idempotente en el backend (un borrador confirmado devuelve su movimiento): se puede reintentar. */
  confirm(id: number, draft: TransactionDraft): Observable<Transaction> {
    return this.http
      .post<ApiResponse<TransactionDto>>(`${this.url}/${id}/confirm`, toRequest(draft))
      .pipe(retryUnanswered(), unwrap(), map(toTransaction), toErrors(this.transloco));
  }
}

/** Lee las cuentas del usuario para los selectores del formulario; incluye las que no se pueden usar. */
@Injectable()
export class TransactionAccountOptionsHttpRepository extends TransactionAccountOptionsRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/accounts`;

  list(): Observable<TransactionAccountOption[]> {
    return this.http.get<ApiResponse<TransactionAccountOptionDto[]>>(this.url).pipe(
      unwrap(),
      map((dtos) => dtos.map(toAccountOption)),
      toErrors(this.transloco),
    );
  }
}

/** Lee las categorías del usuario, filtradas por tipo de movimiento si se indica. */
@Injectable()
export class TransactionCategoryOptionsHttpRepository extends TransactionCategoryOptionsRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/categories`;

  list(type?: TransactionType): Observable<TransactionCategoryOption[]> {
    // `status=all` trae también las desactivadas; sin él el backend solo devuelve las activas.
    let params = new HttpParams().set('status', 'all');

    if (type) {
      params = params.set('transactionTypeId', CATEGORY_TYPE_IDS[type]);
    }

    return this.http.get<ApiResponse<TransactionCategoryOptionDto[]>>(this.url, { params }).pipe(
      unwrap(),
      // Se conservan las desactivadas: el listado las necesita para nombrar movimientos antiguos.
      map((dtos) => dtos.map(toCategoryOption)),
      toErrors(this.transloco),
    );
  }

  create(type: TransactionType, name: string): Observable<TransactionCategoryOption> {
    // La descripción es opcional en el backend: desde el formulario solo se pide el nombre.
    const body = { name: name.trim(), description: '', transactionTypeId: CATEGORY_TYPE_IDS[type] };

    return this.http
      .post<ApiResponse<TransactionCategoryOptionDto>>(this.url, body)
      .pipe(unwrap(), map(toCategoryOption), toErrors(this.transloco));
  }
}

/** Lee la TRM oficial vigente para una fecha. */
@Injectable()
export class ExchangeRateHttpRepository extends ExchangeRateRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/exchange-rates/trm`;

  trm(date?: string): Observable<ExchangeRate> {
    const params = date ? new HttpParams().set('date', date) : undefined;

    return this.http
      .get<ApiResponse<ExchangeRateDto>>(this.url, { params })
      .pipe(unwrap(), map(toExchangeRate), toErrors(this.transloco));
  }
}

/**
 * Lee la tasa de referencia de una tarjeta en una fecha (fase 07). Es solo una sugerencia: si falla, el formulario
 * sigue sin ella y la persona escribe la tasa o elige otra opción.
 */
@Injectable()
export class CardReferenceRateHttpRepository extends CardReferenceRateRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly baseUrl = `${environment.apiUrl}/api/v1/accounts`;

  reference(cardId: number, day: string): Observable<CardReferenceRate> {
    const params = new HttpParams().set('date', day);

    return this.http.get<ApiResponse<CardReferenceRateDto>>(`${this.baseUrl}/${cardId}/interest-rates/reference`, { params }).pipe(
      unwrap(),
      map((dto) => ({
        annualRate: dto.rate?.annualRate ?? null,
        // Un método desconocido se trata como cuota fija, el predeterminado del backend.
        defaultAmortizationMethod: financingCode(AMORTIZATION_METHODS, dto.defaultAmortizationMethod) ?? 'fixedPayment',
      })),
      toErrors(this.transloco),
    );
  }
}
