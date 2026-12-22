import { Observable } from 'rxjs';
import { PendingSummary } from './pending-summary';

/** Puerto: el resumen de pendientes del Resumen. Se implementa en infrastructure. */
export abstract class PendingSummaryRepository {
  abstract summary(): Observable<PendingSummary>;
}
