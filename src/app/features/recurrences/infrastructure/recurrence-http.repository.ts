import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, OperatorFunction, catchError, map, pipe, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import { GENERIC_ERROR_KEY, apiErrorCode, resolveApiError } from '@core/http/api-error';
import {
  LinkCandidate,
  ManualOccurrenceStatus,
  OccurrenceAdjustment,
  OccurrenceConfirmation,
  OccurrenceConfirmationDraft,
  OccurrenceQuery,
  RecurrenceAccountOption,
  RecurrenceCategoryOption,
  RecurrenceType,
  RecurringFromTransactionDraft,
  RecurringMovement,
  RecurringMovementDraft,
  RecurringOccurrence,
  isRecurrenceType,
} from '../domain/recurrence';
import {
  RecurrenceError,
  RecurrenceErrorCode,
  isRecurrenceErrorCode,
} from '../domain/recurrence-error';
import {
  RecurrenceAccountOptionsRepository,
  RecurrenceCategoryOptionsRepository,
  RecurrenceLinkCandidatesRepository,
  RecurrenceRepository,
} from '../domain/recurrence.repository';
import {
  LinkCandidatePageDto,
  OccurrenceConfirmationDto,
  RecurrenceAccountOptionDto,
  RecurrenceCategoryOptionDto,
  RecurringMovementDto,
  RecurringOccurrenceDto,
} from './recurrence.dto';
import {
  UnknownRecurrenceValueError,
  toConfirmRequest,
  toConfirmation,
  toFromTransactionRequest,
  toMovementRequest,
  toOccurrence,
  toRecurringMovement,
} from './recurrence.mapper';

/** Cada código conocido del backend para recurrentes, asociado a su clave de traducción. */
export const RECURRENCE_ERROR_KEYS: Record<string, string> = Object.fromEntries(
  Object.values(RecurrenceErrorCode).map((code) => [code, `recurrences.errors.${code}`]),
);

const CATEGORY_TYPE_IDS: Record<RecurrenceType, number> = { income: 1, expense: 2, transfer: 3 };
const CATEGORY_TYPES_BY_ID = new Map<number, RecurrenceType>(
  Object.entries(CATEGORY_TYPE_IDS).map(([type, id]) => [id, type as RecurrenceType]),
);

/** Un 2xx es éxito salvo que el sobre diga lo contrario. */
function unwrap<T>(requireData = true): OperatorFunction<ApiResponse<T>, T> {
  return map((response) => {
    if (
      !response?.isSuccess ||
      (requireData && (response.data === null || response.data === undefined))
    ) {
      throw response;
    }

    return response.data as T;
  });
}

/** Convierte cualquier fallo en un `RecurrenceError` traducido que conserva su código. */
export function toRecurrenceError(error: unknown, transloco: TranslocoService): RecurrenceError {
  if (error instanceof UnknownRecurrenceValueError) {
    return new RecurrenceError(transloco.translate(GENERIC_ERROR_KEY));
  }

  const code = apiErrorCode(error);
  const message = resolveApiError(error, RECURRENCE_ERROR_KEYS, (key) => transloco.translate(key));

  return new RecurrenceError(message, isRecurrenceErrorCode(code) ? code : null);
}

function toErrors<T>(transloco: TranslocoService): OperatorFunction<T, T> {
  return pipe(
    catchError((error: unknown) => throwError(() => toRecurrenceError(error, transloco))),
  );
}

/** Adaptador HTTP de las reglas recurrentes y sus ocurrencias (fase 10). */
@Injectable()
export class RecurrenceHttpRepository extends RecurrenceRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly apiUrl = `${environment.apiUrl}/api/v1`;

  list(): Observable<RecurringMovement[]> {
    return this.http
      .get<ApiResponse<RecurringMovementDto[]>>(`${this.apiUrl}/recurring-movements`)
      .pipe(
        unwrap(),
        map((dtos) => dtos.map(toRecurringMovement)),
        toErrors(this.transloco),
      );
  }

  get(id: number): Observable<RecurringMovement> {
    return this.movement(
      this.http.get<ApiResponse<RecurringMovementDto>>(`${this.apiUrl}/recurring-movements/${id}`),
    );
  }

  create(draft: RecurringMovementDraft): Observable<RecurringMovement> {
    return this.movement(
      this.http.post<ApiResponse<RecurringMovementDto>>(
        `${this.apiUrl}/recurring-movements`,
        toMovementRequest(draft),
      ),
    );
  }

  update(id: number, draft: RecurringMovementDraft): Observable<RecurringMovement> {
    return this.movement(
      this.http.put<ApiResponse<RecurringMovementDto>>(
        `${this.apiUrl}/recurring-movements/${id}`,
        toMovementRequest(draft),
      ),
    );
  }

  pause(id: number): Observable<RecurringMovement> {
    return this.movement(
      this.http.patch<ApiResponse<RecurringMovementDto>>(
        `${this.apiUrl}/recurring-movements/${id}/pause`,
        null,
      ),
    );
  }

  resume(id: number): Observable<RecurringMovement> {
    return this.movement(
      this.http.patch<ApiResponse<RecurringMovementDto>>(
        `${this.apiUrl}/recurring-movements/${id}/resume`,
        null,
      ),
    );
  }

  remove(id: number): Observable<void> {
    return this.http.delete<ApiResponse<unknown>>(`${this.apiUrl}/recurring-movements/${id}`).pipe(
      unwrap(false),
      map(() => undefined),
      toErrors(this.transloco),
    );
  }

  fromTransaction(
    transactionId: number,
    draft: RecurringFromTransactionDraft,
  ): Observable<RecurringMovement> {
    return this.movement(
      this.http.post<ApiResponse<RecurringMovementDto>>(
        `${this.apiUrl}/transactions/${transactionId}/recurring`,
        toFromTransactionRequest(draft),
      ),
    );
  }

  occurrences(query: OccurrenceQuery): Observable<RecurringOccurrence[]> {
    let params = new HttpParams();

    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        params = params.set(key, value);
      }
    }

    return this.http
      .get<ApiResponse<RecurringOccurrenceDto[]>>(`${this.apiUrl}/recurring-occurrences`, {
        params,
      })
      .pipe(
        unwrap(),
        map((dtos) => dtos.map(toOccurrence)),
        toErrors(this.transloco),
      );
  }

  confirm(
    occurrenceId: number,
    draft: OccurrenceConfirmationDraft | null,
  ): Observable<OccurrenceConfirmation> {
    return this.http
      .post<ApiResponse<OccurrenceConfirmationDto>>(
        `${this.apiUrl}/recurring-occurrences/${occurrenceId}/confirm`,
        toConfirmRequest(draft),
      )
      .pipe(unwrap(), map(toConfirmation), toErrors(this.transloco));
  }

  link(occurrenceId: number, transactionId: number): Observable<RecurringOccurrence> {
    return this.occurrence(
      this.http.post<ApiResponse<RecurringOccurrenceDto>>(
        `${this.apiUrl}/recurring-occurrences/${occurrenceId}/link`,
        {
          transactionId,
        },
      ),
    );
  }

  setStatus(
    occurrenceId: number,
    status: ManualOccurrenceStatus,
    note: string | null,
  ): Observable<RecurringOccurrence> {
    return this.occurrence(
      this.http.put<ApiResponse<RecurringOccurrenceDto>>(
        `${this.apiUrl}/recurring-occurrences/${occurrenceId}/status`,
        {
          status,
          note,
        },
      ),
    );
  }

  adjust(occurrenceId: number, adjustment: OccurrenceAdjustment): Observable<RecurringOccurrence> {
    return this.occurrence(
      this.http.put<ApiResponse<RecurringOccurrenceDto>>(
        `${this.apiUrl}/recurring-occurrences/${occurrenceId}`,
        adjustment,
      ),
    );
  }

  snooze(occurrenceId: number, until: string | null): Observable<RecurringOccurrence> {
    return this.occurrence(
      this.http.put<ApiResponse<RecurringOccurrenceDto>>(
        `${this.apiUrl}/recurring-occurrences/${occurrenceId}/snooze`,
        { until },
      ),
    );
  }

  private movement(
    request: Observable<ApiResponse<RecurringMovementDto>>,
  ): Observable<RecurringMovement> {
    return request.pipe(unwrap(), map(toRecurringMovement), toErrors(this.transloco));
  }

  private occurrence(
    request: Observable<ApiResponse<RecurringOccurrenceDto>>,
  ): Observable<RecurringOccurrence> {
    return request.pipe(unwrap(), map(toOccurrence), toErrors(this.transloco));
  }
}

/** Las cuentas del usuario, leídas del mismo backend que `accounts` (un dominio no importa de otro). */
@Injectable()
export class RecurrenceAccountOptionsHttpRepository extends RecurrenceAccountOptionsRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/accounts`;

  list(): Observable<RecurrenceAccountOption[]> {
    return this.http.get<ApiResponse<RecurrenceAccountOptionDto[]>>(this.url).pipe(
      unwrap(),
      map((dtos) =>
        dtos.map((dto) => ({
          id: dto.id,
          name: dto.name,
          currency: dto.currency,
          isActive: dto.isActive,
          isCreditCard: dto.kind === 'credit_card',
        })),
      ),
      toErrors(this.transloco),
    );
  }
}

/** Desfase de la hora de Colombia (UTC−5) en horas, para pedir días completos como instantes UTC. */
const COLOMBIA_OFFSET_HOURS = 5;

/** Inicio del día `YYYY-MM-DD` en Colombia como instante UTC (`…T05:00:00.000Z`). */
function startOfColombiaDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);

  return new Date(Date.UTC(year, month - 1, date, COLOMBIA_OFFSET_HOURS)).toISOString();
}

/** Fin del día `YYYY-MM-DD` en Colombia como instante UTC. */
function endOfColombiaDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);

  return new Date(Date.UTC(year, month - 1, date + 1, COLOMBIA_OFFSET_HOURS) - 1).toISOString();
}

/** El día en Colombia de un instante UTC. */
function colombiaDay(instant: string): string {
  return new Date(new Date(instant).getTime() - COLOMBIA_OFFSET_HOURS * 3_600_000)
    .toISOString()
    .slice(0, 10);
}

/** Movimientos registrados en un rango, del mismo backend que `transactions` (primera página, hasta 50). */
@Injectable()
export class RecurrenceLinkCandidatesHttpRepository extends RecurrenceLinkCandidatesRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/transactions`;

  list(from: string, to: string, accountId: number | null): Observable<LinkCandidate[]> {
    let params = new HttpParams()
      .set('page', 1)
      .set('pageSize', 50)
      .set('fromDate', startOfColombiaDay(from))
      .set('toDate', endOfColombiaDay(to));

    if (accountId !== null) {
      params = params.set('accountId', accountId);
    }

    return this.http.get<ApiResponse<LinkCandidatePageDto>>(this.url, { params }).pipe(
      unwrap(),
      map((page) =>
        page.items.map((dto) => ({
          id: dto.id,
          type: isRecurrenceType(dto.type) ? dto.type : null,
          amount: dto.amount,
          date: colombiaDay(dto.date),
          description: dto.description ?? null,
        })),
      ),
      toErrors(this.transloco),
    );
  }
}

/** Las categorías del usuario, del mismo backend que `categories`. */
@Injectable()
export class RecurrenceCategoryOptionsHttpRepository extends RecurrenceCategoryOptionsRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/categories`;

  list(type?: RecurrenceType): Observable<RecurrenceCategoryOption[]> {
    const params = type
      ? new HttpParams().set('transactionTypeId', CATEGORY_TYPE_IDS[type])
      : new HttpParams();

    return this.http.get<ApiResponse<RecurrenceCategoryOptionDto[]>>(this.url, { params }).pipe(
      unwrap(),
      map((dtos) =>
        dtos.map((dto) => ({
          id: dto.id,
          name: dto.name,
          type: CATEGORY_TYPES_BY_ID.get(dto.transactionTypeId) ?? null,
          isActive: dto.isActive !== false,
        })),
      ),
      toErrors(this.transloco),
    );
  }
}
