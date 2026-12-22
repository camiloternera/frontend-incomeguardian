import { Routes } from '@angular/router';
import { provideTranslocoScope } from '@jsverse/transloco';
import { providePendingItems } from './pending-items.providers';
import { PendingInboxPageComponent } from './presentation/pages/pending-inbox/pending-inbox-page.component';

/** Bandeja de pendientes, con sus filtros en `?types=a,b&account=<id>&sort=priority|date`. */
export const pendingItemsRoutes: Routes = [
  {
    path: '',
    providers: [provideTranslocoScope('pending'), providePendingItems()],
    component: PendingInboxPageComponent,
  },
];
