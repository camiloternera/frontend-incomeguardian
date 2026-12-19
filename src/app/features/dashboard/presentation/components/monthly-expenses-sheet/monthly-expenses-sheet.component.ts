import { formatCurrency, formatDate, getCurrencySymbol } from '@angular/common';
import { Component, DestroyRef, ElementRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucideX } from '@lucide/angular';
import { Subscription } from 'rxjs';
import { LanguageService } from '@core/i18n/language.service';
import { GetMonthlyExpensesUseCase } from '../../../application/get-month-summary.use-case';
import { DashboardError } from '../../../domain/dashboard-error';
import { ExpenseComponent, MonthlyExpenseDetail, MonthlyExpenseItem, SummaryMonth } from '../../../domain/month-summary';

type DetailState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; detail: MonthlyExpenseDetail };

/** Clave de traducción del desglose para cada componente. */
export const COMPONENT_KEYS: Record<ExpenseComponent, string> = {
  direct: 'direct',
  installmentPrincipal: 'installmentPrincipal',
  interest: 'interest',
  fee: 'fees',
  tax: 'taxes',
};

const COMPONENT_ORDER: readonly ExpenseComponent[] = ['direct', 'installmentPrincipal', 'interest', 'fee', 'tax'];

/** Un componente del gasto mensual con los movimientos que lo forman. */
interface ComponentGroup {
  component: ExpenseComponent;
  total: number;
  items: MonthlyExpenseItem[];
}

/**
 * Hoja con los movimientos y cuotas que forman cada valor del gasto mensual. Es un `<dialog>` modal como la hoja del
 * colchón: Escape, el velo y «Cerrar» la cierran. Solo presenta lo que calcula el backend.
 */
@Component({
  selector: 'app-monthly-expenses-sheet',
  imports: [TranslocoDirective, LucideX],
  templateUrl: './monthly-expenses-sheet.component.html',
})
export class MonthlyExpensesSheetComponent {
  private readonly getMonthlyExpenses = inject(GetMonthlyExpensesUseCase);
  private readonly languageService = inject(LanguageService);
  private readonly transloco = inject(TranslocoService);

  readonly open = input(false);
  readonly month = input.required<SummaryMonth>();
  readonly currency = input.required<string>();
  /** Componente que se muestra al abrir; `null` muestra todos. */
  readonly initialComponent = input<ExpenseComponent | null>(null);
  readonly amountsHidden = input(false);

  readonly closed = output<void>();

  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  protected readonly locale = this.languageService.language;
  protected readonly componentKeys = COMPONENT_KEYS;
  protected readonly state = signal<DetailState>({ status: 'loading' });
  protected readonly filter = signal<ExpenseComponent | null>(null);

  /** Componentes con movimientos, en el orden del desglose; los estimados van aparte y no suman. */
  protected readonly allGroups = computed<ComponentGroup[]>(() => {
    const state = this.state();

    if (state.status !== 'ready') {
      return [];
    }

    return COMPONENT_ORDER.map((component) => {
      const items = state.detail.items.filter((item) => item.component === component);

      return { component, items, total: items.filter((item) => !item.isEstimated).reduce((sum, item) => sum + item.amount, 0) };
    }).filter((group) => group.items.length > 0);
  });

  /** Los grupos que se ven con el filtro elegido. */
  protected readonly groups = computed(() => this.allGroups().filter((group) => this.filter() === null || group.component === this.filter()));

  protected readonly hasEstimated = computed(() => {
    const state = this.state();

    return state.status === 'ready' && state.detail.items.some((item) => item.isEstimated);
  });

  /** Intereses que ya cuentan en el gasto pero que calcula la app (no se leen del extracto). */
  protected readonly hasCalculated = computed(() => {
    const state = this.state();

    return state.status === 'ready' && state.detail.items.some((item) => item.component === 'interest' && !item.isEstimated);
  });

  protected readonly monthName = computed(() => {
    const { year, month } = this.month();

    return formatDate(`${year}-${String(month).padStart(2, '0')}-01T00:00:00`, 'MMMM y', this.locale());
  });

  private request?: Subscription;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
    effect(() => {
      const open = this.open();
      const dialog = this.dialog()?.nativeElement;
      this.month();
      this.currency();

      if (dialog) {
        untracked(() => (open ? this.show(dialog) : this.hide(dialog)));
      }
    });
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.state.set({ status: 'loading' });
    this.request = this.getMonthlyExpenses.execute(this.month(), this.currency()).subscribe({
      next: (detail) => this.state.set({ status: 'ready', detail }),
      error: (error: unknown) =>
        this.state.set({
          status: 'error',
          message: error instanceof DashboardError ? error.message : this.transloco.translate('errors.generic'),
        }),
    });
  }

  protected choose(component: ExpenseComponent | null): void {
    this.filter.set(component);
  }

  protected dismiss(): void {
    this.closed.emit();
  }

  protected onDialogClosed(): void {
    if (this.open()) {
      this.closed.emit();
    }
  }

  protected onDialogClick(event: MouseEvent): void {
    if (event.target === this.dialog()?.nativeElement) {
      this.dismiss();
    }
  }

  protected money(value: number): string {
    if (this.amountsHidden()) {
      return '•••••';
    }

    const currency = this.currency();
    const hasCents = currency !== 'COP' && !Number.isInteger(value);

    return formatCurrency(value, this.locale(), getCurrencySymbol(currency, 'narrow', this.locale()), currency, hasCents ? '1.2-2' : '1.0-0');
  }

  protected shortDate(date: string): string {
    const pattern = this.locale().startsWith('es') ? "d 'de' MMM" : 'MMM d';

    return formatDate(`${date.slice(0, 10)}T00:00:00`, pattern, this.locale());
  }

  private show(dialog: HTMLDialogElement): void {
    this.filter.set(this.initialComponent());
    this.load();

    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    }

    queueMicrotask(() => this.heading()?.nativeElement.focus());
  }

  private hide(dialog: HTMLDialogElement): void {
    this.request?.unsubscribe();

    if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }
}
