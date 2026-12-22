import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import {
  BUDGET_PLAN_IMPACT_LEVELS,
  BUDGET_PLAN_IMPACT_METRICS,
  BudgetPlanImpactItem,
  BudgetPlanImpactLevel,
  BudgetPlanImpactRequest,
} from '../domain/budget-plan-impact';
import { TransactionBudgetImpactRepository } from '../domain/transaction.repository';
import { BudgetImpactDto, BudgetImpactItemDto, BudgetImpactRequestDto } from './transaction.dto';
import { toFinancingFields } from './financing-terms.mapper';

/** Identificador del tipo de movimiento en el backend. */
const TYPE_IDS = { expense: 2, transfer: 3 } as const;

function levelOf(value: string | null | undefined): BudgetPlanImpactLevel {
  return BUDGET_PLAN_IMPACT_LEVELS.find((item) => item === value) ?? 'none';
}

export function toImpactRequest(request: BudgetPlanImpactRequest): BudgetImpactRequestDto {
  return {
    transactionTypeId: TYPE_IDS[request.type],
    fromAccountId: request.fromAccountId,
    toAccountId: request.toAccountId,
    categoryId: request.categoryId,
    amount: request.amount,
    date: request.date,
    installments: request.installments,
    annualInterestRate: request.annualInterestRate,
    advanceFee: request.advanceFee,
    excludeTransactionId: request.excludeTransactionId,
    // Fase 07: la misma tasa, método y promoción que se registrarían; sin ellas no se envía nada.
    ...toFinancingFields(request.financing),
  };
}

/** Un elemento con una métrica que la app no conoce se descarta: el aviso es solo informativo. */
export function toImpactItems(dto: BudgetImpactDto): BudgetPlanImpactItem[] {
  return (dto.items ?? []).flatMap((item: BudgetImpactItemDto): BudgetPlanImpactItem[] => {
    const metric = BUDGET_PLAN_IMPACT_METRICS.find((value) => value === item.metric);

    if (metric === undefined || item.added <= 0) {
      return [];
    }

    return [
      {
        planId: item.planId,
        name: item.name,
        metric,
        currency: item.currency,
        year: item.year,
        month: item.month,
        dueDate: item.dueDate ?? null,
        limit: item.limit,
        currentConsumption: item.currentConsumption,
        added: item.added,
        addedRecognized: item.addedRecognized ?? item.added,
        addedEstimated: item.addedEstimated ?? 0,
        projectedConsumption: item.projectedConsumption,
        remaining: item.remaining,
        usagePercentage: item.usagePercentage ?? null,
        overrun: item.overrun ?? Math.max(0, item.projectedConsumption - item.limit),
        exceedsBy: item.exceedsBy ?? 0,
        alertLevelBefore: levelOf(item.alertLevelBefore),
        alertLevelAfter: levelOf(item.alertLevelAfter),
        recognizedAlertLevelBefore: levelOf(item.recognizedAlertLevelBefore ?? item.alertLevelBefore),
        recognizedAlertLevelAfter: levelOf(item.recognizedAlertLevelAfter ?? item.alertLevelAfter),
        isEstimated: item.isEstimated === true,
      },
    ];
  });
}

/**
 * Consulta el impacto de un movimiento en los presupuestos. Los fallos no se traducen: quien lo usa los ignora
 * (el aviso desaparece) porque nunca debe impedir guardar.
 */
@Injectable()
export class TransactionBudgetImpactHttpRepository extends TransactionBudgetImpactRepository {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/api/v1/budget-plans/impact`;

  impact(request: BudgetPlanImpactRequest): Observable<BudgetPlanImpactItem[]> {
    return this.http.post<ApiResponse<BudgetImpactDto>>(this.url, toImpactRequest(request)).pipe(
      map((response) => {
        if (!response?.isSuccess || !response.data) {
          throw response;
        }

        return toImpactItems(response.data);
      }),
    );
  }
}
