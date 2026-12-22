import { Routes } from '@angular/router';
import { provideTranslocoScope } from '@jsverse/transloco';
import { provideAccounts } from './accounts.providers';
import { AccountListPageComponent } from './presentation/pages/account-list/account-list-page.component';

/** Crear y editar abren un panel junto a la lista; en mobile el panel ocupa la pantalla. */
const loadPanel = () =>
  import('./presentation/components/account-panel/account-panel.component').then(
    (m) => m.AccountPanelComponent,
  );

/** El extracto de una tarjeta es una vista propia, con su mes en `?month=YYYY-MM`. */
const loadStatement = () =>
  import('./presentation/pages/card-statement/card-statement-page.component').then(
    (m) => m.CardStatementPageComponent,
  );

/** La financiación de una tarjeta (fase 07): tasas, deudas preexistentes y abonos. */
const loadFinancing = () =>
  import('./presentation/pages/card-financing/card-financing-page.component').then(
    (m) => m.CardFinancingPageComponent,
  );

/** Los límites de un depósito de bajo monto (fase 08), con su mes en `?month=YYYY-MM`. */
const loadLowAmount = () =>
  import('./presentation/pages/low-amount/low-amount-page.component').then((m) => m.LowAmountPageComponent);

/** El GMF (4×1000) de todas las cuentas en un mes (fase 09), con su mes en `?month=YYYY-MM`. */
const loadGmf = () => import('./presentation/pages/gmf/gmf-page.component').then((m) => m.GmfPageComponent);

export const accountsRoutes: Routes = [
  {
    path: '',
    providers: [provideTranslocoScope('accounts'), provideAccounts()],
    children: [
      {
        path: '',
        component: AccountListPageComponent,
        children: [
          { path: 'new', loadComponent: loadPanel },
          { path: ':id/edit', loadComponent: loadPanel },
        ],
      },
      { path: 'gmf', loadComponent: loadGmf },
      { path: ':id/statement', loadComponent: loadStatement },
      { path: ':id/financing', loadComponent: loadFinancing },
      { path: ':id/low-amount', loadComponent: loadLowAmount },
    ],
  },
];
