import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import {
  LOW_AMOUNT_IMPACT_LEVELS,
  LowAmountImpactItem,
  LowAmountImpactRequest,
  LowAmountImpactUsage,
} from '../domain/low-amount-impact';
import { TransactionLowAmountImpactRepository } from '../domain/transaction.repository';
import { LowAmountImpactDto, LowAmountImpactRequestDto, LowAmountImpactUsageDto } from './transaction.dto';

/** Lo opcional que viene en null no se envía: sin fecha el backend usa ahora. */
export function toLowAmountImpactRequest(request: LowAmountImpactRequest): LowAmountImpactRequestDto {
  const body: LowAmountImpactRequestDto = {
    type: request.type,
    fromAccountId: request.fromAccountId,
    toAccountId: request.toAccountId,
    amount: request.amount,
  };

  if (request.date) {
    body.date = request.date;
  }
  if (request.excludeTransactionId !== null) {
    body.excludeTransactionId = request.excludeTransactionId;
  }

  return body;
}

/** Un uso con un nivel desconocido se descarta: no se inventa el nivel. */
function toUsage(dto: LowAmountImpactUsageDto | null | undefined): LowAmountImpactUsage | null {
  const level = LOW_AMOUNT_IMPACT_LEVELS.find((value) => value === dto?.level);

  return dto && level
    ? { limit: dto.limit, used: dto.used, remaining: dto.remaining, excess: dto.excess, usedPercent: dto.usedPercent, level }
    : null;
}

/** Un elemento con un efecto que la app no conoce se descarta: el aviso es solo informativo. */
export function toLowAmountImpactItems(dto: LowAmountImpactDto): LowAmountImpactItem[] {
  return (dto.items ?? []).flatMap((item): LowAmountImpactItem[] => {
    if (item.effect !== 'debit' && item.effect !== 'credit') {
      return [];
    }

    return [
      {
        accountId: item.accountId,
        accountName: item.accountName,
        effect: item.effect,
        year: item.year,
        month: item.month,
        parametersAvailable: item.parametersAvailable,
        debitsBefore: item.debitsBefore,
        debitsAdded: item.debitsAdded,
        debitsAfter: item.debitsAfter,
        debitsUsage: toUsage(item.debitsUsage),
        balanceBefore: item.balanceBefore,
        balanceChange: item.balanceChange,
        balanceAfter: item.balanceAfter,
        balanceUsage: toUsage(item.balanceUsage),
        isEstimated: item.isEstimated,
        warnings: (item.warnings ?? []).map((warning) => ({
          code: warning.code,
          level: warning.level ?? 'info',
          message: warning.message ?? '',
        })),
      },
    ];
  });
}

/**
 * Consulta el impacto de un movimiento en los depósitos de bajo monto. Los fallos no se traducen: quien lo usa los
 * ignora (el aviso desaparece) porque nunca debe impedir guardar.
 */
@Injectable()
export class TransactionLowAmountImpactHttpRepository extends TransactionLowAmountImpactRepository {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/api/v1/transactions/low-amount-impact`;

  impact(request: LowAmountImpactRequest): Observable<LowAmountImpactItem[]> {
    return this.http.post<ApiResponse<LowAmountImpactDto>>(this.url, toLowAmountImpactRequest(request)).pipe(
      map((response) => {
        if (!response?.isSuccess || !response.data) {
          throw response;
        }

        return toLowAmountImpactItems(response.data);
      }),
    );
  }
}
