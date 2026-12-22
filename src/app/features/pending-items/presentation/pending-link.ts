import { PendingItem } from '../domain/pending-item';

/** A dónde lleva un pendiente: la pantalla que ya existe para su registro original. */
export interface PendingLink {
  commands: (string | number)[];
  queryParams?: Record<string, string | number>;
}

/**
 * La pantalla del origen de cada pendiente:
 * ocurrencia → próximos recurrentes (resaltada); borrador → movimientos (los borradores están arriba); movimiento → su
 * detalle; interés de tarjeta → el extracto; GMF → la página del GMF en el mes del movimiento; conciliación → el panel
 * de la cuenta, donde está su conciliación.
 */
export function pendingLink(item: PendingItem): PendingLink {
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
