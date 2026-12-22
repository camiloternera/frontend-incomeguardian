import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LucidePlus } from '@lucide/angular';

/** Encabezado común de «Recurrentes»: título, aviso de que nada mueve saldos, pestañas y «Nuevo». */
@Component({
  selector: 'app-recurrence-tabs',
  imports: [RouterLink, RouterLinkActive, TranslocoDirective, LucidePlus],
  host: { class: 'block' },
  template: `
    <header *transloco="let t" class="flex flex-col gap-4">
      <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div class="flex min-w-0 flex-col gap-2">
          <h1 class="m-0 text-[28px] font-bold leading-[1.05] tracking-[-0.03em] sm:text-[34px]">
            {{ t('recurrences.title') }}
          </h1>
          <p class="m-0 max-w-[640px] text-[15px] text-ig-muted">{{ t('recurrences.subtitle') }}</p>
        </div>
        <a
          data-testid="recurrence-new"
          class="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-ig-accent bg-ig-accent px-5 text-[14px] font-bold text-ig-on-accent no-underline focus-visible:outline-2 focus-visible:outline-ig-accent focus-visible:outline-offset-2"
          routerLink="/recurrences/new"
        >
          <svg lucidePlus [size]="16" aria-hidden="true"></svg>
          {{ t('recurrences.new') }}
        </a>
      </div>
      <nav
        class="flex gap-1 border-b border-ig-border"
        [attr.aria-label]="t('recurrences.tabs.label')"
      >
        @for (tab of tabs; track tab.key) {
          <a
            #rla="routerLinkActive"
            [attr.data-testid]="'recurrence-tab-' + tab.key"
            class="-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-[14px] no-underline focus-visible:outline-2 focus-visible:outline-ig-accent focus-visible:outline-offset-2"
            [class]="
              rla.isActive
                ? 'border-ig-accent font-bold text-ig-text'
                : 'border-transparent text-ig-muted hover:text-ig-text'
            "
            [routerLink]="tab.route"
            routerLinkActive
            [routerLinkActiveOptions]="{ exact: true }"
            ariaCurrentWhenActive="page"
          >
            {{ t('recurrences.tabs.' + tab.key) }}
          </a>
        }
      </nav>
    </header>
  `,
})
export class RecurrenceTabsComponent {
  protected readonly tabs = [
    { key: 'upcoming', route: '/recurrences/upcoming' },
    { key: 'rules', route: '/recurrences' },
  ];
}
