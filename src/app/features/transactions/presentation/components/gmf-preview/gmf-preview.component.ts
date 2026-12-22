import { formatNumber } from '@angular/common';
import { Component, computed, effect, inject, input, model, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { catchError, distinctUntilChanged, of, startWith, switchMap, timer } from 'rxjs';
import { LanguageService } from '@core/i18n/language.service';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { parseAmount } from '@shared/money/amount-input';
import { GetGmfPreviewUseCase } from '../../../application/transaction-use-cases';
import {
  GMF_PREVIEW_CURRENCY,
  GMF_PREVIEW_OPERATIONS,
  GMF_PREVIEW_REASONS,
  GmfPreview,
  GmfPreviewRequest,
  gmfNeedsConfirmation,
} from '../../../domain/gmf-preview';
import { TransactionGmfChoice } from '../../../domain/transaction';
import { formatMoney } from '../../money-format';

/** Espera tras el último cambio del formulario antes de consultar el GMF. */
export const GMF_PREVIEW_DEBOUNCE_MS = 400;

/** Qué se hace con el GMF al guardar: nada (queda estimado), confirmarlo con su importe o marcar que no se cobró. */
export type GmfSaveMode = 'later' | 'confirmed' | 'notCharged';

/** Texto traducible: clave con parámetros, o el código tal cual si la app no lo conoce. */
interface Copy {
  key: string;
  params?: Record<string, unknown>;
  raw?: string;
}

const KNOWN_REASONS: readonly string[] = GMF_PREVIEW_REASONS;
const KNOWN_OPERATIONS: readonly string[] = GMF_PREVIEW_OPERATIONS;

/**
 * Aviso informativo del formulario de movimientos (fase 09): el GMF (4×1000) estimado del movimiento que se está
 * escribiendo, el débito total y el saldo antes y después, todo calculado por el backend. Si el GMF no se puede
 * estimar lo dice («información incompleta») y nunca lo muestra como cero. Ofrece confirmar al guardar el GMF que cobró
 * el banco (`choice`); por defecto queda estimado y pendiente de confirmar. Si la consulta falla, no muestra nada.
 */
@Component({
  selector: 'app-gmf-preview',
  imports: [TranslocoDirective, ReactiveFormsModule, MoneyInputDirective],
  templateUrl: './gmf-preview.component.html',
  host: { class: 'block empty:hidden' },
})
export class GmfPreviewComponent {
  private readonly getPreview = inject(GetGmfPreviewUseCase);
  private readonly locale = inject(LanguageService).language;

  /** Movimiento a evaluar; null si aún falta un dato válido. */
  readonly request = input<GmfPreviewRequest | null>(null);
  /** Confirmación del GMF que viajará con el movimiento; null = no se toca (queda estimado). */
  readonly choice = model<TransactionGmfChoice | null>(null);
  /** Prefijo de los `id` y `data-testid` (dos formularios pueden convivir en pantalla). */
  readonly idPrefix = input('gmf');

  /** Se eligió confirmar el cobro y el importe escrito no sirve: el formulario no debe guardar mientras tanto. */
  readonly invalid = model(false);

  protected readonly preview = signal<GmfPreview | null>(null);
  protected readonly mode = signal<GmfSaveMode>('later');
  protected readonly amountControl = new FormControl('', { nonNullable: true });
  private readonly amountText = toSignal(this.amountControl.valueChanges, { initialValue: '' });

  /** Solo se muestra si el movimiento es disposición de una cuenta sujeta al GMF. */
  protected readonly visible = computed(() => this.preview()?.applies === true);
  protected readonly canConfirm = computed(() => {
    const preview = this.preview();

    return preview !== null && gmfNeedsConfirmation(preview);
  });

  protected readonly amountInvalid = computed(() => {
    if (this.mode() !== 'confirmed') {
      return false;
    }

    const amount = parseAmount(this.amountText());

    return !(Number.isFinite(amount) && amount > 0);
  });

  protected readonly view = computed(() => {
    const preview = this.preview();

    if (!preview) {
      return null;
    }

    const locale = this.locale();
    const money = (amount: number | null) => (amount === null ? null : formatMoney(amount, GMF_PREVIEW_CURRENCY, locale));
    const rows: { key: string; label: Copy; value: string }[] = [];
    const add = (key: string, value: string | null) => {
      if (value !== null) {
        rows.push({ key, label: { key: `transactions.gmfPreview.rows.${key}` }, value });
      }
    };

    if (preview.status === 'unknown') {
      add('upperBound', money(preview.upperBound));
    } else {
      add('estimated', money(preview.estimatedGmf));
      add('taxable', money(preview.taxableAmount));
    }
    if (preview.coveredByExemption > 0) {
      add('covered', money(preview.coveredByExemption));
    }
    add('remainingAfter', money(preview.remainingAfter));
    add('totalDebit', money(preview.totalDebit));
    add('balanceBefore', money(preview.balanceBefore));
    add('balanceAfter', money(preview.balanceAfter));

    const operation: Copy = KNOWN_OPERATIONS.includes(preview.operation)
      ? { key: `transactions.gmfPreview.operations.${preview.operation}` }
      : { key: '', raw: preview.operation };

    return {
      status: preview.status,
      summary: {
        key: `transactions.gmfPreview.status.${preview.status}`,
        params: { amount: money(preview.estimatedGmf), rate: preview.rate === null ? '' : formatNumber(preview.rate * 1000, locale, '1.0-2') },
      } as Copy,
      operation,
      rows,
      reasons: preview.reasons.map<Copy>((reason) =>
        KNOWN_REASONS.includes(reason) ? { key: `transactions.gmfPreview.reasons.${reason}` } : { key: '', raw: reason },
      ),
    };
  });

  constructor() {
    toObservable(this.request)
      .pipe(
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        switchMap((request) =>
          request === null
            ? of<GmfPreview | null>(null)
            : timer(GMF_PREVIEW_DEBOUNCE_MS).pipe(
                switchMap(() =>
                  // Degradación silenciosa: si la consulta falla, el aviso no aparece.
                  this.getPreview.execute(request).pipe(catchError(() => of<GmfPreview | null>(null))),
                ),
                // Invalida inmediatamente la vista previa y la elección del request anterior.
                startWith<GmfPreview | null>(null),
              ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((preview) => {
        this.preview.set(preview);
        // Sin estimación (formulario vacío o tras guardar) la elección vuelve a «después».
        if (preview === null) {
          this.mode.set('later');
        }
        // El importe sugerido es el estimado; quien confirma lo corrige con el valor del extracto.
        if (preview?.estimatedGmf != null && this.mode() !== 'confirmed') {
          this.amountControl.setValue(String(preview.estimatedGmf));
        }
      });

    // La elección sale como `choice`; si el movimiento deja de causar GMF, se olvida.
    effect(() => {
      const mode = this.mode();
      const amount = parseAmount(this.amountText());
      const confirmable = this.canConfirm();
      let next: TransactionGmfChoice | null = null;

      if (confirmable && mode === 'notCharged') {
        next = { status: 'notCharged', amount: null };
      } else if (confirmable && mode === 'confirmed' && Number.isFinite(amount) && amount > 0) {
        next = { status: 'confirmed', amount };
      }

      const invalid = confirmable && this.amountInvalid();

      untracked(() => {
        this.invalid.set(invalid);

        if (JSON.stringify(next) !== JSON.stringify(this.choice())) {
          this.choice.set(next);
        }
      });
    });
  }

  protected setMode(mode: GmfSaveMode): void {
    this.mode.set(mode);
  }
}
