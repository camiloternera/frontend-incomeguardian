import { Routes } from '@angular/router';
import { categoriesRoutes } from '../categories.routes';
import { Observable, of, throwError } from 'rxjs';
import { Category, CategoryDraft, DefaultCategory, DefaultCategoryCatalog, NewCategoryDraft } from '../domain/category';
import { CategoryError, CategoryErrorCode } from '../domain/category-error';
import { CategoryRepository } from '../domain/category.repository';

/** Repositorio en memoria para los tests de presentation; `failWith` fuerza el siguiente error. */
export class FakeCategoryRepository extends CategoryRepository {
  categories: Category[] = [
    { id: 1, name: 'Vivienda', description: 'Arriendo y servicios', type: 'expense', isActive: true, hasTransactions: true, code: null, defaultKey: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: null },
    { id: 9, name: 'Mascotas', description: 'Comida y veterinario', type: 'expense', isActive: true, hasTransactions: false, code: null, defaultKey: null, createdAt: '2026-10-20T00:00:00Z', updatedAt: null },
    { id: 4, name: 'Salario', description: 'Pago mensual', type: 'income', isActive: true, hasTransactions: false, code: null, defaultKey: null, createdAt: '2026-10-02T00:00:00Z', updatedAt: null },
    { id: 6, name: 'Gimnasio', description: 'Mensualidad', type: 'expense', isActive: false, hasTransactions: false, code: null, defaultKey: null, createdAt: '2026-09-01T00:00:00Z', updatedAt: '2026-10-05T00:00:00Z' },
  ];
  failWith: CategoryError | null = null;
  lastDraft: CategoryDraft | NewCategoryDraft | null = null;

  list(): Observable<Category[]> {
    return this.respond(() => [...this.categories]);
  }

  get(id: number): Observable<Category> {
    return this.respond(() => this.find(id));
  }

  create(draft: NewCategoryDraft): Observable<Category> {
    this.lastDraft = draft;
    return this.respond(() => ({ id: 99, ...draft, isActive: true, hasTransactions: false, code: null, defaultKey: null, createdAt: '2026-10-30T00:00:00Z', updatedAt: null }));
  }

  update(id: number, draft: CategoryDraft): Observable<Category> {
    this.lastDraft = draft;
    return this.respond(() => ({ ...this.find(id), ...draft }));
  }

  deactivate(id: number): Observable<Category> {
    return this.respond(() => this.setActive(id, false));
  }

  activate(id: number): Observable<Category> {
    return this.respond(() => this.setActive(id, true));
  }

  /** Catálogo predeterminado en memoria: una ya presente, una faltante y una con el nombre ocupado. */
  defaultItems: DefaultCategory[] = [
    { key: 'pets', type: 'expense', name: 'Mascotas', status: 'present', isSystem: false, categoryName: 'Mascotas' },
    { key: 'food', type: 'expense', name: 'Alimentación', status: 'missing', isSystem: false, categoryName: null },
    { key: 'salary', type: 'income', name: 'Salario', status: 'present', isSystem: false, categoryName: 'Salario' },
    { key: 'sales', type: 'income', name: 'Ventas', status: 'nameTaken', isSystem: false, categoryName: 'Ventas' },
    { key: 'financial_costs', type: 'expense', name: 'Costos financieros', status: 'missing', isSystem: true, categoryName: null },
  ];
  /** Veces que se pidió agregar las predeterminadas. */
  addDefaultsCalls = 0;

  defaults(): Observable<DefaultCategoryCatalog> {
    return this.respond(() => this.catalog(0));
  }

  addDefaults(): Observable<DefaultCategoryCatalog> {
    this.addDefaultsCalls++;

    return this.respond(() => {
      const missing = this.defaultItems.filter((item) => item.status === 'missing');
      let nextId = Math.max(0, ...this.categories.map((category) => category.id)) + 1;

      for (const item of missing) {
        this.categories = [
          ...this.categories,
          {
            id: nextId++,
            name: item.name,
            description: '',
            type: item.type,
            isActive: true,
            hasTransactions: false,
            code: item.isSystem ? 'BANK_FEES' : null,
            defaultKey: item.isSystem ? null : item.key,
            createdAt: '2026-12-18T00:00:00Z',
            updatedAt: null,
          },
        ];
      }

      this.defaultItems = this.defaultItems.map((item) =>
        item.status === 'missing' ? { ...item, status: 'present', categoryName: item.name } : item,
      );

      return this.catalog(missing.length);
    });
  }

  private catalog(added: number): DefaultCategoryCatalog {
    return {
      version: 1,
      missing: this.defaultItems.filter((item) => item.status === 'missing').length,
      added,
      items: [...this.defaultItems],
    };
  }

  private setActive(id: number, isActive: boolean): Category {
    const updated = { ...this.find(id), isActive };
    this.categories = this.categories.map((category) => (category.id === id ? updated : category));

    return updated;
  }

  private find(id: number): Category {
    const category = this.categories.find((item) => item.id === id);

    if (!category) {
      throw new CategoryError('Not found', CategoryErrorCode.NotFound);
    }

    return category;
  }

  private respond<T>(value: () => T): Observable<T> {
    const error = this.failWith;
    this.failWith = null;

    if (error) {
      return throwError(() => error);
    }

    try {
      return of(value());
    } catch (thrown) {
      return throwError(() => thrown);
    }
  }
}

/** Las rutas reales del dominio montadas en `/categories`, con el repositorio falso en lugar del HTTP. */
export function fakeCategoriesRoutes(fake: FakeCategoryRepository): Routes {
  const [root] = categoriesRoutes;

  return [
    {
      path: 'categories',
      children: [{ ...root, providers: [...(root.providers ?? []), { provide: CategoryRepository, useValue: fake }] }],
    },
  ];
}
