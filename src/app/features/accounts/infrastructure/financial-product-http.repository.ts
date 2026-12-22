import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, OperatorFunction, catchError, map, pipe, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import {
  AccountProducts,
  CalendarMonth,
  DebitBaselineDraft,
  ExemptionKind,
  FinancialInstitution,
  FinancialInstitutionDraft,
  FinancialParameter,
  FinancialProductOption,
  LowAmountStatus,
  ProductChangeDraft,
} from '../domain/financial-product';
import { FinancialProductRepository } from '../domain/financial-product.repository';
import { toAccountError, unwrap } from './account-http.repository';
import {
  AccountProductsDto,
  DebitBaselineRequestDto,
  FinancialInstitutionDto,
  FinancialInstitutionRequestDto,
  FinancialParameterDto,
  FinancialProductDto,
  LowAmountStatusDto,
  MovementExemptionRequestDto,
  ProductChangeRequestDto,
} from './financial-product.dto';
import {
  toAccountProducts,
  toInstitution,
  toLowAmountStatus,
  toParameter,
  toProductOptions,
} from './financial-product.mapper';

/** Adaptador HTTP de los productos financieros y los depósitos de bajo monto (fase 08). */
@Injectable()
export class FinancialProductHttpRepository extends FinancialProductRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly apiUrl = `${environment.apiUrl}/api/v1`;

  institutions(): Observable<FinancialInstitution[]> {
    return this.http
      .get<ApiResponse<FinancialInstitutionDto[]>>(`${this.apiUrl}/financial-institutions`)
      .pipe(unwrap(), map((dtos) => dtos.map(toInstitution)), this.toErrors());
  }

  createInstitution(draft: FinancialInstitutionDraft): Observable<FinancialInstitution> {
    const body: FinancialInstitutionRequestDto = { name: draft.name, kind: draft.kind };

    return this.http
      .post<ApiResponse<FinancialInstitutionDto>>(`${this.apiUrl}/financial-institutions`, body)
      .pipe(unwrap(), map(toInstitution), this.toErrors());
  }

  products(): Observable<FinancialProductOption[]> {
    return this.http
      .get<ApiResponse<FinancialProductDto[]>>(`${this.apiUrl}/financial-products`)
      .pipe(unwrap(), map(toProductOptions), this.toErrors());
  }

  parameters(day: string): Observable<FinancialParameter[]> {
    const params = new HttpParams().set('date', day);

    return this.http
      .get<ApiResponse<FinancialParameterDto[]>>(`${this.apiUrl}/financial-parameters`, { params })
      .pipe(unwrap(), map((dtos) => dtos.map(toParameter)), this.toErrors());
  }

  accountProducts(accountId: number): Observable<AccountProducts> {
    return this.http
      .get<ApiResponse<AccountProductsDto>>(`${this.accountUrl(accountId)}/products`)
      .pipe(unwrap(), map(toAccountProducts), this.toErrors());
  }

  changeProduct(accountId: number, draft: ProductChangeDraft): Observable<AccountProducts> {
    const body: ProductChangeRequestDto = { product: draft.product, effectiveFrom: draft.effectiveFrom };

    return this.http
      .post<ApiResponse<AccountProductsDto>>(`${this.accountUrl(accountId)}/product-changes`, body)
      .pipe(unwrap(), map(toAccountProducts), this.toErrors());
  }

  lowAmount(accountId: number, month?: CalendarMonth): Observable<LowAmountStatus> {
    const params = month ? new HttpParams().set('year', month.year).set('month', month.month) : undefined;

    return this.http
      .get<ApiResponse<LowAmountStatusDto>>(`${this.accountUrl(accountId)}/low-amount`, { params })
      .pipe(unwrap(), map(toLowAmountStatus), this.toErrors());
  }

  setBaseline(accountId: number, draft: DebitBaselineDraft): Observable<LowAmountStatus> {
    const body: DebitBaselineRequestDto = { amount: draft.amount, referenceDate: draft.referenceDate };

    if (draft.note) {
      body.note = draft.note;
    }

    return this.http
      .put<ApiResponse<LowAmountStatusDto>>(`${this.accountUrl(accountId)}/low-amount/baseline`, body)
      .pipe(unwrap(), map(toLowAmountStatus), this.toErrors());
  }

  deleteBaseline(accountId: number, month: CalendarMonth): Observable<LowAmountStatus> {
    const params = new HttpParams().set('year', month.year).set('month', month.month);

    return this.http
      .delete<ApiResponse<LowAmountStatusDto>>(`${this.accountUrl(accountId)}/low-amount/baseline`, { params })
      .pipe(unwrap(), map(toLowAmountStatus), this.toErrors());
  }

  setExemption(accountId: number, transactionId: number, kind: ExemptionKind | null): Observable<LowAmountStatus> {
    const body: MovementExemptionRequestDto = { kind };

    return this.http
      .put<ApiResponse<LowAmountStatusDto>>(
        `${this.accountUrl(accountId)}/low-amount/movements/${transactionId}/exemption`,
        body,
      )
      .pipe(unwrap(), map(toLowAmountStatus), this.toErrors());
  }

  private accountUrl(accountId: number): string {
    return `${this.apiUrl}/accounts/${accountId}`;
  }

  private toErrors<T>(): OperatorFunction<T, T> {
    return pipe(catchError((error: unknown) => throwError(() => toAccountError(error, this.transloco))));
  }
}
