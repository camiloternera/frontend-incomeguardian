import { matchesSearch } from '@shared/text/search-text';

/** Límites que aplica el backend a una categoría; el formulario los replica. */
export const CATEGORY_NAME_MAX_LENGTH = 30;
export const CATEGORY_DESCRIPTION_MAX_LENGTH = 500;

/** Tipos de movimiento a los que puede pertenecer una categoría, en el orden en que se muestran. */
export const CATEGORY_TYPES = ['income', 'expense', 'transfer'] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];

/** Indica si el valor recibido es un tipo de categoría conocido. */
export function isCategoryType(value: unknown): value is CategoryType {
  return typeof value === 'string' && (CATEGORY_TYPES as readonly string[]).includes(value);
}

export interface Category {
  id: number;
  name: string;
  description: string;
  /** Tipo de movimiento en el que se puede usar; se fija al crearla y no se puede cambiar. */
  type: CategoryType;
  /** Las desactivadas se pueden consultar y reactivar, pero no editar ni usar en movimientos nuevos. */
  isActive: boolean;
  /** Con movimientos (incluso eliminados) ya no se puede cambiar el nombre. */
  hasTransactions: boolean;
  /**
   * Código de una categoría de sistema (por ejemplo `CARD_PAYMENT`); null en las del usuario. Una de
   * sistema se nombra por su código y no se puede renombrar ni desactivar.
   */
  code: string | null;
  /**
   * Clave de la plantilla del catálogo predeterminado de la que nació o que el usuario ya cubría
   * (por ejemplo `food`); null en las creadas a mano. Sirve para no volver a agregarla.
   */
  defaultKey: string | null;
  createdAt: string;
  updatedAt: string | null;
}

/** Indica si es una categoría de sistema, que el backend crea y protege. */
export function isSystemCategory(category: Pick<Category, 'code'>): boolean {
  return category.code !== null;
}

/** Pestañas del listado: una por tipo de movimiento para las activas y una para las desactivadas. */
export const CATEGORY_TABS = [...CATEGORY_TYPES, 'inactive'] as const;
export type CategoryTab = (typeof CATEGORY_TABS)[number];

/**
 * Ordena por tipo (en el orden de `CATEGORY_TYPES`) y luego por nombre, como agrupa el backend
 * la sección de desactivadas.
 */
export function sortByTypeThenName(categories: readonly Category[]): Category[] {
  return [...categories].sort(
    (a, b) =>
      CATEGORY_TYPES.indexOf(a.type) - CATEGORY_TYPES.indexOf(b.type) ||
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  );
}

/** Ordena las categorías alfabéticamente por nombre, sin distinguir mayúsculas ni tildes. */
export function sortCategories(categories: readonly Category[]): Category[] {
  return [...categories].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** La parte editable de una categoría, usada para actualizarla. */
export interface CategoryDraft {
  name: string;
  description: string;
}

/** Lo necesario para crear una categoría: además de nombre y descripción, su tipo. */
export interface NewCategoryDraft extends CategoryDraft {
  type: CategoryType;
}

/** Indica si la categoría coincide con la búsqueda por nombre o descripción; una búsqueda vacía coincide siempre. */
export function matchesCategory(category: Category, query: string): boolean {
  return matchesSearch(query, category.name, category.description);
}

/** Situación de una categoría del catálogo predeterminado frente a las del usuario. */
export type DefaultCategoryStatus = 'present' | 'missing' | 'nameTaken';

/** Una categoría del catálogo predeterminado, con su nombre en el idioma del usuario. */
export interface DefaultCategory {
  key: string;
  type: CategoryType;
  name: string;
  /**
   * `present`: ya la tiene (con ese nombre, renombrada o desactivada); `missing`: se puede agregar;
   * `nameTaken`: otra categoría de otro tipo usa el nombre, así que no se agrega para no duplicarlo.
   */
  status: DefaultCategoryStatus;
  /** Se cubre con una categoría de sistema (costos financieros = comisiones bancarias). */
  isSystem: boolean;
  /** La categoría del usuario que la cubre o que ocupa el nombre; null si falta. */
  categoryName: string | null;
}

/** El catálogo predeterminado frente a las categorías del usuario. */
export interface DefaultCategoryCatalog {
  version: number;
  /** Cuántas se pueden agregar. */
  missing: number;
  /** Cuántas se agregaron en la última operación (0 al solo consultar). */
  added: number;
  items: DefaultCategory[];
}
