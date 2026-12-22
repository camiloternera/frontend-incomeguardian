import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { provideTranslocoScope } from '@jsverse/transloco';
import { provideRecurrences } from './recurrences.providers';
import { RecurrenceListPageComponent } from './presentation/pages/recurrence-list/recurrence-list-page.component';

/** Ruta del listado de reglas, a la que vuelve cualquier id que no sea numérico. */
export const RECURRENCES_URL = '/recurrences';

const numericId: CanActivateFn = (route) =>
  /^\d+$/.test(route.paramMap.get('id') ?? '')
    ? true
    : inject(Router).createUrlTree([RECURRENCES_URL]);

/** Próximos: ocurrencias pendientes de los próximos 30 días y vencidas, con `?account=` y `?occurrence=`. */
const loadUpcoming = () =>
  import('./presentation/pages/upcoming/upcoming-page.component').then(
    (m) => m.UpcomingPageComponent,
  );

/** Crear, editar o convertir un movimiento en recurrente (`new?fromTransaction=<id>&type=<tipo>`). */
const loadForm = () =>
  import('./presentation/pages/recurrence-form/recurrence-form-page.component').then(
    (m) => m.RecurrenceFormPageComponent,
  );

const loadDetail = () =>
  import('./presentation/pages/recurrence-detail/recurrence-detail-page.component').then(
    (m) => m.RecurrenceDetailPageComponent,
  );

export const recurrencesRoutes: Routes = [
  {
    path: '',
    providers: [provideTranslocoScope('recurrences'), provideRecurrences()],
    children: [
      { path: '', component: RecurrenceListPageComponent },
      { path: 'upcoming', loadComponent: loadUpcoming },
      { path: 'new', loadComponent: loadForm },
      { path: ':id/edit', canActivate: [numericId], loadComponent: loadForm },
      { path: ':id', canActivate: [numericId], loadComponent: loadDetail },
    ],
  },
];
