import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, OperatorFunction, catchError, map, pipe, shareReplay, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import { GENERIC_ERROR_KEY, apiErrorCode, resolveApiError } from '@core/http/api-error';
import { Account, AccountDraft, AccountKindOption, isAccountKind, isCurrency } from '../domain/account';
import { AccountError, isAccountErrorCode } from '../domain/account-error';
import { AccountKindRepository, AccountRepository } from '../domain/account.repository';
import { CardStatement, StatementInterest, isStatementStatus, toInterestStatus, toStatementItemKind } from '../domain/card-statement';
import { CardMonth } from '../domain/credit-card-calendar';
import { FINANCIAL_PRODUCTS, knownCode } from '../domain/financial-product';
import { ACCOUNT_ERROR_KEYS, ACCOUNT_ERROR_PARAMS } from './account-error-messages';
import { toLowAmountSummary } from './financial-product.mapper';
import {
  AccountDto,
  AccountKindDto,
  AccountRequestDto,
  BilledInterestRequestDto,
  StatementDto,
  StatementItemDto,
  StatementMonthDto,
} from './account.dto';

/** Valor que la app no conoce (moneda, tipo o estado): se trata como respuesta inválida en vez de inventarlo. */
export class UnknownCurrencyError extends Error {}

/** Zona horaria en la que el backend decide los días de corte y de compra. */
const CARD_TIME_ZONE = 'America/Bogota';

/** Día `YYYY-MM-DD`: tal cual si ya lo es; si es un instante, el día en hora de Colombia. */
export function toDay(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }

  // `en-CA` formatea las fechas como `YYYY-MM-DD`.
  return new Intl.DateTimeFormat('en-CA', { timeZone: CARD_TIME_ZONE }).format(new Date(value));
}

function toAccount(dto: AccountDto): Account {
  if (!isCurrency(dto.currency)) {
    throw new UnknownCurrencyError(String(dto.currency));
  }

  // Sin `kind` (backend anterior a las tarjetas) la cuenta es normal.
  const kind = dto.kind ?? 'standard';

  if (!isAccountKind(kind)) {
    throw new UnknownCurrencyError(String(kind));
  }

  return {
    id: dto.id,
    name: dto.name,
    kind,
    // Sin el campo (backend anterior al catálogo) se deduce del código: 1 normal, 2 tarjeta.
    accountKindId: dto.accountKindId ?? (kind === 'credit_card' ? 2 : 1),
    initialBalance: dto.initialBalance,
    // Mientras el backend no lo informe, el saldo actual es el inicial.
    currentBalance: dto.currentBalance ?? dto.initialBalance,
    currency: dto.currency,
    currencyId: dto.currencyId,
    isActive: dto.isActive,
    hasTransactions: dto.hasTransactions ?? false,
    openingDate: dto.openingDate,
    creditLimit: dto.creditLimit ?? null,
    statementDay: dto.statementDay ?? null,
    paymentDay: dto.paymentDay ?? null,
    availableCredit: dto.availableCredit ?? null,
    nextStatementDate: dto.nextStatementDate ? toDay(dto.nextStatementDate) : null,
    nextPaymentDueDate: dto.nextPaymentDueDate ? toDay(dto.nextPaymentDueDate) : null,
    isCushion: dto.isCushion ?? false,
    financialInstitutionId: dto.financialInstitutionId ?? null,
    financialInstitution: dto.financialInstitution ?? null,
    // Un producto que la app no conoce se trata como sin clasificar en vez de inventarlo.
    financialProduct: knownCode(FINANCIAL_PRODUCTS, dto.financialProduct),
    lowAmount: toLowAmountSummary(dto.lowAmount),
    warnings: dto.warnings ?? [],
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

/** Los campos de tarjeta solo se envían en una tarjeta, y el cupo solo si se registró. */
function toRequest(draft: AccountDraft): AccountRequestDto {
  const body: AccountRequestDto = {
    name: draft.name,
    accountKindId: draft.accountKindId,
    initialBalance: draft.initialBalance,
    currencyId: draft.currencyId,
    openingDate: draft.openingDate,
    // Una deuda no es ahorro: una tarjeta nunca va al colchón.
    isCushion: draft.kind !== 'credit_card' && draft.isCushion,
  };

  // Fase 08: la entidad se envía siempre (null la quita); el producto solo si se eligió, y la fecha solo con él.
  if (draft.financialInstitutionId !== undefined) {
    body.financialInstitutionId = draft.financialInstitutionId;
  }
  if (draft.financialProduct) {
    body.financialProduct = draft.financialProduct;

    if (draft.productEffectiveFrom) {
      body.productEffectiveFrom = draft.productEffectiveFrom;
    }
  }

  if (draft.kind === 'credit_card') {
    if (draft.creditLimit !== null) {
      body.creditLimit = draft.creditLimit;
    }
    if (draft.statementDay !== null) {
      body.statementDay = draft.statementDay;
    }
    if (draft.paymentDay !== null) {
      body.paymentDay = draft.paymentDay;
    }
  }

  return body;
}

function toMonth(dto: StatementMonthDto | null | undefined): CardMonth | null {
  return dto ? { year: dto.year, month: dto.month } : null;
}

/**
 * Conciliación de intereses. Sin el campo (backend anterior a la fase 06) todo el interés es proyectado y estimado:
 * nunca se presenta como confirmado algo que el backend no confirmó.
 */
function toInterest(dto: StatementDto, items: StatementItemDto[]): StatementInterest {
  const interest = dto.interest;

  if (!interest) {
    const projected = items.reduce((sum, item) => sum + item.interest, 0);

    return {
      status: 'projected',
      projected,
      confirmed: 0,
      estimated: projected,
      individuallyConfirmed: 0,
      statementBilledInterest: null,
      unallocated: 0,
      difference: null,
      statementConfirmedAt: null,
    };
  }

  return {
    status: toInterestStatus(interest.status),
    projected: interest.projected,
    confirmed: interest.confirmed,
    estimated: interest.estimated,
    individuallyConfirmed: interest.individuallyConfirmed,
    statementBilledInterest: interest.statementBilledInterest ?? null,
    unallocated: interest.unallocated,
    difference: interest.difference ?? null,
    statementConfirmedAt: interest.statementConfirmedAt ?? null,
  };
}

function toStatement(dto: StatementDto): CardStatement {
  if (!isStatementStatus(dto.status)) {
    throw new UnknownCurrencyError(String(dto.status));
  }

  const items = dto.items ?? [];
  const interest = toInterest(dto, items);

  return {
    accountId: dto.accountId,
    month: { year: dto.year, month: dto.month },
    statementDay: dto.statementDay,
    periodStart: toDay(dto.periodStart),
    periodEnd: toDay(dto.periodEnd),
    paymentDueDate: toDay(dto.paymentDueDate),
    total: dto.total,
    paymentsTotal: dto.paymentsTotal,
    balanceDue: dto.balanceDue,
    status: dto.status,
    openingDebt: dto.openingDebt ?? 0,
    items: items.map((item) => ({
      transactionId: item.transactionId,
      kind: toStatementItemKind(item.kind),
      description: item.description ?? null,
      categoryName: item.categoryName ?? null,
      purchaseDate: toDay(item.purchaseDate),
      number: item.number,
      installments: item.installments,
      principal: item.principal,
      interest: item.interest,
      amount: item.amount,
      installmentId: item.installmentId ?? 0,
      dueDate: item.dueDate ? toDay(item.dueDate) : null,
      billedInterest: item.billedInterest ?? null,
      interestDifference: item.interestDifference ?? null,
      interestStatus: toInterestStatus(item.interestStatus),
      coveredByStatement: item.coveredByStatement ?? false,
      total: item.total ?? item.amount,
    })),
    payments: (dto.payments ?? []).map((payment) => ({
      transactionId: payment.transactionId,
      date: payment.date,
      fromAccountId: payment.fromAccountId,
      fromAccountName: payment.fromAccountName,
      paymentAmount: payment.paymentAmount,
      appliedAmount: payment.appliedAmount,
    })),
    previous: toMonth(dto.previous),
    next: toMonth(dto.next),
    interest,
    principal: dto.principal ?? items.filter((item) => item.kind !== 'fee').reduce((sum, item) => sum + item.principal, 0),
    fees: dto.fees ?? items.filter((item) => item.kind === 'fee').reduce((sum, item) => sum + item.principal, 0),
    projectedTotal: dto.projectedTotal ?? dto.total,
    confirmedTotal: dto.confirmedTotal ?? null,
    // Sin el campo, el total incluye intereses proyectados: se trata como estimado si hay alguno.
    isEstimated: dto.isEstimated ?? interest.estimated > 0,
    canConfirmInterest: dto.canConfirmInterest ?? false,
  };
}

/**
 * Extrae `data` del sobre de respuesta. `requireData` en false acepta un éxito sin `data`,
 * como el de la desactivación.
 */
export function unwrap<T>(requireData = true): OperatorFunction<ApiResponse<T>, T> {
  return map((response) => {
    // Un 2xx es éxito salvo que el sobre diga lo contrario.
    if (!response?.isSuccess || (requireData && response.data === null)) {
      throw response;
    }

    // Solo llega null cuando `requireData` es false, y ese llamador descarta el valor.
    return response.data as T;
  });
}

/** Convierte cualquier fallo del backend en un `AccountError` traducido que conserva su código. */
export function toAccountError(error: unknown, transloco: TranslocoService): AccountError {
  if (error instanceof UnknownCurrencyError) {
    return new AccountError(transloco.translate(GENERIC_ERROR_KEY));
  }

  const code = apiErrorCode(error);
  const message = resolveApiError(error, ACCOUNT_ERROR_KEYS, (key) => transloco.translate(key, ACCOUNT_ERROR_PARAMS));

  return new AccountError(message, isAccountErrorCode(code) ? code : null);
}

@Injectable()
export class AccountHttpRepository extends AccountRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly baseUrl = `${environment.apiUrl}/api/v1/accounts`;

  list(): Observable<Account[]> {
    return this.http.get<ApiResponse<AccountDto[]>>(this.baseUrl).pipe(
      unwrap(),
      map((dtos) => dtos.map(toAccount)),
      this.toErrors(),
    );
  }

  get(id: number): Observable<Account> {
    return this.http.get<ApiResponse<AccountDto>>(`${this.baseUrl}/${id}`).pipe(unwrap(), map(toAccount), this.toErrors());
  }

  create(draft: AccountDraft): Observable<Account> {
    return this.http
      .post<ApiResponse<AccountDto>>(this.baseUrl, toRequest(draft))
      .pipe(unwrap(), map(toAccount), this.toErrors());
  }

  update(id: number, draft: AccountDraft): Observable<Account> {
    return this.http
      .put<ApiResponse<AccountDto>>(`${this.baseUrl}/${id}`, toRequest(draft))
      .pipe(unwrap(), map(toAccount), this.toErrors());
  }

  deactivate(id: number): Observable<void> {
    return this.http.delete<ApiResponse<unknown>>(`${this.baseUrl}/${id}`).pipe(
      unwrap(false),
      map(() => undefined),
      this.toErrors(),
    );
  }

  statement(id: number, month?: CardMonth): Observable<CardStatement> {
    const params = month ? new HttpParams().set('year', month.year).set('month', month.month) : undefined;

    return this.http
      .get<ApiResponse<StatementDto>>(`${this.baseUrl}/${id}/statement`, { params })
      .pipe(unwrap(), map(toStatement), this.toErrors());
  }

  confirmInstallmentInterest(accountId: number, installmentId: number, billedInterest: number): Observable<void> {
    const body: BilledInterestRequestDto = { billedInterest };

    return this.http
      .put<ApiResponse<unknown>>(`${this.baseUrl}/${accountId}/installments/${installmentId}/interest`, body)
      .pipe(unwrap(false), map(() => undefined), this.toErrors());
  }

  clearInstallmentInterest(accountId: number, installmentId: number): Observable<void> {
    return this.http
      .delete<ApiResponse<unknown>>(`${this.baseUrl}/${accountId}/installments/${installmentId}/interest`)
      .pipe(unwrap(false), map(() => undefined), this.toErrors());
  }

  confirmStatementInterest(accountId: number, month: CardMonth, billedInterest: number): Observable<void> {
    const body: BilledInterestRequestDto = { billedInterest };

    return this.http
      .put<ApiResponse<unknown>>(this.statementInterestUrl(accountId, month), body)
      .pipe(unwrap(false), map(() => undefined), this.toErrors());
  }

  clearStatementInterest(accountId: number, month: CardMonth): Observable<void> {
    return this.http
      .delete<ApiResponse<unknown>>(this.statementInterestUrl(accountId, month))
      .pipe(unwrap(false), map(() => undefined), this.toErrors());
  }

  private statementInterestUrl(accountId: number, { year, month }: CardMonth): string {
    return `${this.baseUrl}/${accountId}/statements/${year}/${month}/interest`;
  }

  private toErrors<T>(): OperatorFunction<T, T> {
    return pipe(catchError((error: unknown) => throwError(() => toAccountError(error, this.transloco))));
  }
}

/**
 * Lee el catálogo de tipos de cuenta y deja solo los que la app sabe manejar. Se pide una vez
 * mientras viva la ruta de cuentas; si falla, la siguiente llamada vuelve a intentarlo.
 */
@Injectable()
export class AccountKindHttpRepository extends AccountKindRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/account-kinds`;
  private cache: Observable<AccountKindOption[]> | null = null;

  list(): Observable<AccountKindOption[]> {
    this.cache ??= this.http.get<ApiResponse<AccountKindDto[]>>(this.url).pipe(
      unwrap(),
      map((dtos) =>
        dtos.flatMap((dto): AccountKindOption[] =>
          isAccountKind(dto.code) ? [{ id: dto.id, code: dto.code, name: dto.name }] : [],
        ),
      ),
      catchError((error: unknown) => {
        this.cache = null;
        return throwError(() => toAccountError(error, this.transloco));
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );

    return this.cache;
  }
}
