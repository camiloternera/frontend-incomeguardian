import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, map } from 'rxjs';
import { environment } from '@env/environment';
import { ApiResponse } from '@core/http/api-response';
import { BudgetMonth } from '../domain/budget';
import {
  BUDGET_ALERT_LEVELS,
  BUDGET_BREAKDOWN_COMPONENTS,
  BUDGET_PLAN_DEFAULT_CRITICAL,
  BUDGET_PLAN_DEFAULT_WARNING,
  BUDGET_PLAN_METRICS,
  BUDGET_PLAN_SCOPES,
  BudgetAccountOption,
  BudgetAlertLevel,
  BudgetBreakdownComponent,
  BudgetPlan,
  BudgetPlanAlert,
  BudgetPlanInput,
  BudgetPlanMetric,
  BudgetPlanMonth,
  BudgetPlanProjection,
  BudgetPlanScope,
  BudgetPlanStatus,
} from '../domain/budget-plan';
import { BudgetAccountOptionsRepository, BudgetPlanAlertAck, BudgetPlanRepository } from '../domain/budget-plan.repository';
import { InvalidResponseError, toErrors, unwrap, unwrapVoid } from './budget-http.repository';
import {
  BudgetPlanAccountOptionDto,
  BudgetPlanAckRequestDto,
  BudgetPlanAlertDto,
  BudgetPlanDto,
  BudgetPlanMonthDto,
  BudgetPlanProjectionDto,
  BudgetPlanRequestDto,
  BudgetPlanStatusDto,
} from './budget-plan.dto';

function scopeOf(value: string): BudgetPlanScope {
  const scope = BUDGET_PLAN_SCOPES.find((item) => item === value);

  if (scope === undefined) {
    throw new InvalidResponseError(String(value));
  }

  return scope;
}

function metricOf(value: string): BudgetPlanMetric {
  const metric = BUDGET_PLAN_METRICS.find((item) => item === value);

  if (metric === undefined) {
    throw new InvalidResponseError(String(value));
  }

  return metric;
}

/** Un nivel desconocido no se inventa como alerta: se trata como «sin alerta». */
function levelOf(value: string | null | undefined): BudgetAlertLevel {
  return BUDGET_ALERT_LEVELS.find((item) => item === value) ?? 'none';
}

function componentOf(value: string): BudgetBreakdownComponent {
  return BUDGET_BREAKDOWN_COMPONENTS.find((item) => item === value) ?? 'other';
}

export function toBudgetPlan(dto: BudgetPlanDto): BudgetPlan {
  const end = dto.endYear && dto.endMonth ? { year: dto.endYear, month: dto.endMonth } : null;

  return {
    id: dto.id,
    name: dto.name,
    scope: scopeOf(dto.scope),
    metric: metricOf(dto.metric),
    currencyId: dto.currencyId,
    currency: dto.currency,
    amount: dto.amount,
    isRecurring: dto.isRecurring,
    start: { year: dto.startYear, month: dto.startMonth },
    end,
    categories: (dto.categories ?? []).map((item) => ({ id: item.id, name: item.name })),
    accounts: (dto.accounts ?? []).map((item) => ({ id: item.id, name: item.name, isCreditCard: item.isCreditCard === true })),
    alertsEnabled: dto.alertsEnabled ?? true,
    warningPercent: dto.warningPercent ?? BUDGET_PLAN_DEFAULT_WARNING,
    criticalPercent: dto.criticalPercent ?? BUDGET_PLAN_DEFAULT_CRITICAL,
    isLocked: dto.isLocked === true,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt ?? null,
  };
}

function toStatus(dto: BudgetPlanStatusDto): BudgetPlanStatus {
  const estimatedAmount = dto.estimatedAmount ?? 0;
  const scheduledAmount = dto.scheduledAmount ?? 0;
  const projectedConsumption = dto.projectedConsumption ?? dto.consumption + estimatedAmount;

  return {
    plan: toBudgetPlan(dto.plan),
    year: dto.year,
    month: dto.month,
    limit: dto.limit,
    consumption: dto.consumption,
    remaining: dto.remaining,
    overrun: dto.overrun ?? Math.max(0, dto.consumption - dto.limit),
    usagePercentage: dto.usagePercentage ?? null,
    projectedConsumption,
    projectedRemaining: dto.projectedRemaining ?? dto.limit - projectedConsumption,
    projectedUsagePercentage: dto.projectedUsagePercentage ?? null,
    confirmedAmount: dto.confirmedAmount ?? dto.consumption - scheduledAmount,
    scheduledAmount,
    estimatedAmount,
    hasEstimates: dto.hasEstimates ?? estimatedAmount > 0,
    alertLevel: levelOf(dto.alertLevel),
    // Sin el campo (backend anterior a la fase 06), el nivel proyectado es el reconocido: no se inventa una advertencia.
    projectedAlertLevel: levelOf(dto.projectedAlertLevel ?? dto.alertLevel),
    projectedOverrun: dto.projectedOverrun ?? 0,
    // Sin el campo (backend anterior a la fase 07) no se avisa de una proyección incompleta que no se conoce.
    projectionIncomplete: dto.projectionIncomplete === true,
    pendingPayment: dto.pendingPayment ?? null,
    breakdown: (dto.breakdown ?? []).map((item) => ({
      component: componentOf(item.component),
      amount: item.amount,
      isEstimated: item.isEstimated === true,
    })),
  };
}

function toMonth(dto: BudgetPlanMonthDto): BudgetPlanMonth {
  return {
    year: dto.year,
    month: dto.month,
    isClosed: dto.isClosed === true,
    isFuture: dto.isFuture === true,
    plans: (dto.plans ?? []).map(toStatus),
  };
}

function toAlert(dto: BudgetPlanAlertDto): BudgetPlanAlert {
  return {
    planId: dto.planId,
    name: dto.name,
    metric: metricOf(dto.metric),
    currency: dto.currency,
    year: dto.year,
    month: dto.month,
    threshold: dto.threshold,
    level: levelOf(dto.level),
    usagePercentage: dto.usagePercentage ?? null,
    consumption: dto.consumption,
    limit: dto.limit,
    overrun: dto.overrun ?? Math.max(0, dto.consumption - dto.limit),
  };
}

export function toPlanRequest(input: BudgetPlanInput): BudgetPlanRequestDto {
  return {
    name: input.name.trim(),
    scope: input.scope,
    metric: input.metric,
    currencyId: input.currencyId,
    amount: input.amount,
    isRecurring: input.isRecurring,
    startYear: input.start.year,
    startMonth: input.start.month,
    // El mes final solo aplica a un presupuesto recurrente.
    endYear: input.isRecurring && input.end ? input.end.year : null,
    endMonth: input.isRecurring && input.end ? input.end.month : null,
    categoryIds: input.scope === 'categories' ? [...input.categoryIds] : [],
    accountIds: input.scope === 'accounts' ? [...input.accountIds] : [],
    alertsEnabled: input.alertsEnabled,
    warningPercent: input.warningPercent,
    criticalPercent: input.criticalPercent,
  };
}

function monthParams({ year, month }: BudgetMonth): HttpParams {
  return new HttpParams().set('year', year).set('month', month);
}

@Injectable()
export class BudgetPlanHttpRepository extends BudgetPlanRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly baseUrl = `${environment.apiUrl}/api/v1/budget-plans`;

  month(month: BudgetMonth): Observable<BudgetPlanMonth> {
    return this.http
      .get<ApiResponse<BudgetPlanMonthDto>>(this.baseUrl, { params: monthParams(month) })
      .pipe(unwrap(), map(toMonth), toErrors(this.transloco));
  }

  definitions(): Observable<BudgetPlan[]> {
    return this.http
      .get<ApiResponse<BudgetPlanDto[]>>(`${this.baseUrl}/definitions`)
      .pipe(
        unwrap(),
        map((dtos) => dtos.map(toBudgetPlan)),
        toErrors(this.transloco),
      );
  }

  get(id: number): Observable<BudgetPlan> {
    return this.http
      .get<ApiResponse<BudgetPlanDto>>(`${this.baseUrl}/${id}`)
      .pipe(unwrap(), map(toBudgetPlan), toErrors(this.transloco));
  }

  create(input: BudgetPlanInput): Observable<BudgetPlan> {
    return this.http
      .post<ApiResponse<BudgetPlanDto>>(this.baseUrl, toPlanRequest(input))
      .pipe(unwrap(), map(toBudgetPlan), toErrors(this.transloco));
  }

  update(id: number, input: BudgetPlanInput): Observable<BudgetPlan> {
    return this.http
      .put<ApiResponse<BudgetPlanDto>>(`${this.baseUrl}/${id}`, toPlanRequest(input))
      .pipe(unwrap(), map(toBudgetPlan), toErrors(this.transloco));
  }

  remove(id: number): Observable<void> {
    return this.http
      .delete<ApiResponse<unknown> | null>(`${this.baseUrl}/${id}`)
      .pipe(unwrapVoid(), toErrors(this.transloco));
  }

  projection(from: BudgetMonth, months: number): Observable<BudgetPlanProjection> {
    const params = monthParams(from).set('months', months);

    return this.http
      .get<ApiResponse<BudgetPlanProjectionDto>>(`${this.baseUrl}/projection`, { params })
      .pipe(
        unwrap(),
        map((dto) => ({ months: (dto.months ?? []).map(toMonth) })),
        toErrors(this.transloco),
      );
  }

  alerts(month: BudgetMonth): Observable<BudgetPlanAlert[]> {
    return this.http
      .get<ApiResponse<BudgetPlanAlertDto[]>>(`${this.baseUrl}/alerts`, { params: monthParams(month) })
      .pipe(
        unwrap(),
        map((dtos) => dtos.map(toAlert)),
        toErrors(this.transloco),
      );
  }

  acknowledge(planId: number, ack: BudgetPlanAlertAck): Observable<void> {
    const body: BudgetPlanAckRequestDto = { year: ack.year, month: ack.month, threshold: ack.threshold };

    return this.http
      .post<ApiResponse<unknown> | null>(`${this.baseUrl}/${planId}/alerts/acknowledge`, body)
      .pipe(unwrapVoid(), toErrors(this.transloco));
  }
}

/** Lee las cuentas del usuario; la moneda y si es tarjeta deciden dónde se ofrecen. */
@Injectable()
export class BudgetAccountOptionsHttpRepository extends BudgetAccountOptionsRepository {
  private readonly http = inject(HttpClient);
  private readonly transloco = inject(TranslocoService);
  private readonly url = `${environment.apiUrl}/api/v1/accounts`;

  list(): Observable<BudgetAccountOption[]> {
    return this.http.get<ApiResponse<BudgetPlanAccountOptionDto[]>>(this.url).pipe(
      unwrap(),
      map((dtos) =>
        dtos.map((dto) => ({
          id: dto.id,
          name: dto.name,
          currency: dto.currency,
          isCreditCard: dto.kind === 'credit_card',
          isActive: dto.isActive !== false,
        })),
      ),
      toErrors(this.transloco),
    );
  }
}
