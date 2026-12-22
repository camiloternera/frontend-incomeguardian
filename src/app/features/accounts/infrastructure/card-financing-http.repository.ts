import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, OperatorFunction, catchError, map, pipe, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import {
  AMORTIZATION_METHODS,
  AmortizationMethod,
  CardFinancing,
  CardInterestRate,
  CardInterestRateDraft,
  CardRatesHistory,
  FINANCED_PURCHASE_KINDS,
  FinancingInfo,
  FinancingInstallment,
  OpeningBalanceReconciliation,
  PREPAYMENT_KINDS,
  PREPAYMENT_STRATEGIES,
  PROMOTION_KINDS,
  PreexistingDebtDraft,
  PreexistingDebtResult,
  PrepaymentDraft,
  PrepaymentResult,
  RATE_KINDS,
  RATE_SOURCES,
  RATE_TYPES,
  ScheduleHistory,
  ScheduleStatus,
  ScheduleSummary,
  codeOf,
} from '../domain/card-financing';
import { CardFinancingRepository, FinancingCategoryOption, FinancingCategoryRepository } from '../domain/card-financing.repository';
import { UnknownCurrencyError, toAccountError, toDay, unwrap } from './account-http.repository';
import {
  CardFinancingDto,
  CardFinancingSettingsRequestDto,
  CardInterestRateDto,
  CardInterestRateRequestDto,
  CardRatesHistoryDto,
  FinancingDto,
  FinancingInstallmentDto,
  OpeningBalanceDto,
  PreexistingDebtDto,
  PreexistingDebtRequestDto,
  PrepaymentDto,
  PrepaymentRequestDto,
  ScheduleConfirmationRequestDto,
  ScheduleHistoryDto,
  ScheduleSummaryDto,
} from './card-financing.dto';

/** Método conocido; uno desconocido es una respuesta inválida (no se inventa cuál aplica). */
function toMethod(value: string): AmortizationMethod {
  const method = codeOf(AMORTIZATION_METHODS, value);

  if (!method) {
    throw new UnknownCurrencyError(value);
  }

  return method;
}

/** Un cronograma desconocido se trata como confirmado: nunca se pide confirmar algo que el backend no marcó. */
function toScheduleStatus(value: string | null | undefined): ScheduleStatus {
  return value === 'pendingBankConfirmation' ? 'pendingBankConfirmation' : 'confirmed';
}

function toRate(dto: CardInterestRateDto): CardInterestRate {
  return {
    id: dto.id,
    annualRate: dto.annualRate,
    monthlyRate: dto.monthlyRate,
    effectiveFrom: toDay(dto.effectiveFrom),
    effectiveTo: dto.effectiveTo ? toDay(dto.effectiveTo) : null,
    createdAt: dto.createdAt,
    isCurrent: dto.isCurrent,
  };
}

function toHistory(dto: CardRatesHistoryDto): CardRatesHistory {
  return {
    accountId: dto.accountId,
    currentRate: dto.currentRate ? toRate(dto.currentRate) : null,
    defaultAmortizationMethod: toMethod(dto.defaultAmortizationMethod),
    rates: (dto.rates ?? []).map(toRate),
  };
}

export function toFinancingInfo(dto: FinancingDto | null | undefined): FinancingInfo | null {
  if (!dto) {
    return null;
  }

  return {
    rateKind: codeOf(RATE_KINDS, dto.rateKind),
    rateSource: codeOf(RATE_SOURCES, dto.rateSource),
    rateType: codeOf(RATE_TYPES, dto.rateType),
    amortizationMethod: codeOf(AMORTIZATION_METHODS, dto.amortizationMethod),
    promotion: codeOf(PROMOTION_KINDS, dto.promotion),
    promotionInstallments: dto.promotionInstallments ?? null,
    promotionAnnualRate: dto.promotionAnnualRate ?? null,
    projectionIncomplete: dto.projectionIncomplete === true,
    scheduleStatus: toScheduleStatus(dto.scheduleStatus),
  };
}

function toInstallment(dto: FinancingInstallmentDto): FinancingInstallment {
  return {
    number: dto.number,
    year: dto.year,
    month: dto.month,
    statementDate: toDay(dto.statementDate),
    principal: dto.principal,
    interest: dto.interest,
    amount: dto.amount,
    annualRate: dto.annualRate ?? null,
    rateUnknown: dto.rateUnknown === true,
  };
}

function toOpeningBalance(dto: OpeningBalanceDto): OpeningBalanceReconciliation {
  return {
    openingDebt: dto.openingDebt,
    detailedPrincipal: dto.detailedPrincipal,
    detailedBilledInterest: dto.detailedBilledInterest,
    residual: dto.residual,
    isReconciled: dto.isReconciled,
  };
}

function toFinancing(dto: CardFinancingDto): CardFinancing {
  return {
    accountId: dto.accountId,
    currency: dto.currency,
    currentReferenceRate: dto.currentReferenceRate ? toRate(dto.currentReferenceRate) : null,
    defaultAmortizationMethod: toMethod(dto.defaultAmortizationMethod),
    openingBalance: toOpeningBalance(dto.openingBalance),
    totals: { ...dto.totals },
    // Una clase de compra desconocida se omite en vez de mostrarla con acciones que no le aplican.
    purchases: (dto.purchases ?? []).flatMap((item) => {
      const kind = codeOf(FINANCED_PURCHASE_KINDS, item.kind);

      return kind
        ? [
            {
              transactionId: item.transactionId,
              description: item.description ?? null,
              categoryId: item.categoryId ?? null,
              date: item.date,
              kind,
              amount: item.amount,
              installmentCount: item.installmentCount,
              remainingInstallments: item.remainingInstallments,
              pendingPrincipal: item.pendingPrincipal,
              projectedInterest: item.projectedInterest,
              confirmedInterest: item.confirmedInterest,
              pendingConfirmationInterest: item.pendingConfirmationInterest,
              nextInstallment: item.nextInstallment
                ? {
                    ...item.nextInstallment,
                    statementDate: toDay(item.nextInstallment.statementDate),
                    dueDate: toDay(item.nextInstallment.dueDate),
                  }
                : null,
              financing: toFinancingInfo(item.financing),
              projectionIncomplete: item.projectionIncomplete === true,
              prepayments: item.prepayments ?? 0,
              canPrepay: item.canPrepay === true,
            },
          ]
        : [];
    }),
  };
}

/** Lo opcional que viene en null no se envía; la tasa solo va si es conocida. */
function toDebtRequest(draft: PreexistingDebtDraft): PreexistingDebtRequestDto {
  const body: PreexistingDebtRequestDto = {
    pendingPrincipal: draft.pendingPrincipal,
    pendingInstallments: draft.pendingInstallments,
    nextDueDate: draft.nextDueDate,
    rateKind: draft.rateKind,
    includedInOpeningBalance: draft.includedInOpeningBalance,
  };

  if (draft.description) {
    body.description = draft.description;
  }
  if (draft.categoryId !== null) {
    body.categoryId = draft.categoryId;
  }
  if (draft.originalPurchaseDate) {
    body.originalPurchaseDate = draft.originalPurchaseDate;
  }
  if (draft.originalAmount !== null) {
    body.originalAmount = draft.originalAmount;
  }
  if (draft.originalInstallments !== null) {
    body.originalInstallments = draft.originalInstallments;
  }
  if (draft.paidInstallments !== null) {
    body.paidInstallments = draft.paidInstallments;
  }
  if (draft.rateKind === 'known' && draft.annualInterestRate !== null) {
    body.annualInterestRate = draft.annualInterestRate;
  }
  if (draft.amortizationMethod !== null) {
    body.amortizationMethod = draft.amortizationMethod;
  }
  // Los intereses facturados solo existen dentro del saldo inicial.
  if (draft.includedInOpeningBalance && draft.pendingBilledInterest !== null) {
    body.pendingBilledInterest = draft.pendingBilledInterest;
  }

  return body;
}

function toDebtResult(dto: PreexistingDebtDto): PreexistingDebtResult {
  return {
    transactionId: dto.transactionId ?? null,
    pendingPrincipal: dto.pendingPrincipal,
    projectedInterest: dto.projectedInterest,
    projectionIncomplete: dto.projectionIncomplete === true,
    financing: toFinancingInfo(dto.financing),
    schedule: (dto.schedule ?? []).map(toInstallment),
    openingBalance: toOpeningBalance(dto.openingBalance),
  };
}

/** Va exactamente una fuente del pago: el pago ya registrado o la cuenta desde la que se crea. */
function toPrepaymentRequest(draft: PrepaymentDraft): PrepaymentRequestDto {
  const body: PrepaymentRequestDto =
    draft.kind === 'principal'
      ? { kind: 'principal', amount: draft.amount, strategy: draft.strategy }
      : { kind: 'installments', installments: draft.installments };

  if (draft.source.kind === 'payment') {
    body.paymentTransactionId = draft.source.paymentTransactionId;
  } else {
    body.fromAccountId = draft.source.fromAccountId;
  }

  return body;
}

function toSummary(dto: ScheduleSummaryDto): ScheduleSummary {
  return {
    principal: dto.principal,
    installments: dto.installments,
    projectedInterest: dto.projectedInterest,
    nextInstallmentAmount: dto.nextInstallmentAmount ?? null,
    lastStatementDate: dto.lastStatementDate ? toDay(dto.lastStatementDate) : null,
  };
}

function toPrepaymentResult(dto: PrepaymentDto): PrepaymentResult {
  const kind = codeOf(PREPAYMENT_KINDS, dto.kind);

  if (!kind) {
    throw new UnknownCurrencyError(dto.kind);
  }

  return {
    transactionId: dto.transactionId,
    kind,
    strategy: codeOf(PREPAYMENT_STRATEGIES, dto.strategy),
    amount: dto.amount,
    prepaidInstallments: dto.prepaidInstallments ?? null,
    before: toSummary(dto.before),
    after: toSummary(dto.after),
    interestSaved: dto.interestSaved,
    projectionIncomplete: dto.projectionIncomplete === true,
    scheduleStatus: toScheduleStatus(dto.scheduleStatus),
    beforeSchedule: (dto.beforeSchedule ?? []).map(toInstallment),
    afterSchedule: (dto.afterSchedule ?? []).map(toInstallment),
    prepaymentId: dto.prepaymentId ?? null,
    paymentTransactionId: dto.paymentTransactionId ?? null,
  };
}

/** Cuántas cuotas tiene un cronograma guardado en JSON; null si no se puede leer. */
function scheduleLength(json: string | null | undefined): number | null {
  try {
    const value: unknown = JSON.parse(json ?? '');

    return Array.isArray(value) ? value.length : null;
  } catch {
    return null;
  }
}

function toScheduleHistory(dto: ScheduleHistoryDto): ScheduleHistory {
  return {
    transactionId: dto.transactionId,
    scheduleStatus: toScheduleStatus(dto.scheduleStatus),
    prepayments: (dto.prepayments ?? []).flatMap((item) => {
      const kind = codeOf(PREPAYMENT_KINDS, item.kind);

      return kind
        ? [
            {
              ...item,
              kind,
              strategy: codeOf(PREPAYMENT_STRATEGIES, item.strategy),
              prepaidInstallments: item.prepaidInstallments ?? null,
              appliedOn: toDay(item.appliedOn),
            },
          ]
        : [];
    }),
    revisions: (dto.revisions ?? []).map((item) => ({
      id: item.id,
      reason: item.reason === 'scheduleConfirmed' ? 'scheduleConfirmed' : 'prepayment',
      prepaymentId: item.prepaymentId ?? null,
      previousInstallments: scheduleLength(item.previousSchedule),
      newInstallments: scheduleLength(item.newSchedule),
      createdAt: item.createdAt,
    })),
  };
}

/** Encabezado con el que el backend reconoce los reintentos de una misma operación. */
const IDEMPOTENCY_HEADER = 'Idempotency-Key';

@Injectable()
export class CardFinancingHttpRepository extends CardFinancingRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly baseUrl = `${environment.apiUrl}/api/v1/accounts`;

  financing(accountId: number): Observable<CardFinancing> {
    return this.http
      .get<ApiResponse<CardFinancingDto>>(`${this.baseUrl}/${accountId}/financing`)
      .pipe(unwrap(), map(toFinancing), this.toErrors());
  }

  setDefaultMethod(accountId: number, method: AmortizationMethod): Observable<CardRatesHistory> {
    const body: CardFinancingSettingsRequestDto = { defaultAmortizationMethod: method };

    return this.http
      .put<ApiResponse<CardRatesHistoryDto>>(`${this.baseUrl}/${accountId}/financing/settings`, body)
      .pipe(unwrap(), map(toHistory), this.toErrors());
  }

  rates(accountId: number): Observable<CardRatesHistory> {
    return this.http
      .get<ApiResponse<CardRatesHistoryDto>>(`${this.baseUrl}/${accountId}/interest-rates`)
      .pipe(unwrap(), map(toHistory), this.toErrors());
  }

  addRate(accountId: number, draft: CardInterestRateDraft): Observable<CardRatesHistory> {
    const body: CardInterestRateRequestDto = { annualRate: draft.annualRate, effectiveFrom: draft.effectiveFrom };

    if (draft.effectiveTo) {
      body.effectiveTo = draft.effectiveTo;
    }

    return this.http
      .post<ApiResponse<CardRatesHistoryDto>>(`${this.baseUrl}/${accountId}/interest-rates`, body)
      .pipe(unwrap(), map(toHistory), this.toErrors());
  }

  deleteRate(accountId: number, rateId: number): Observable<CardRatesHistory> {
    return this.http
      .delete<ApiResponse<CardRatesHistoryDto>>(`${this.baseUrl}/${accountId}/interest-rates/${rateId}`)
      .pipe(unwrap(), map(toHistory), this.toErrors());
  }

  previewPreexistingDebt(accountId: number, draft: PreexistingDebtDraft): Observable<PreexistingDebtResult> {
    return this.http
      .post<ApiResponse<PreexistingDebtDto>>(`${this.baseUrl}/${accountId}/preexisting-debts/preview`, toDebtRequest(draft))
      .pipe(unwrap(), map(toDebtResult), this.toErrors());
  }

  createPreexistingDebt(accountId: number, draft: PreexistingDebtDraft, idempotencyKey: string): Observable<PreexistingDebtResult> {
    return this.http
      .post<ApiResponse<PreexistingDebtDto>>(`${this.baseUrl}/${accountId}/preexisting-debts`, toDebtRequest(draft), {
        headers: { [IDEMPOTENCY_HEADER]: idempotencyKey },
      })
      .pipe(unwrap(), map(toDebtResult), this.toErrors());
  }

  deletePreexistingDebt(accountId: number, transactionId: number): Observable<void> {
    return this.http
      .delete<ApiResponse<unknown>>(`${this.baseUrl}/${accountId}/preexisting-debts/${transactionId}`)
      .pipe(unwrap(false), map(() => undefined), this.toErrors());
  }

  previewPrepayment(accountId: number, transactionId: number, draft: PrepaymentDraft): Observable<PrepaymentResult> {
    return this.http
      .post<ApiResponse<PrepaymentDto>>(this.purchaseUrl(accountId, transactionId, 'prepayments/preview'), toPrepaymentRequest(draft))
      .pipe(unwrap(), map(toPrepaymentResult), this.toErrors());
  }

  applyPrepayment(
    accountId: number,
    transactionId: number,
    draft: PrepaymentDraft,
    idempotencyKey: string,
  ): Observable<PrepaymentResult> {
    return this.http
      .post<ApiResponse<PrepaymentDto>>(this.purchaseUrl(accountId, transactionId, 'prepayments'), toPrepaymentRequest(draft), {
        headers: { [IDEMPOTENCY_HEADER]: idempotencyKey },
      })
      .pipe(unwrap(), map(toPrepaymentResult), this.toErrors());
  }

  confirmSchedule(accountId: number, transactionId: number, installments: number): Observable<ScheduleHistory> {
    const body: ScheduleConfirmationRequestDto = { installments };

    return this.http
      .post<ApiResponse<ScheduleHistoryDto>>(this.purchaseUrl(accountId, transactionId, 'schedule/confirm'), body)
      .pipe(unwrap(), map(toScheduleHistory), this.toErrors());
  }

  scheduleHistory(accountId: number, transactionId: number): Observable<ScheduleHistory> {
    return this.http
      .get<ApiResponse<ScheduleHistoryDto>>(this.purchaseUrl(accountId, transactionId, 'schedule-history'))
      .pipe(unwrap(), map(toScheduleHistory), this.toErrors());
  }

  private purchaseUrl(accountId: number, transactionId: number, path: string): string {
    return `${this.baseUrl}/${accountId}/purchases/${transactionId}/${path}`;
  }

  private toErrors<T>(): OperatorFunction<T, T> {
    return pipe(catchError((error: unknown) => throwError(() => toAccountError(error, this.transloco))));
  }
}

/** Lo que se lee de `GET /api/v1/categories`; ignora el resto de campos. */
interface FinancingCategoryDto {
  id: number;
  name: string;
  isActive?: boolean | null;
}

/** Id del tipo «gasto» en el backend (`transactionTypeId`). */
const EXPENSE_TYPE_ID = 2;

/** Las categorías de gasto activas del usuario, ordenadas por nombre. */
@Injectable()
export class FinancingCategoryHttpRepository extends FinancingCategoryRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/categories`;

  expenseCategories(): Observable<FinancingCategoryOption[]> {
    const params = new HttpParams().set('transactionTypeId', EXPENSE_TYPE_ID);

    return this.http.get<ApiResponse<FinancingCategoryDto[]>>(this.url, { params }).pipe(
      unwrap(),
      map((dtos) =>
        dtos
          .filter((dto) => dto.isActive !== false)
          .map((dto) => ({ id: dto.id, name: dto.name }))
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
      ),
      catchError((error: unknown) => throwError(() => toAccountError(error, this.transloco))),
    );
  }
}
