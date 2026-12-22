import { formatDate } from '@angular/common';
import { TranslocoService } from '@jsverse/transloco';
import { formatMoney } from '@shared/money/money-format';
import { dayPattern } from '@shared/dates/date-patterns';
import { RecurringMovement } from '../domain/recurrence';

/** Un día `YYYY-MM-DD` con el mes en letras («25 dic 2026» / «Dec 25, 2026»), sin correrlo de zona. */
export function formatDay(day: string, locale: string): string {
  return formatDate(`${day}T00:00:00`, dayPattern(locale), locale);
}

/** Un monto con el símbolo de su moneda en el idioma activo. */
export function formatAmount(amount: number, currency: string, locale: string): string {
  return formatMoney(amount, currency, locale);
}

/** Cuándo se repite una regla: «Cada mes, el día 25», «Cada lunes»… */
export function scheduleText(
  rule: Pick<RecurringMovement, 'frequency' | 'expectedDay' | 'expectedMonth'>,
  transloco: TranslocoService,
  locale: string,
): string {
  switch (rule.frequency) {
    case 'weekly':
      return transloco.translate('recurrences.schedule.weekly', {
        weekday: transloco.translate(`recurrences.weekdays.${rule.expectedDay}`),
      });
    case 'biweekly':
      return transloco.translate('recurrences.schedule.biweekly', { day: rule.expectedDay });
    case 'monthly':
      return transloco.translate('recurrences.schedule.monthly', { day: rule.expectedDay });
    case 'annual': {
      const month = formatDate(
        `2000-${String(rule.expectedMonth ?? 1).padStart(2, '0')}-01T00:00:00`,
        'MMMM',
        locale,
      );

      return transloco.translate('recurrences.schedule.annual', { day: rule.expectedDay, month });
    }
  }
}
