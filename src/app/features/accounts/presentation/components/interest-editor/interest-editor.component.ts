import { AfterViewInit, Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { BILLED_INTEREST_DECIMALS, isValidBilledInterest } from '../../../domain/card-statement';

let nextId = 0;

/**
 * Campo para escribir el interés que facturó el banco: el de una cuota o el total del extracto.
 * Admite 0 («el banco no cobró interés») y hasta 3 decimales. Recibe el foco al abrirse; Escape lo cierra.
 * El error del backend llega en `error` y se muestra junto al campo.
 */
@Component({
  selector: 'app-interest-editor',
  imports: [ReactiveFormsModule, TranslocoDirective, MoneyInputDirective],
  host: { class: 'block' },
  template: `
    <form
      *transloco="let t"
      data-testid="interest-editor"
      class="flex flex-col gap-2"
      novalidate
      (submit)="submit($event)"
      (keydown.escape)="cancelled.emit()"
    >
      <label [for]="inputId" class="text-[13px] font-bold">{{ label() }}</label>
      <div class="flex flex-wrap items-start gap-2">
        <input
          #field
          appMoneyInput
          data-testid="interest-editor-input"
          class="min-h-11 w-full max-w-[220px] rounded-lg border border-ig-border bg-ig-surface px-3 text-[14px] tabular-nums text-ig-text focus-visible:outline-2 focus-visible:outline-ig-accent focus-visible:outline-offset-2"
          inputmode="decimal"
          autocomplete="off"
          [id]="inputId"
          [maxDecimals]="decimals"
          [formControl]="amount"
          [attr.aria-describedby]="hintId + (shownError() ? ' ' + errorId : '')"
          [attr.aria-invalid]="!!shownError()"
        />
        <button
          data-testid="interest-editor-save"
          class="inline-flex min-h-11 items-center justify-center rounded-lg border border-ig-accent bg-ig-accent px-4 text-[14px] font-bold text-ig-on-accent focus-visible:outline-2 focus-visible:outline-ig-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          type="submit"
          [disabled]="busy()"
        >
          {{ busy() ? t('accounts.statement.interest.saving') : t('accounts.statement.interest.save') }}
        </button>
        <button
          data-testid="interest-editor-cancel"
          class="inline-flex min-h-11 items-center justify-center rounded-lg border border-ig-border bg-transparent px-4 text-[14px] font-bold text-ig-text hover:bg-ig-surface-raised focus-visible:outline-2 focus-visible:outline-ig-accent focus-visible:outline-offset-2"
          type="button"
          [disabled]="busy()"
          (click)="cancelled.emit()"
        >
          {{ t('accounts.statement.interest.cancel') }}
        </button>
      </div>
      <p [id]="hintId" class="m-0 text-[12px] text-ig-muted">{{ t('accounts.statement.interest.zeroHint') }}</p>
      @if (shownError(); as message) {
        <p [id]="errorId" data-testid="interest-editor-error" class="m-0 text-[13px] text-ig-danger" role="alert">
          {{ message === 'invalid' ? t('accounts.statement.interest.invalid') : message }}
        </p>
      }
    </form>
  `,
})
export class InterestEditorComponent implements AfterViewInit {
  /** Rótulo del campo, por ejemplo «Interés facturado de Televisor, cuota 2». */
  readonly label = input.required<string>();
  /** Valor con que se abre: el facturado si ya hay uno; vacío si no. */
  readonly initial = input<number | null>(null);
  readonly busy = input(false);
  /** Error del backend, ya traducido. */
  readonly error = input<string | null>(null);

  readonly saved = output<number>();
  readonly cancelled = output<void>();

  protected readonly decimals = BILLED_INTEREST_DECIMALS;
  protected readonly amount = new FormControl<string>('', { nonNullable: true });
  protected readonly inputId = `interest-editor-${++nextId}`;
  protected readonly hintId = `${this.inputId}-hint`;
  protected readonly errorId = `${this.inputId}-error`;
  /** Error de validación local; el del backend tiene prioridad. */
  private readonly localError = signal(false);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  protected shownError(): string | null {
    return this.error() ?? (this.localError() ? 'invalid' : null);
  }

  ngAfterViewInit(): void {
    const initial = this.initial();
    this.amount.setValue(initial === null ? '' : String(initial));
    this.field().nativeElement.focus();
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const text = this.amount.value.trim();
    const value = text === '' ? null : Number(text);

    if (!isValidBilledInterest(value)) {
      this.localError.set(true);
      this.field().nativeElement.focus();
      return;
    }

    this.localError.set(false);
    this.saved.emit(value);
  }
}
