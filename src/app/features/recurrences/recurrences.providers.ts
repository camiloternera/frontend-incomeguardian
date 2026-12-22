import { Provider } from '@angular/core';
import { RECURRENCE_USE_CASES } from './application/recurrence-use-cases';
import {
  RecurrenceAccountOptionsRepository,
  RecurrenceCategoryOptionsRepository,
  RecurrenceLinkCandidatesRepository,
  RecurrenceRepository,
} from './domain/recurrence.repository';
import {
  RecurrenceAccountOptionsHttpRepository,
  RecurrenceCategoryOptionsHttpRepository,
  RecurrenceHttpRepository,
  RecurrenceLinkCandidatesHttpRepository,
} from './infrastructure/recurrence-http.repository';

/**
 * Enlaza los puertos de recurrentes con sus adaptadores. Se registra en `recurrences.routes.ts` para que los
 * adaptadores queden dentro del chunk diferido.
 */
export function provideRecurrences(): Provider[] {
  return [
    { provide: RecurrenceRepository, useClass: RecurrenceHttpRepository },
    {
      provide: RecurrenceAccountOptionsRepository,
      useClass: RecurrenceAccountOptionsHttpRepository,
    },
    {
      provide: RecurrenceCategoryOptionsRepository,
      useClass: RecurrenceCategoryOptionsHttpRepository,
    },
    {
      provide: RecurrenceLinkCandidatesRepository,
      useClass: RecurrenceLinkCandidatesHttpRepository,
    },
    ...RECURRENCE_USE_CASES,
  ];
}
