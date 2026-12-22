import { Component, computed, inject, input, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { finalize } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { CreateTransactionUseCase } from '../../../application/transaction-use-cases';
import { TransactionError } from '../../../domain/transaction-error';
import { formatMoney } from '../../money-format';
import { TransactionWorkspace } from '../../transaction-workspace';
import { UnconfirmedSubmissions } from '../../unconfirmed-submissions';

/**
 * Aviso de un registro que se envió y no obtuvo respuesta. «Terminar el registro» repite el mismo envío con su clave: si
 * ya había quedado guardado, el backend devuelve ese movimiento en vez de crear otro.
 */
@Component({
  selector: 'app-unconfirmed-submission',
  imports: [TranslocoDirective],
  templateUrl: './unconfirmed-submission.component.html',
  host: { class: 'block empty:hidden' },
})
export class UnconfirmedSubmissionComponent {
  private readonly createTransaction = inject(CreateTransactionUseCase);
  private readonly submissions = inject(UnconfirmedSubmissions);
  private readonly workspace = inject(TransactionWorkspace, { optional: true });
  private readonly transloco = inject(TranslocoService);
  private readonly locale = inject(LanguageService).language;

  /** Clave del formulario abierto: su propio reintento ya se ofrece allí. */
  readonly exceptKey = input<string | null>(null);

  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly item = computed(
    () => this.submissions.mine().find((submission) => submission.key !== this.exceptKey()) ?? null,
  );
  protected readonly amount = computed(() => {
    const item = this.item();

    return item ? formatMoney(item.draft.amount, item.currency, this.locale()) : '';
  });

  protected finish(): void {
    const item = this.item();

    if (!item || this.busy()) {
      return;
    }

    this.busy.set(true);
    this.error.set('');
    this.createTransaction
      .execute(item.draft, item.key)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: (transaction) => {
          this.submissions.finish(item.key);
          this.workspace?.saved(transaction);
        },
        error: (error: unknown) => {
          const unknown = error instanceof TransactionError && error.outcomeUnknown;
          this.error.set(
            unknown
              ? this.transloco.translate('transactions.unconfirmed.stillUnknown')
              : error instanceof TransactionError
                ? error.message
                : this.transloco.translate(GENERIC_ERROR_KEY),
          );
        },
      });
  }

  protected dismiss(): void {
    const item = this.item();

    if (item) {
      this.error.set('');
      this.submissions.finish(item.key);
    }
  }
}
