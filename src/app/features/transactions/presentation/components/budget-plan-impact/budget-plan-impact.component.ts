import { formatDate, formatNumber } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { LucideTriangleAlert } from '@lucide/angular';
import { catchError, debounceTime, distinctUntilChanged, of, switchMap } from 'rxjs';
import { LanguageService } from '@core/i18n/language.service';
import { GetBudgetPlanImpactUseCase } from '../../../application/transaction-use-cases';
import { BudgetPlanImpactItem, BudgetPlanImpactMetric, BudgetPlanImpactRequest } from '../../../domain/budget-plan-impact';
import { formatMoney } from '../../money-format';

/** Espera tras el último cambio del formulario antes de consultar el impacto. */
export const BUDGET_IMPACT_DEBOUNCE_MS = 400;

/** Texto traducible: clave y parámetros. */
interface Copy {
  key: string;
  params?: Record<string, unknown>;
}

/** Un mes de un presupuesto afectado. */
interface ImpactRowView {
  key: string;
  copy: Copy;
  exceeds: boolean;
  estimated: boolean;
  /** Desglose de lo sumado cuando incluye interés estimado; null si todo es reconocido. */
  split: Copy | null;
}

/** Un presupuesto afectado con su resumen y sus meses. */
interface ImpactPlanView {
  key: string;
  name: string;
  metric: BudgetPlanImpactMetric;
  /** Tono: excede (crítico), se acerca (advertencia) o cabe. */
  tone: 'danger' | 'warning' | 'neutral';
  summary: Copy;
  rows: ImpactRowView[];
}

/**
 * Aviso informativo del formulario de movimientos: cómo afectaría el gasto, la compra o el avance que se está
 * escribiendo a los presupuestos del usuario. Consulta con espera tras el último cambio; nunca bloquea el
 * guardado y, si la consulta falla, no muestra nada.
 */
@Component({
  selector: 'app-budget-plan-impact',
  imports: [TranslocoDirective, LucideTriangleAlert],
  templateUrl: './budget-plan-impact.component.html',
  host: { class: 'block empty:hidden' },
})
export class BudgetPlanImpactComponent {
  private readonly getImpact = inject(GetBudgetPlanImpactUseCase);
  private readonly locale = inject(LanguageService).language;

  /** Movimiento a evaluar; null si aún falta un dato o el tipo no afecta presupuestos. */
  readonly request = input<BudgetPlanImpactRequest | null>(null);

  protected readonly items = signal<BudgetPlanImpactItem[]>([]);

  protected readonly plans = computed<ImpactPlanView[]>(() => {
    const locale = this.locale();
    const byPlan = new Map<number, BudgetPlanImpactItem[]>();

    for (const item of this.items()) {
      byPlan.set(item.planId, [...(byPlan.get(item.planId) ?? []), item]);
    }

    return [...byPlan.entries()].map(([planId, items]) => {
      const first = items[0];
      const money = (amount: number) => formatMoney(amount, first.currency, locale);
      const exceeding = items.filter((item) => item.exceedsBy > 0);
      const approaching = items.some(
        (item) => item.alertLevelAfter !== 'none' && item.alertLevelAfter !== item.alertLevelBefore,
      );
      const month = (item: BudgetPlanImpactItem) =>
        formatDate(`${item.year}-${String(item.month).padStart(2, '0')}-15T12:00:00Z`, 'LLLL y', locale, 'UTC');

      let summary: Copy;

      if (exceeding.length === 1) {
        summary = {
          key: 'transactions.budgetImpact.exceeds',
          params: { name: first.name, amount: money(exceeding[0].exceedsBy), month: month(exceeding[0]) },
        };
      } else if (exceeding.length > 1) {
        summary = {
          key: 'transactions.budgetImpact.exceedsMonths',
          params: { name: first.name, count: exceeding.length, amount: money(exceeding.reduce((sum, item) => sum + item.exceedsBy, 0)) },
        };
      } else if (items.some((item) => item.overrun > 0)) {
        summary = { key: 'transactions.budgetImpact.alreadyExceeded', params: { name: first.name } };
      } else {
        summary = { key: 'transactions.budgetImpact.fits', params: { name: first.name } };
      }

      return {
        key: String(planId),
        name: first.name,
        metric: first.metric,
        tone: exceeding.length || items.some((item) => item.overrun > 0) ? 'danger' : approaching ? 'warning' : 'neutral',
        summary,
        rows: items.map((item) => ({
          key: `${item.year}-${item.month}`,
          exceeds: item.exceedsBy > 0,
          estimated: item.isEstimated,
          split:
            item.addedEstimated > 0
              ? {
                  key: 'transactions.budgetImpact.split',
                  params: { recognized: money(item.addedRecognized), estimated: money(item.addedEstimated) },
                }
              : null,
          copy: {
            key: item.remaining < 0 ? 'transactions.budgetImpact.rowOver' : 'transactions.budgetImpact.row',
            params: {
              month: month(item),
              added: money(item.added),
              projected: money(item.projectedConsumption),
              limit: money(item.limit),
              remaining: money(Math.abs(item.remaining)),
              percent: item.usagePercentage === null ? '—' : `${formatNumber(item.usagePercentage, locale, '1.0-1')} %`,
            },
          },
        })),
      };
    });
  });

  constructor() {
    toObservable(this.request)
      .pipe(
        debounceTime(BUDGET_IMPACT_DEBOUNCE_MS),
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        switchMap((request) =>
          request === null
            ? of<BudgetPlanImpactItem[]>([])
            : // Degradación silenciosa: si la consulta falla, el aviso no aparece.
              this.getImpact.execute(request).pipe(catchError(() => of<BudgetPlanImpactItem[]>([]))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((items) => this.items.set(items));
  }
}
