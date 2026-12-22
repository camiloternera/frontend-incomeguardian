/** Códigos de negocio que envía el backend para la bandeja de pendientes, escritos tal cual. */
export const PendingErrorCode = {
  TypeInvalid: 'PENDING_TYPE_INVALID',
  SortInvalid: 'PENDING_SORT_INVALID',
} as const;

export type PendingErrorCode = (typeof PendingErrorCode)[keyof typeof PendingErrorCode];

const KNOWN_CODES: readonly string[] = Object.values(PendingErrorCode);

export function isPendingErrorCode(code: string | undefined): code is PendingErrorCode {
  return code !== undefined && KNOWN_CODES.includes(code);
}

/** Fallo al leer la bandeja, que ya trae el texto a mostrar. */
export class PendingError extends Error {
  constructor(
    message: string,
    readonly code: PendingErrorCode | null = null,
  ) {
    super(message);
    this.name = 'PendingError';
  }
}
