import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, catchError, map, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import {
  PENDING_SUMMARY_KINDS,
  PENDING_SUMMARY_TARGETS,
  PendingSummary,
  PendingSummaryItem,
  PendingSummaryKind,
  PendingSummaryTarget,
} from '../domain/pending-summary';
import { PendingSummaryRepository } from '../domain/pending-summary.repository';
import { toDashboardError } from './dashboard-api-error';
import { PendingSummaryDto, PendingSummaryItemDto } from './pending-summary.dto';

/** Un pendiente de un tipo o destino desconocido se descarta: no habría a dónde llevarlo. */
function toItem(dto: PendingSummaryItemDto): PendingSummaryItem[] {
  const kind = PENDING_SUMMARY_KINDS.find((value) => value === dto.kind);
  const targetType = PENDING_SUMMARY_TARGETS.find((value) => value === dto.targetType);

  if (!kind || !targetType) {
    return [];
  }

  return [
    {
      kind: kind as PendingSummaryKind,
      key: dto.key,
      priority: dto.priority === 'high' || dto.priority === 'low' ? dto.priority : 'medium',
      date: dto.date ? dto.date.slice(0, 10) : null,
      title: dto.title,
      amount: dto.amount ?? null,
      currency: dto.currency ?? null,
      accountId: dto.accountId ?? null,
      accountName: dto.accountName ?? null,
      targetType: targetType as PendingSummaryTarget,
      targetId: dto.targetId,
      daysUntil: dto.daysUntil ?? null,
      optional: dto.optional,
    },
  ];
}

/** Lee el resumen de pendientes desde el backend. */
@Injectable()
export class PendingSummaryHttpRepository extends PendingSummaryRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/pending-items/summary`;

  summary(): Observable<PendingSummary> {
    return this.http.get<ApiResponse<PendingSummaryDto>>(this.url).pipe(
      map((response) => {
        if (!response?.isSuccess || !response.data) {
          throw response;
        }

        return {
          total: response.data.total,
          high: response.data.high,
          top: (response.data.top ?? []).flatMap(toItem),
        };
      }),
      catchError((error: unknown) =>
        throwError(() => toDashboardError(error, (key) => this.transloco.translate(key))),
      ),
    );
  }
}
