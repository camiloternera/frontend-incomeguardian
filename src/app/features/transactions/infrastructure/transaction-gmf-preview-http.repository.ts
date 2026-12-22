import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import { GMF_PREVIEW_STATUSES, GmfPreview, GmfPreviewRequest } from '../domain/gmf-preview';
import { TransactionGmfPreviewRepository } from '../domain/transaction.repository';
import { GmfPreviewDto, GmfPreviewRequestDto } from './transaction.dto';

/** El backend exige la fecha: sin fecha se usa ahora. Al editar se excluye el original. */
export function toGmfPreviewRequest(request: GmfPreviewRequest, now: () => Date = () => new Date()): GmfPreviewRequestDto {
  const body: GmfPreviewRequestDto = {
    type: request.type,
    amount: request.amount,
    date: request.date ?? now().toISOString(),
    fromAccountId: request.fromAccountId,
    toAccountId: request.toAccountId,
  };

  if (request.excludeTransactionId !== null) {
    body.excludeTransactionId = request.excludeTransactionId;
  }

  return body;
}

/** Un estado que la app no conoce se lee como desconocido: nunca se inventa un cero. */
export function toGmfPreview(dto: GmfPreviewDto): GmfPreview {
  const status = GMF_PREVIEW_STATUSES.find((value) => value === dto.status) ?? 'unknown';
  const known = status !== 'unknown';

  return {
    applies: dto.applies,
    status,
    operation: dto.operation,
    exemption: dto.exemption ?? null,
    operationAmount: dto.operationAmount,
    remainingBefore: dto.remainingBefore ?? null,
    coveredByExemption: dto.coveredByExemption ?? 0,
    taxableAmount: known ? (dto.taxableAmount ?? null) : null,
    rate: dto.rate ?? null,
    estimatedGmf: known ? (dto.estimatedGmf ?? null) : null,
    upperBound: dto.upperBound ?? null,
    remainingAfter: dto.remainingAfter ?? null,
    totalDebit: known ? (dto.totalDebit ?? null) : null,
    balanceBefore: dto.balanceBefore ?? null,
    balanceAfter: known ? (dto.balanceAfter ?? null) : null,
    thresholdMode: dto.thresholdMode ?? null,
    reasons: dto.reasons ?? [],
    parametersAvailable: dto.parameters?.available ?? false,
  };
}

/**
 * Consulta el GMF estimado de un movimiento. Los fallos no se traducen: quien lo usa los ignora (el aviso desaparece)
 * porque nunca debe impedir guardar.
 */
@Injectable()
export class TransactionGmfPreviewHttpRepository extends TransactionGmfPreviewRepository {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/api/v1/transactions/gmf-preview`;

  preview(request: GmfPreviewRequest): Observable<GmfPreview> {
    return this.http.post<ApiResponse<GmfPreviewDto>>(this.url, toGmfPreviewRequest(request)).pipe(
      map((response) => {
        if (!response?.isSuccess || !response.data) {
          throw response;
        }

        return toGmfPreview(response.data);
      }),
    );
  }
}
