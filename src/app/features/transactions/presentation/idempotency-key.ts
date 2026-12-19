/**
 * Clave con la que el backend reconoce los reintentos de un mismo movimiento: se genera una por
 * movimiento nuevo, se repite en sus reintentos y se cambia en cuanto se guarda.
 */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  // Navegadores sin `randomUUID` (contexto no seguro): UUID v4 con `getRandomValues`.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Clave del estado de navegación con el que se abre el formulario completo ya lleno. */
export const PREFILL_STATE_KEY = 'transactionPrefill';
