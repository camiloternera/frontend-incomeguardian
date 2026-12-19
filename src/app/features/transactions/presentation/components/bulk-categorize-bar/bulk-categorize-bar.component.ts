import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { finalize } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { SelectComponent, SelectOption } from '@shared/ui/select/select.component';
import { CategorizeTransactionsUseCase } from '../../../application/transaction-use-cases';
import {
  BULK_CATEGORIZE_MAX,
  BulkCategorizeResult,
  ROUTE_CATEGORY_CODES,
  Transaction,
  TransactionCategoryOption,
  categoryAppliesTo,
  totalsByCurrency,
} from '../../../domain/transaction';
import { TransactionError } from '../../../domain/transaction-error';
import { formatMoney } from '../../money-format';

/** Movimiento seleccionado con la moneda en que se muestra su monto. */
export interface SelectedTransaction {
  transaction: Transaction;
  currency: string;
}

/**
 * Barra de la selección del listado: cuántos movimientos hay, su total por moneda y una categoría
 * común para asignar o quitar en una sola operación atómica. No toca montos, cuentas ni cuotas.
 */
@Component({
  selector: 'app-bulk-categorize-bar',
  imports: [FormsModule, TranslocoDirective, SelectComponent],
  templateUrl: './bulk-categorize-bar.component.html',
  host: { class: 'block' },
})
export class BulkCategorizeBarComponent {
  private readonly categorize = inject(CategorizeTransactionsUseCase);
  private readonly transloco = inject(TranslocoService);
  protected readonly locale = inject(LanguageService).language;

  readonly selected = input.required<readonly SelectedTransaction[]>();
  /** Categorías del usuario, de todos los tipos; se ofrecen solo las que sirven a la selección. */
  readonly categories = input.required<readonly TransactionCategoryOption[]>();

  /** La operación terminó: los movimientos ya tienen su nueva categoría. */
  readonly applied = output<BulkCategorizeResult>();
  readonly cleared = output<void>();

  protected readonly max = BULK_CATEGORIZE_MAX;
  protected readonly categoryId = signal<number | null>(null);
  protected readonly isApplying = signal(false);
  protected readonly error = signal('');

  protected readonly count = computed(() => this.selected().length);
  protected readonly tooMany = computed(() => this.count() > BULK_CATEGORIZE_MAX);

  /** «$ 130.000 · US$ 40»: el total de la selección en cada moneda, sin convertir. */
  protected readonly totals = computed(() =>
    totalsByCurrency(this.selected().map((item) => ({ currency: item.currency, amount: item.transaction.amount })))
      .map((total) => formatMoney(total.amount, total.currency, this.locale()))
      .join(' · '),
  );

  /** Tipo común de la selección; null si mezcla ingresos y gastos (entonces solo se puede quitar). */
  private readonly commonType = computed(() => {
    const types = new Set(this.selected().map((item) => item.transaction.type));

    return types.size === 1 ? [...types][0] : null;
  });
  protected readonly mixedTypes = computed(() => this.count() > 0 && this.commonType() === null);

  protected readonly options = computed<SelectOption<number>[]>(() => {
    const type = this.commonType();

    if (type === null) {
      return [];
    }

    return this.categories()
      .filter(
        (category) =>
          category.isActive &&
          categoryAppliesTo(category, type) &&
          !(category.code !== null && ROUTE_CATEGORY_CODES.includes(category.code)),
      )
      .map((category) => ({ value: category.id, label: category.name }))
      .sort((a, b) => a.label.localeCompare(b.label, this.locale()));
  });

  constructor() {
    // Si la categoría elegida deja de servir (cambió la selección), se suelta.
    effect(() => {
      const options = this.options();
      const current = this.categoryId();

      if (current !== null && !options.some((option) => option.value === current)) {
        this.categoryId.set(null);
      }
    });
  }

  protected assign(): void {
    const categoryId = this.categoryId();

    if (categoryId !== null) {
      this.run(categoryId);
    }
  }

  protected removeCategory(): void {
    this.run(null);
  }

  protected clear(): void {
    this.error.set('');
    this.cleared.emit();
  }

  private run(categoryId: number | null): void {
    if (this.isApplying() || this.count() === 0 || this.tooMany()) {
      return;
    }

    this.error.set('');
    this.isApplying.set(true);
    this.categorize
      .execute(
        this.selected().map((item) => item.transaction.id),
        categoryId,
      )
      .pipe(finalize(() => this.isApplying.set(false)))
      .subscribe({
        next: (result) => {
          this.categoryId.set(null);
          this.applied.emit(result);
        },
        error: (error: unknown) =>
          this.error.set(error instanceof TransactionError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY)),
      });
  }
}
