import { formatDate, formatNumber } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { LucideTriangleAlert } from '@lucide/angular';
import { catchError, debounceTime, distinctUntilChanged, of, switchMap } from 'rxjs';
import { LanguageService } from '@core/i18n/language.service';
import { GetLowAmountImpactUseCase } from '../../../application/transaction-use-cases';
import {
  LOW_AMOUNT_IMPACT_CURRENCY,
  LOW_AMOUNT_IMPACT_WARNING_CODES,
  LowAmountImpactItem,
  LowAmountImpactLevel,
  LowAmountImpactRequest,
  LowAmountImpactUsage,
  LowAmountImpactWarning,
} from '../../../domain/low-amount-impact';
import { formatMoney } from '../../money-format';

/** Espera tras el último cambio del formulario antes de consultar el impacto. */
export const LOW_AMOUNT_IMPACT_DEBOUNCE_MS = 400;

/** Texto traducible: clave y parámetros, o un texto ya escrito por el backend. */
interface Copy {
  key: string;
  params?: Record<string, unknown>;
  /** Texto literal del backend para un código que la app no conoce. */
  raw?: string;
}

/** Una cuenta de bajo monto afectada. */
interface ImpactAccountView {
  key: string;
  title: Copy;
  /** Tono según el nivel que calculó el backend: superado/alcanzado, cercano o normal. */
  tone: 'danger' | 'warning' | 'neutral';
  rows: { key: string; copy: Copy; level: LowAmountImpactLevel | null }[];
  warnings: { key: string; copy: Copy }[];
  estimated: boolean;
}

const KNOWN_WARNINGS: readonly string[] = LOW_AMOUNT_IMPACT_WARNING_CODES;

function toneOf(levels: (LowAmountImpactLevel | null)[]): ImpactAccountView['tone'] {
  if (levels.some((level) => level === 'exceeded' || level === 'reached')) {
    return 'danger';
  }

  return levels.some((level) => level === 'near' || level === 'approaching') ? 'warning' : 'neutral';
}

/**
 * Aviso informativo del formulario de movimientos: cómo afectaría el movimiento que se está escribiendo a los límites
 * de las cuentas de bajo monto (débitos del mes y saldo máximo). Consulta con espera tras el último cambio; nunca
 * bloquea el guardado y, si la consulta falla o no hay cuentas de bajo monto, no muestra nada.
 */
@Component({
  selector: 'app-low-amount-impact',
  imports: [TranslocoDirective, LucideTriangleAlert],
  templateUrl: './low-amount-impact.component.html',
  host: { class: 'block empty:hidden' },
})
export class LowAmountImpactComponent {
  private readonly getImpact = inject(GetLowAmountImpactUseCase);
  private readonly locale = inject(LanguageService).language;

  /** Movimiento a evaluar; null si aún falta un dato válido. */
  readonly request = input<LowAmountImpactRequest | null>(null);

  protected readonly items = signal<LowAmountImpactItem[]>([]);

  protected readonly accounts = computed<ImpactAccountView[]>(() => {
    const locale = this.locale();
    const money = (amount: number) => formatMoney(amount, LOW_AMOUNT_IMPACT_CURRENCY, locale);
    const percent = (usage: LowAmountImpactUsage) => formatNumber(usage.usedPercent, locale, '1.0-2');

    return this.items().map((item) => {
      const month = formatDate(`${item.year}-${String(item.month).padStart(2, '0')}-15T12:00:00Z`, 'LLLL y', locale, 'UTC');
      const rows: ImpactAccountView['rows'] = [];

      if (item.effect === 'debit' || item.debitsAdded !== 0) {
        const usage = item.debitsUsage;
        rows.push({
          key: 'debits',
          level: usage?.level ?? null,
          copy: usage
            ? {
                key: usage.remaining < 0 ? 'transactions.lowAmountImpact.debitsOver' : 'transactions.lowAmountImpact.debits',
                params: {
                  month,
                  before: money(item.debitsBefore),
                  added: money(item.debitsAdded),
                  after: money(item.debitsAfter),
                  limit: money(usage.limit),
                  percent: percent(usage),
                  remaining: money(usage.remaining),
                  excess: money(usage.excess),
                },
              }
            : {
                key: 'transactions.lowAmountImpact.debitsNoLimit',
                params: { month, before: money(item.debitsBefore), added: money(item.debitsAdded), after: money(item.debitsAfter) },
              },
        });
      }

      const balance = item.balanceUsage;
      rows.push({
        key: 'balance',
        level: balance?.level ?? null,
        copy: balance
          ? {
              key: balance.remaining < 0 ? 'transactions.lowAmountImpact.balanceOver' : 'transactions.lowAmountImpact.balance',
              params: {
                before: money(item.balanceBefore),
                after: money(item.balanceAfter),
                limit: money(balance.limit),
                percent: percent(balance),
                remaining: money(balance.remaining),
                excess: money(balance.excess),
              },
            }
          : {
              key: 'transactions.lowAmountImpact.balanceNoLimit',
              params: { before: money(item.balanceBefore), after: money(item.balanceAfter) },
            },
      });

      return {
        key: `${item.accountId}-${item.year}-${item.month}`,
        title: { key: `transactions.lowAmountImpact.title.${item.effect}`, params: { name: item.accountName } },
        tone: toneOf(rows.map((row) => row.level)),
        rows,
        warnings: item.warnings.map((warning, index) => ({ key: `${warning.code}-${index}`, copy: this.warningCopy(warning) })),
        estimated: item.isEstimated,
      };
    });
  });

  constructor() {
    toObservable(this.request)
      .pipe(
        debounceTime(LOW_AMOUNT_IMPACT_DEBOUNCE_MS),
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        switchMap((request) =>
          request === null
            ? of<LowAmountImpactItem[]>([])
            : // Degradación silenciosa: si la consulta falla, el aviso no aparece.
              this.getImpact.execute(request).pipe(catchError(() => of<LowAmountImpactItem[]>([]))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((items) => this.items.set(items));
  }

  private warningCopy(warning: LowAmountImpactWarning): Copy {
    return KNOWN_WARNINGS.includes(warning.code) || !warning.message
      ? { key: `transactions.lowAmountImpact.warnings.${warning.code}` }
      : { key: '', raw: warning.message };
  }
}
