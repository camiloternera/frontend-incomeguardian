import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { LanguageService } from '@core/i18n/language.service';
import { shortDayPattern } from '@shared/dates/date-patterns';
import { moneyDigits } from '@shared/money/money-format';
import { MoneyPipe } from '@shared/money/money.pipe';
import { FinancingInstallment } from '../../../domain/card-financing';

/**
 * Cronograma de cuotas (simulado o registrado). Una cuota con tasa desconocida nunca muestra 0 %: dice
 * «Tasa desconocida» y su interés queda sin proyectar.
 */
@Component({
  selector: 'app-financing-schedule',
  imports: [TranslocoDirective, MoneyPipe, DatePipe, DecimalPipe],
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="relative max-h-[320px] overflow-auto rounded-lg border border-ig-border bg-ig-canvas">
      <table [attr.data-testid]="testId()" class="w-full min-w-[520px] border-collapse text-[13px] tabular-nums">
        <caption class="sr-only">{{ caption() }}</caption>
        <thead>
          <tr class="border-b border-ig-border text-left text-[12px] text-ig-muted">
            <th scope="col" class="px-3 py-2 font-medium">{{ t('accounts.financing.schedule.number') }}</th>
            <th scope="col" class="px-3 py-2 font-medium">{{ t('accounts.financing.schedule.statement') }}</th>
            <th scope="col" class="px-3 py-2 text-right font-medium">{{ t('accounts.financing.schedule.principal') }}</th>
            <th scope="col" class="px-3 py-2 text-right font-medium">{{ t('accounts.financing.schedule.interest') }}</th>
            <th scope="col" class="px-3 py-2 text-right font-medium">{{ t('accounts.financing.schedule.amount') }}</th>
            <th scope="col" class="px-3 py-2 text-right font-medium">{{ t('accounts.financing.schedule.rate') }}</th>
          </tr>
        </thead>
        <tbody>
          @for (item of installments(); track item.number) {
            <tr class="border-b border-ig-border last:border-b-0" [attr.data-testid]="testId() + '-row'">
              <td class="px-3 py-2 text-ig-muted">{{ item.number }}</td>
              <td class="whitespace-nowrap px-3 py-2">{{ item.statementDate | date: shortDay() : 'UTC' : locale() }}</td>
              <td class="px-3 py-2 text-right">{{ item.principal | money: currency() : moneyDigits(currency(), item.principal) : locale() }}</td>
              <td class="px-3 py-2 text-right">
                @if (item.rateUnknown) {
                  <span class="text-ig-muted">—</span>
                } @else {
                  {{ item.interest | money: currency() : moneyDigits(currency(), item.interest) : locale() }}
                }
              </td>
              <td class="px-3 py-2 text-right font-bold">{{ item.amount | money: currency() : moneyDigits(currency(), item.amount) : locale() }}</td>
              <td class="whitespace-nowrap px-3 py-2 text-right" [attr.data-testid]="testId() + '-rate'">
                @if (item.rateUnknown || item.annualRate === null) {
                  <span class="text-ig-warning">{{ t('accounts.financing.rateUnknownShort') }}</span>
                } @else {
                  {{ t('accounts.financing.rateValue', { rate: (item.annualRate | number: '1.0-2' : locale()) }) }}
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class FinancingScheduleComponent {
  readonly installments = input.required<readonly FinancingInstallment[]>();
  readonly currency = input.required<string>();
  /** Texto para lectores de pantalla, por ejemplo «Cronograma después del abono». */
  readonly caption = input.required<string>();
  readonly testId = input('financing-schedule');

  protected readonly locale = inject(LanguageService).language;
  protected readonly shortDay = computed(() => shortDayPattern(this.locale()));
  protected readonly moneyDigits = moneyDigits;
}
