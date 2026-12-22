import { AlertLevel, LimitLevel } from '../domain/financial-product';

/**
 * Clases del tema para el nivel de uso de un límite. El color nunca va solo: la vista siempre escribe el nivel
 * (`accounts.lowAmount.level.<nivel>`) junto al porcentaje.
 */
export function levelTextClass(level: LimitLevel | AlertLevel | null | undefined): string {
  switch (level) {
    case 'approaching':
      return 'text-ig-warning';
    case 'near':
      return 'font-bold text-ig-warning';
    case 'reached':
    case 'exceeded':
      return 'font-bold text-ig-danger';
    default:
      return 'text-ig-muted';
  }
}

/** Color del borde de una alerta o del resumen de un límite. */
export function levelBorderClass(level: LimitLevel | AlertLevel | null | undefined): string {
  switch (level) {
    case 'approaching':
    case 'near':
      return 'border-ig-warning';
    case 'reached':
    case 'exceeded':
      return 'border-ig-danger';
    default:
      return 'border-ig-border';
  }
}

/** Color de la barra de uso; el ancho se recorta al 100 % pero el porcentaje escrito no. */
export function levelBarClass(level: LimitLevel | null | undefined): string {
  switch (level) {
    case 'approaching':
    case 'near':
      return 'bg-ig-warning';
    case 'reached':
    case 'exceeded':
      return 'bg-ig-danger';
    default:
      return 'bg-ig-accent';
  }
}
