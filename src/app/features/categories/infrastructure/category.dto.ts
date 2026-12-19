/** Formas exactas en que las envía el backend. Nunca salen de esta capa. */
export interface CategoryDto {
  id: number;
  name: string;
  description: string;
  /** 1 Ingreso, 2 Gasto, 3 Transferencia. */
  transactionTypeId: number;
  transactionTypeName: string;
  isActive: boolean;
  hasTransactions?: boolean | null;
  /** Código de una categoría de sistema; null en las del usuario. */
  code?: string | null;
  /** Clave de la plantilla predeterminada; null o ausente en las creadas a mano. */
  defaultKey?: string | null;
  createdAt: string;
  updatedAt: string | null;
}

/** Cuerpo de `POST /api/v1/categories`. */
export interface CreateCategoryRequestDto {
  name: string;
  description: string;
  transactionTypeId: number;
}

/** Cuerpo de `PUT /api/v1/categories/{id}`: el tipo no es editable. */
export interface UpdateCategoryRequestDto {
  name: string;
  description: string;
}

/** Una plantilla de `GET/POST /api/v1/categories/defaults`. */
export interface DefaultCategoryDto {
  key: string;
  transactionTypeId: number;
  name: string;
  /** `present`, `missing` o `name_taken`. */
  status: string;
  isSystem: boolean;
  categoryId?: number | null;
  categoryName?: string | null;
  categoryIsActive?: boolean | null;
}

/** Respuesta de `GET/POST /api/v1/categories/defaults`. */
export interface DefaultCategoriesDto {
  version: number;
  missing: number;
  added: number;
  items: DefaultCategoryDto[];
}
