import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { PendingSummary } from '../domain/pending-summary';
import { PendingSummaryRepository } from '../domain/pending-summary.repository';

@Injectable()
export class GetPendingSummaryUseCase {
  private readonly repository = inject(PendingSummaryRepository);

  execute(): Observable<PendingSummary> {
    return this.repository.summary();
  }
}
