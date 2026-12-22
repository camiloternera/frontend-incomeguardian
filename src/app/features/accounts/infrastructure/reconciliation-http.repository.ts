import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, OperatorFunction, catchError, map, pipe, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import {
  RECONCILIATION_STATUSES,
  Reconciliation,
  ReconciliationDraft,
  ReconciliationStatus,
} from '../domain/reconciliation';
import { ReconciliationRepository } from '../domain/reconciliation.repository';
import { toAccountError, unwrap } from './account-http.repository';
import { ReconciliationDto } from './reconciliation.dto';

/** Un estado desconocido se trata como abierta: es lo único que la app no da por resuelto. */
export function toReconciliation(dto: ReconciliationDto): Reconciliation {
  return {
    id: dto.id,
    accountId: dto.accountId,
    accountName: dto.accountName,
    currency: dto.currency,
    referenceDate: dto.referenceDate.slice(0, 10),
    isHistorical: dto.isHistorical,
    observedBalance: dto.observedBalance,
    calculatedBalance: dto.calculatedBalance,
    difference: dto.difference,
    hasDifference: dto.hasDifference,
    currentCalculatedBalance: dto.currentCalculatedBalance,
    currentDifference: dto.currentDifference,
    status: (RECONCILIATION_STATUSES.find((status) => status === dto.status) ??
      'open') as ReconciliationStatus,
    note: dto.note ?? null,
    resolvedCalculatedBalance: dto.resolvedCalculatedBalance ?? null,
    resolutionNote: dto.resolutionNote ?? null,
    createdAt: dto.createdAt,
    resolvedAt: dto.resolvedAt ?? null,
    intervalStart: dto.intervalStart.slice(0, 10),
    intervalEnd: dto.intervalEnd.slice(0, 10),
    accountBalance: dto.accountBalance,
    canComplete: dto.canComplete,
    noLongerMatches: dto.noLongerMatches ?? false,
  };
}

/** Adaptador HTTP de la conciliación manual (fase 10). */
@Injectable()
export class ReconciliationHttpRepository extends ReconciliationRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/reconciliations`;

  list(accountId: number): Observable<Reconciliation[]> {
    const params = new HttpParams().set('accountId', accountId);

    return this.http.get<ApiResponse<ReconciliationDto[]>>(this.url, { params }).pipe(
      unwrap(),
      map((dtos) => dtos.map(toReconciliation)),
      this.toErrors(),
    );
  }

  get(id: number): Observable<Reconciliation> {
    return this.http
      .get<ApiResponse<ReconciliationDto>>(`${this.url}/${id}`)
      .pipe(unwrap(), map(toReconciliation), this.toErrors());
  }

  create(draft: ReconciliationDraft): Observable<Reconciliation> {
    return this.http
      .post<ApiResponse<ReconciliationDto>>(this.url, {
        accountId: draft.accountId,
        referenceDate: draft.referenceDate,
        observedBalance: draft.observedBalance,
        note: draft.note,
      })
      .pipe(unwrap(), map(toReconciliation), this.toErrors());
  }

  complete(id: number, note: string | null): Observable<Reconciliation> {
    return this.http
      .post<ApiResponse<ReconciliationDto>>(`${this.url}/${id}/complete`, { note })
      .pipe(unwrap(), map(toReconciliation), this.toErrors());
  }

  discard(id: number, note: string | null): Observable<Reconciliation> {
    return this.http
      .post<ApiResponse<ReconciliationDto>>(`${this.url}/${id}/discard`, { note })
      .pipe(unwrap(), map(toReconciliation), this.toErrors());
  }

  private toErrors<T>(): OperatorFunction<T, T> {
    return pipe(
      catchError((error: unknown) => throwError(() => toAccountError(error, this.transloco))),
    );
  }
}
