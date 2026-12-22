import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, OperatorFunction, catchError, map, pipe, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import { CalendarMonth } from '../domain/financial-product';
import {
  AccountTaxTreatments,
  GmfBaselineDraft,
  GmfBaselineKey,
  GmfCharge,
  GmfConfirmation,
  GmfConfirmationDraft,
  GmfMonth,
  GmfOperationExemptionDraft,
  GmfPending,
  GmfRefund,
  GmfRefundDraft,
  GmfStandaloneChargeDraft,
  TaxHolder,
  TaxHolderDraft,
  TaxTreatmentDraft,
} from '../domain/gmf';
import { GmfRepository } from '../domain/gmf.repository';
import { toAccountError, unwrap } from './account-http.repository';
import {
  AccountTaxTreatmentsDto,
  GmfChargeDto,
  GmfConfirmationDto,
  GmfMonthDto,
  GmfPendingDto,
  GmfRefundDto,
  TaxHolderDto,
} from './gmf.dto';
import {
  toAccountTaxTreatments,
  toBaselineRequest,
  toCharge,
  toConfirmation,
  toConfirmationRequest,
  toGmfMonth,
  toGmfPending,
  toOperationExemptionRequest,
  toRefund,
  toRefundRequest,
  toStandaloneChargeRequest,
  toTaxHolder,
  toTaxHolderRequest,
  toTaxTreatmentRequest,
} from './gmf.mapper';

/** Cabecera con la que el backend reconoce el reintento de un cobro independiente. */
export const GMF_IDEMPOTENCY_HEADER = 'Idempotency-Key';

/** Adaptador HTTP del GMF, sus exenciones y su conciliación (fase 09). */
@Injectable()
export class GmfHttpRepository extends GmfRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly apiUrl = `${environment.apiUrl}/api/v1`;

  holders(): Observable<TaxHolder[]> {
    return this.http
      .get<ApiResponse<TaxHolderDto[]>>(`${this.apiUrl}/tax-holders`)
      .pipe(unwrap(), map((dtos) => dtos.map(toTaxHolder)), this.toErrors());
  }

  createHolder(draft: TaxHolderDraft): Observable<TaxHolder> {
    return this.http
      .post<ApiResponse<TaxHolderDto>>(`${this.apiUrl}/tax-holders`, toTaxHolderRequest(draft))
      .pipe(unwrap(), map(toTaxHolder), this.toErrors());
  }

  updateHolder(id: number, draft: TaxHolderDraft): Observable<TaxHolder> {
    return this.http
      .put<ApiResponse<TaxHolderDto>>(`${this.apiUrl}/tax-holders/${id}`, toTaxHolderRequest(draft))
      .pipe(unwrap(), map(toTaxHolder), this.toErrors());
  }

  deleteHolder(id: number): Observable<void> {
    return this.http.delete<ApiResponse<boolean>>(`${this.apiUrl}/tax-holders/${id}`).pipe(unwrap(), this.toVoid());
  }

  treatments(accountId: number): Observable<AccountTaxTreatments> {
    return this.http
      .get<ApiResponse<AccountTaxTreatmentsDto>>(`${this.apiUrl}/accounts/${accountId}/tax-treatments`)
      .pipe(unwrap(), map(toAccountTaxTreatments), this.toErrors());
  }

  setTreatment(accountId: number, draft: TaxTreatmentDraft): Observable<AccountTaxTreatments> {
    return this.http
      .post<ApiResponse<AccountTaxTreatmentsDto>>(
        `${this.apiUrl}/accounts/${accountId}/tax-treatments`,
        toTaxTreatmentRequest(draft),
      )
      .pipe(unwrap(), map(toAccountTaxTreatments), this.toErrors());
  }

  month(month: CalendarMonth, accountId?: number): Observable<GmfMonth> {
    const params = new HttpParams().set('year', month.year).set('month', month.month);
    const url = accountId === undefined ? `${this.apiUrl}/gmf/status` : `${this.apiUrl}/accounts/${accountId}/gmf`;

    return this.http.get<ApiResponse<GmfMonthDto>>(url, { params }).pipe(unwrap(), map(toGmfMonth), this.toErrors());
  }

  pending(): Observable<GmfPending> {
    return this.http
      .get<ApiResponse<GmfPendingDto>>(`${this.apiUrl}/gmf/pending`)
      .pipe(unwrap(), map(toGmfPending), this.toErrors());
  }

  setBaseline(draft: GmfBaselineDraft): Observable<GmfMonth> {
    return this.http
      .put<ApiResponse<GmfMonthDto>>(`${this.apiUrl}/gmf/baselines`, toBaselineRequest(draft))
      .pipe(unwrap(), map(toGmfMonth), this.toErrors());
  }

  deleteBaseline(key: GmfBaselineKey): Observable<void> {
    let params = new HttpParams()
      .set('holderId', key.holderId)
      .set('kind', key.kind)
      .set('year', key.year)
      .set('month', key.month);

    if (key.institutionId !== null) {
      params = params.set('institutionId', key.institutionId);
    }

    return this.http.delete<ApiResponse<boolean>>(`${this.apiUrl}/gmf/baselines`, { params }).pipe(unwrap(), this.toVoid());
  }

  confirm(transactionId: number, draft: GmfConfirmationDraft): Observable<GmfConfirmation> {
    return this.http
      .put<ApiResponse<GmfConfirmationDto>>(`${this.apiUrl}/transactions/${transactionId}/gmf`, toConfirmationRequest(draft))
      .pipe(unwrap(), map(toConfirmation), this.toErrors());
  }

  setOperationExemption(transactionId: number, draft: GmfOperationExemptionDraft): Observable<void> {
    return this.http
      .put<ApiResponse<boolean>>(`${this.apiUrl}/transactions/${transactionId}/gmf/exemption`, toOperationExemptionRequest(draft))
      .pipe(unwrap(), this.toVoid());
  }

  createStandaloneCharge(draft: GmfStandaloneChargeDraft, idempotencyKey: string): Observable<GmfCharge> {
    const headers = new HttpHeaders({ [GMF_IDEMPOTENCY_HEADER]: idempotencyKey });

    return this.http
      .post<ApiResponse<GmfChargeDto>>(`${this.apiUrl}/gmf/charges`, toStandaloneChargeRequest(draft), { headers })
      .pipe(unwrap(), map(toCharge), this.toErrors());
  }

  deleteStandaloneCharge(id: number): Observable<void> {
    return this.http.delete<ApiResponse<boolean>>(`${this.apiUrl}/gmf/charges/${id}`).pipe(unwrap(), this.toVoid());
  }

  saveRefund(id: number | null, draft: GmfRefundDraft): Observable<GmfRefund> {
    const body = toRefundRequest(draft);
    const request =
      id === null
        ? this.http.post<ApiResponse<GmfRefundDto>>(`${this.apiUrl}/gmf/refunds`, body)
        : this.http.put<ApiResponse<GmfRefundDto>>(`${this.apiUrl}/gmf/refunds/${id}`, body);

    return request.pipe(unwrap(), map(toRefund), this.toErrors());
  }

  deleteRefund(id: number): Observable<void> {
    return this.http.delete<ApiResponse<boolean>>(`${this.apiUrl}/gmf/refunds/${id}`).pipe(unwrap(), this.toVoid());
  }

  private toVoid(): OperatorFunction<boolean, void> {
    return pipe(
      map(() => undefined),
      catchError((error: unknown) => throwError(() => toAccountError(error, this.transloco))),
    );
  }

  private toErrors<T>(): OperatorFunction<T, T> {
    return pipe(catchError((error: unknown) => throwError(() => toAccountError(error, this.transloco))));
  }
}
