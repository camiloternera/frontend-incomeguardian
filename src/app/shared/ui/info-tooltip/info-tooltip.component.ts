import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';

let nextId = 0;

/** Margen mínimo entre la burbuja y el borde de la pantalla, en píxeles. */
const VIEWPORT_MARGIN = 16;
/** Ancho máximo de la burbuja, en píxeles. */
const MAX_WIDTH = 288;
/** Separación entre el botón y la burbuja, en píxeles. */
const GAP = 8;

/** Posición calculada de la burbuja; `fixed` para que ningún contenedor con `overflow` la recorte. */
interface Placement {
  left: number;
  width: number;
  top: number | null;
  bottom: number | null;
}

/**
 * Ícono de información con una explicación breve. Se abre al pasar el mouse, al enfocarlo con el teclado y con un
 * toque en pantallas táctiles (un segundo toque la cierra). Escape o un clic fuera la cierran. La burbuja se ubica
 * dentro de la pantalla: debajo del ícono si hay espacio y encima si no.
 *
 * El texto también queda enlazado con `aria-describedby`, así que el lector de pantalla lo lee aunque esté oculto.
 */
@Component({
  selector: 'app-info-tooltip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'relative inline-flex align-middle',
    '(mouseenter)': 'onPointerEnter()',
    '(mouseleave)': 'onPointerLeave()',
  },
  template: `
    <button
      #trigger
      type="button"
      data-testid="info-tooltip-trigger"
      class="inline-grid size-6 place-items-center rounded-full text-ig-muted hover:text-ig-text focus-visible:text-ig-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ig-accent"
      [attr.aria-label]="label()"
      [attr.aria-describedby]="panelId"
      [attr.aria-expanded]="open()"
      (focus)="show(false)"
      (blur)="onBlur()"
      (click)="onClick($event)"
      (keydown.escape)="onEscape($event)"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M12 16v-4" />
        <path d="M12 8h.01" />
      </svg>
    </button>
    <span
      role="tooltip"
      data-testid="info-tooltip-panel"
      class="fixed z-50 whitespace-normal break-words rounded-lg border border-ig-border bg-ig-surface-raised px-4 py-3 text-left text-[13px] font-normal normal-case leading-relaxed tracking-normal text-ig-text shadow-lg"
      [id]="panelId"
      [hidden]="!open()"
      [style.left.px]="placement()?.left"
      [style.width.px]="placement()?.width"
      [style.top.px]="placement()?.top"
      [style.bottom.px]="placement()?.bottom"
      >{{ text() }}</span
    >
  `,
})
export class InfoTooltipComponent {
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** La explicación, ya traducida. */
  readonly text = input.required<string>();
  /** Nombre accesible del botón, por ejemplo «Qué significa Ingresos». */
  readonly label = input.required<string>();

  protected readonly panelId = `app-info-tooltip-${nextId++}`;
  protected readonly open = signal(false);
  protected readonly placement = signal<Placement | null>(null);

  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  /** Abierta por un clic o un toque: no se cierra al salir el mouse ni al perder el foco por ese mismo toque. */
  private pinned = false;

  private readonly onDocumentPointer = (event: Event): void => {
    if (!this.host.nativeElement.contains(event.target as Node)) {
      this.hide();
    }
  };

  private readonly onDocumentKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      this.hide();
    }
  };

  private readonly onViewportChange = (): void => this.hide();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.unlisten());
  }

  protected onPointerEnter(): void {
    this.show(false);
  }

  protected onPointerLeave(): void {
    if (!this.pinned) {
      this.hide();
    }
  }

  protected onBlur(): void {
    if (!this.pinned) {
      this.hide();
    }
  }

  /** Un toque fija la burbuja abierta; si ya estaba fija, la cierra. */
  protected onClick(event: MouseEvent): void {
    event.stopPropagation();

    if (this.open() && this.pinned) {
      this.hide();
      return;
    }

    this.show(true);
  }

  protected onEscape(event: Event): void {
    if (this.open()) {
      event.stopPropagation();
      this.hide();
    }
  }

  /** Abre la burbuja y la ubica dentro de la pantalla. */
  show(pinned: boolean): void {
    this.pinned = this.pinned || pinned;

    if (this.open()) {
      return;
    }

    this.placement.set(this.place());
    this.open.set(true);
    this.listen();
  }

  hide(): void {
    this.pinned = false;

    if (!this.open()) {
      return;
    }

    this.open.set(false);
    this.unlisten();
  }

  private place(): Placement {
    const view = this.document.defaultView;
    const viewportWidth = view?.innerWidth ?? 0;
    const viewportHeight = view?.innerHeight ?? 0;
    const rect = this.trigger().nativeElement.getBoundingClientRect();
    const width = Math.max(0, Math.min(MAX_WIDTH, viewportWidth - VIEWPORT_MARGIN * 2));
    const centered = rect.left + rect.width / 2 - width / 2;
    const left = Math.min(Math.max(centered, VIEWPORT_MARGIN), Math.max(VIEWPORT_MARGIN, viewportWidth - VIEWPORT_MARGIN - width));
    // Debajo si cabe una burbuja de tamaño razonable; si no, encima.
    const below = viewportHeight - rect.bottom >= 160 || rect.top < viewportHeight / 2;

    return below
      ? { left, width, top: rect.bottom + GAP, bottom: null }
      : { left, width, top: null, bottom: viewportHeight - rect.top + GAP };
  }

  private listen(): void {
    this.document.addEventListener('pointerdown', this.onDocumentPointer, true);
    this.document.addEventListener('keydown', this.onDocumentKey);
    this.document.defaultView?.addEventListener('resize', this.onViewportChange);
    this.document.defaultView?.addEventListener('scroll', this.onViewportChange, true);
  }

  private unlisten(): void {
    this.document.removeEventListener('pointerdown', this.onDocumentPointer, true);
    this.document.removeEventListener('keydown', this.onDocumentKey);
    this.document.defaultView?.removeEventListener('resize', this.onViewportChange);
    this.document.defaultView?.removeEventListener('scroll', this.onViewportChange, true);
  }
}
