import { Component, ElementRef, afterNextRender, computed, inject, output, signal, viewChild } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucideCheck, LucidePlus, LucideX } from '@lucide/angular';
import { finalize } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { AddDefaultCategoriesUseCase, GetDefaultCategoriesUseCase } from '../../../application/category-use-cases';
import { CategoryType, DefaultCategory, DefaultCategoryCatalog } from '../../../domain/category';
import { CategoryError } from '../../../domain/category-error';

/** Tipos que tiene el catálogo predeterminado, en el orden en que se muestran. */
const DEFAULT_TYPES: readonly CategoryType[] = ['expense', 'income'];

/** Las predeterminadas de un tipo, separadas por su situación. */
interface DefaultGroup {
  type: CategoryType;
  missing: DefaultCategory[];
  present: DefaultCategory[];
  nameTaken: DefaultCategory[];
}

/**
 * Sección para agregar las categorías predeterminadas que le faltan al usuario. Muestra cuáles ya
 * tiene, cuáles se agregarán y cuáles no porque su nombre ya lo usa otra categoría. Agregarlas no
 * borra, no renombra ni reclasifica nada, y se puede repetir sin crear duplicados.
 */
@Component({
  selector: 'app-default-categories',
  imports: [TranslocoDirective, LucideCheck, LucidePlus, LucideX],
  templateUrl: './default-categories.component.html',
})
export class DefaultCategoriesComponent {
  private readonly getDefaults = inject(GetDefaultCategoriesUseCase);
  private readonly addDefaults = inject(AddDefaultCategoriesUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  /** Se agregaron categorías; lleva cuántas. */
  readonly added = output<number>();
  readonly closed = output<void>();

  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly catalog = signal<DefaultCategoryCatalog | null>(null);
  protected readonly isAdding = signal(false);
  protected readonly error = signal('');

  protected readonly groups = computed<DefaultGroup[]>(() => {
    const items = this.catalog()?.items ?? [];

    return DEFAULT_TYPES.map((type) => {
      const ofType = items.filter((item) => item.type === type);

      return {
        type,
        missing: ofType.filter((item) => item.status === 'missing'),
        present: ofType.filter((item) => item.status === 'present'),
        nameTaken: ofType.filter((item) => item.status === 'nameTaken'),
      };
    }).filter((group) => group.missing.length + group.present.length + group.nameTaken.length > 0);
  });

  protected readonly missing = computed(() => this.catalog()?.missing ?? 0);
  protected readonly total = computed(() => this.catalog()?.items.length ?? 0);

  constructor() {
    this.load();
    afterNextRender(() => this.heading()?.nativeElement.focus());
  }

  protected load(): void {
    this.status.set('loading');
    this.error.set('');
    this.getDefaults.execute().subscribe({
      next: (catalog) => {
        this.catalog.set(catalog);
        this.status.set('ready');
      },
      error: (error: unknown) => {
        this.error.set(this.messageOf(error));
        this.status.set('error');
      },
    });
  }

  protected add(): void {
    if (this.isAdding() || this.missing() === 0) {
      return;
    }

    this.isAdding.set(true);
    this.error.set('');
    this.addDefaults
      .execute()
      .pipe(finalize(() => this.isAdding.set(false)))
      .subscribe({
        next: (catalog) => {
          this.catalog.set(catalog);
          this.added.emit(catalog.added);
        },
        error: (error: unknown) => this.error.set(this.messageOf(error)),
      });
  }

  private messageOf(error: unknown): string {
    return error instanceof CategoryError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}
