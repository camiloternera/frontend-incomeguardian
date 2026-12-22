import { formatDate } from '@angular/common';
import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LucideInbox } from '@lucide/angular';
import { LanguageService } from '@core/i18n/language.service';
import { formatMoney } from '@shared/money/money-format';
import { PendingSummary, PendingSummaryItem } from '../../../domain/pending-summary';

/** Texto que reemplaza un monto cuando el usuario decide ocultarlos. */
const MASK = '•••••';

/** Estado de carga del resumen de pendientes que maneja la página. */
export type PendingSummaryLoad =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; summary: PendingSummary };

/** A dónde lleva un pendiente: la pantalla que ya existe para su origen (igual que la bandeja). */
export function pendingSummaryLink(item: PendingSummaryItem): {
  commands: (string | number)[];
  queryParams?: Record<string, string | number>;
} {
  switch (item.targetType) {
    case 'occurrence':
      return { commands: ['/recurrences', 'upcoming'], queryParams: { occurrence: item.targetId } };
    case 'draft':
      return { commands: ['/transactions'] };
    case 'transaction':
      return { commands: ['/transactions', item.targetId] };
    case 'cardStatement':
      return { commands: ['/accounts', item.targetId, 'statement'] };
    case 'gmf':
      return item.date
        ? { commands: ['/accounts', 'gmf'], queryParams: { month: item.date.slice(0, 7) } }
        : { commands: ['/accounts', 'gmf'] };
    case 'reconciliation':
      return item.accountId !== null
        ? { commands: ['/accounts', item.accountId, 'edit'] }
        : { commands: ['/accounts'] };
  }
}

/**
 * Tarjeta compacta de pendientes del Resumen (fase 10): cuántos requieren acción, cuántos son de prioridad alta, los
 * tres primeros (cada uno lleva a su origen) y el enlace a la bandeja. Todo lo calcula el backend.
 */
@Component({
  selector: 'app-pending-summary-card',
  imports: [RouterLink, TranslocoDirective, LucideInbox],
  templateUrl: './pending-summary-card.component.html',
  host: { class: 'block' },
})
export class PendingSummaryCardComponent {
  readonly load = input.required<PendingSummaryLoad>();
  readonly amountsHidden = input(false);
  readonly retry = output<void>();

  protected readonly locale = inject(LanguageService).language;
  protected readonly summary = computed(() => {
    const load = this.load();

    return load.status === 'ready' ? load.summary : null;
  });

  protected link(item: PendingSummaryItem) {
    return pendingSummaryLink(item);
  }

  protected money(item: PendingSummaryItem): string | null {
    if (item.amount === null) {
      return null;
    }

    return this.amountsHidden()
      ? MASK
      : formatMoney(item.amount, item.currency ?? 'COP', this.locale()).replace(/^-/, '−');
  }

  protected shortDate(date: string): string {
    const pattern = this.locale().startsWith('es') ? "d 'de' MMMM" : 'MMMM d';

    return formatDate(`${date}T00:00:00`, pattern, this.locale());
  }
}
