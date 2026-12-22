import { Observable } from 'rxjs';
import { PendingAccountOption, PendingInbox, PendingQuery } from './pending-item';

/** Puerto: la bandeja de pendientes. Se implementa en infrastructure y todo fallo llega como `PendingError`. */
export abstract class PendingRepository {
  abstract inbox(query: PendingQuery): Observable<PendingInbox>;
}

/** Puerto: las cuentas del usuario para el filtro; su adaptador consulta el mismo backend que `accounts`. */
export abstract class PendingAccountOptionsRepository {
  abstract list(): Observable<PendingAccountOption[]>;
}
