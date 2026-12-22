import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, OperatorFunction, catchError, map, pipe, throwError } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import { apiErrorCode, resolveApiError } from '@core/http/api-error';
import {
  PENDING_PRIORITIES,
  PENDING_TARGET_TYPES,
  PendingAccountOption,
  PendingCount,
  PendingInbox,
  PendingItem,
  PendingPriority,
  PendingQuery,
  PendingTargetType,
  isPendingKind,
} from '../domain/pending-item';
import { PendingError, PendingErrorCode, isPendingErrorCode } from '../domain/pending-error';
import { PendingAccountOptionsRepository, PendingRepository } from '../domain/pending.repository';
import { PendingAccountOptionDto, PendingItemDto, PendingItemsDto } from './pending.dto';

/** Cada código conocido del backend para la bandeja, asociado a su clave de traducción. */
const PENDING_ERROR_KEYS: Record<string, string> = Object.fromEntries(
  Object.values(PendingErrorCode).map((code) => [code, `pending.errors.${code}`]),
);

/** Un pendiente de un tipo o destino que la app no conoce se descarta: no habría a dónde llevarlo. */
export function toPendingItem(dto: PendingItemDto): PendingItem | null {
  const priority = PENDING_PRIORITIES.find((value) => value === dto.priority) ?? 'medium';
  const targetType = PENDING_TARGET_TYPES.find((value) => value === dto.targetType);

  if (!isPendingKind(dto.kind) || !targetType) {
    return null;
  }

  return {
    kind: dto.kind,
    key: dto.key,
    priority: priority as PendingPriority,
    date: dto.date ? dto.date.slice(0, 10) : null,
    title: dto.title,
    amount: dto.amount ?? null,
    currency: dto.currency ?? null,
    accountId: dto.accountId ?? null,
    accountName: dto.accountName ?? null,
    secondaryAccountName: dto.secondaryAccountName ?? null,
    targetType: targetType as PendingTargetType,
    targetId: dto.targetId,
    daysUntil: dto.daysUntil ?? null,
    optional: dto.optional,
  };
}

export function toPendingCounts(
  dtos: readonly { kind: string; count: number }[] | null | undefined,
): PendingCount[] {
  return (dtos ?? []).flatMap((dto) =>
    isPendingKind(dto.kind) ? [{ kind: dto.kind, count: dto.count }] : [],
  );
}

function toInbox(dto: PendingItemsDto): PendingInbox {
  return {
    items: (dto.items ?? [])
      .map(toPendingItem)
      .filter((item): item is PendingItem => item !== null),
    counts: toPendingCounts(dto.counts),
    uncategorizedTotal: dto.uncategorizedTotal ?? 0,
  };
}

function unwrap<T>(): OperatorFunction<ApiResponse<T>, T> {
  return map((response) => {
    if (!response?.isSuccess || response.data === null || response.data === undefined) {
      throw response;
    }

    return response.data;
  });
}

function toErrors<T>(transloco: TranslocoService): OperatorFunction<T, T> {
  return pipe(
    catchError((error: unknown) => {
      const code = apiErrorCode(error);
      const message = resolveApiError(error, PENDING_ERROR_KEYS, (key) => transloco.translate(key));

      return throwError(() => new PendingError(message, isPendingErrorCode(code) ? code : null));
    }),
  );
}

/** Adaptador HTTP de la bandeja de pendientes (fase 10). */
@Injectable()
export class PendingHttpRepository extends PendingRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/pending-items`;

  inbox(query: PendingQuery): Observable<PendingInbox> {
    let params = new HttpParams().set('sort', query.sort);

    if (query.types.length) {
      params = params.set('types', query.types.join(','));
    }
    if (query.accountId !== null) {
      params = params.set('accountId', query.accountId);
    }

    return this.http
      .get<ApiResponse<PendingItemsDto>>(this.url, { params })
      .pipe(unwrap(), map(toInbox), toErrors(this.transloco));
  }
}

/** Las cuentas del usuario, del mismo backend que `accounts`. */
@Injectable()
export class PendingAccountOptionsHttpRepository extends PendingAccountOptionsRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/accounts`;

  list(): Observable<PendingAccountOption[]> {
    return this.http.get<ApiResponse<PendingAccountOptionDto[]>>(this.url).pipe(
      unwrap(),
      map((dtos) => dtos.map((dto) => ({ id: dto.id, name: dto.name, isActive: dto.isActive }))),
      toErrors(this.transloco),
    );
  }
}
