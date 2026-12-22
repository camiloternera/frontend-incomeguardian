import { Component, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { finalize, startWith, switchMap, catchError, of, map } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { DeleteStoredDraftUseCase, ListStoredDraftsUseCase } from '../../../application/transaction-use-cases';
import { StoredDraft, TransactionAccountOption, TransactionPrefill, dayOf } from '../../../domain/transaction';
import { TransactionError } from '../../../domain/transaction-error';
import { PREFILL_STATE_KEY } from '../../idempotency-key';
import { formatMoney } from '../../money-format';
import { TransactionWorkspace } from '../../transaction-workspace';

/** Estado de la lista de borradores. */
type DraftsState = { status: 'loading' } | { status: 'ready'; drafts: StoredDraft[] } | { status: 'error' };

/**
 * Borradores pendientes del usuario. «Completar» abre el formulario completo con sus datos; al
 * guardarlo se confirma con las reglas normales. Se oculta si no hay ninguno.
 */
@Component({
  selector: 'app-stored-drafts',
  imports: [TranslocoDirective],
  templateUrl: './stored-drafts.component.html',
  host: { class: 'block' },
})
export class StoredDraftsComponent {
  private readonly listDrafts = inject(ListStoredDraftsUseCase);
  private readonly deleteDraft = inject(DeleteStoredDraftUseCase);
  private readonly workspace = inject(TransactionWorkspace);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  protected readonly locale = inject(LanguageService).language;

  /** Cuentas del usuario, para mostrar cada monto en la moneda de su cuenta. */
  readonly accounts = input<readonly TransactionAccountOption[]>([]);

  protected readonly state = signal<DraftsState>({ status: 'loading' });
  protected readonly removingId = signal<number | null>(null);
  protected readonly error = signal('');

  constructor() {
    // Se recargan con cada cambio del listado: guardar o confirmar un borrador avisa por ahí.
    this.workspace.changed$
      .pipe(
        startWith(undefined),
        switchMap(() =>
          this.listDrafts.execute().pipe(
            map((drafts): DraftsState => ({ status: 'ready', drafts })),
            catchError(() => of<DraftsState>({ status: 'error' })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.state.set(state));
  }

  protected name(draft: StoredDraft): string {
    return (
      draft.description ??
      this.transloco.translate('transactions.drafts.untitled', {
        type: this.transloco.translate(`transactions.types.${draft.type}`),
      })
    );
  }

  protected amount(draft: StoredDraft): string {
    const accountId = draft.type === 'income' ? draft.toAccountId : draft.fromAccountId;
    const currency = this.accounts().find((account) => account.id === accountId)?.currency ?? 'COP';

    return draft.amount === null
      ? this.transloco.translate('transactions.drafts.noAmount')
      : formatMoney(draft.amount, currency, this.locale());
  }

  /** Abre el formulario completo con los datos del borrador; al guardar se confirma. */
  protected complete(draft: StoredDraft): void {
    const prefill: TransactionPrefill = {
      type: draft.type,
      amount: draft.amount,
      fromAccountId: draft.fromAccountId,
      toAccountId: draft.toAccountId,
      categoryId: draft.categoryId,
      description: draft.description,
      installments: draft.installments,
      annualInterestRate: draft.annualInterestRate,
      advanceFee: draft.advanceFee,
      day: draft.date ? dayOf(draft.date) : null,
      draftId: draft.id,
    };

    void this.router.navigate(['/transactions', 'new', draft.type], {
      queryParamsHandling: 'preserve',
      state: { [PREFILL_STATE_KEY]: prefill },
      // Con el panel del mismo tipo ya abierto la dirección no cambia: se navega igual para pasarle este borrador.
      onSameUrlNavigation: 'reload',
    });
  }

  protected remove(draft: StoredDraft): void {
    if (this.removingId() !== null) {
      return;
    }

    this.error.set('');
    this.removingId.set(draft.id);
    this.deleteDraft
      .execute(draft.id)
      .pipe(finalize(() => this.removingId.set(null)))
      .subscribe({
        next: () =>
          this.state.update((state) =>
            state.status === 'ready' ? { status: 'ready', drafts: state.drafts.filter((item) => item.id !== draft.id) } : state,
          ),
        error: (error: unknown) =>
          this.error.set(error instanceof TransactionError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY)),
      });
  }
}
