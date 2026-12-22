import { formatDate } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Observable, finalize } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { dayPattern } from '@shared/dates/date-patterns';
import { formatMoney } from '@shared/money/money-format';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import { InfoTooltipComponent } from '@shared/ui/info-tooltip/info-tooltip.component';
import {
  CompleteReconciliationUseCase,
  CreateReconciliationUseCase,
  DiscardReconciliationUseCase,
  GetReconciliationUseCase,
  ListReconciliationsUseCase,
} from '../../../application/reconciliation-use-cases';
import { AccountError } from '../../../domain/account-error';
import { todayInColombia } from '../../../domain/card-financing';
import { RECONCILIATION_NOTE_MAX_LENGTH, Reconciliation } from '../../../domain/reconciliation';

/**
 * Conciliación manual de una cuenta que no es tarjeta (fase 10): la persona registra el saldo real del banco y la app
 * muestra el calculado, la diferencia (real − calculado) y el intervalo revisado. Nunca ajusta el saldo: la diferencia
 * se resuelve registrando o corrigiendo movimientos y «Recalcular» vuelve a pedir el cálculo. Solo se completa sin
 * diferencia; descartar no es completar. El saldo observado original se muestra siempre.
 */
@Component({
  selector: 'app-reconciliation-panel',
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    DatePickerComponent,
    InfoTooltipComponent,
    MoneyInputDirective,
  ],
  templateUrl: './reconciliation-panel.component.html',
  host: { class: 'block' },
})
export class ReconciliationPanelComponent {
  private readonly listReconciliations = inject(ListReconciliationsUseCase);
  private readonly getReconciliation = inject(GetReconciliationUseCase);
  private readonly createReconciliation = inject(CreateReconciliationUseCase);
  private readonly completeReconciliation = inject(CompleteReconciliationUseCase);
  private readonly discardReconciliation = inject(DiscardReconciliationUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly accountId = input.required<number>();
  readonly currency = input.required<string>();
  /** Una cuenta inactiva se consulta pero no se concilia. */
  readonly readonly = input(false);

  protected readonly locale = inject(LanguageService).language;
  protected readonly today = todayInColombia();
  protected readonly noteMax = RECONCILIATION_NOTE_MAX_LENGTH;

  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly items = signal<Reconciliation[]>([]);
  protected readonly creating = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly notice = signal('');
  protected readonly submitted = signal(false);

  protected readonly form = this.fb.group({
    observedBalance: [''],
    referenceDate: [''],
    note: [''],
  });
  /** Nota de cierre de cada conciliación abierta, por id. */
  protected readonly resolutions = signal<Record<number, string>>({});

  /** Las abiertas se trabajan (puede haber una por fecha); el resto es historial. */
  protected readonly open = computed(() => this.items().filter((item) => item.status === 'open'));
  protected readonly history = computed(() =>
    this.items().filter((item) => item.status !== 'open'),
  );

  constructor() {
    effect(() => {
      const id = this.accountId();
      untracked(() => this.load(id));
    });
  }

  protected load(id = this.accountId()): void {
    this.status.set('loading');
    this.listReconciliations.execute(id).subscribe({
      next: (items) => {
        this.items.set(items);
        this.status.set('ready');
      },
      error: () => this.status.set('error'),
    });
  }

  protected openForm(): void {
    this.form.reset({ observedBalance: '', referenceDate: this.today, note: '' });
    this.submitted.set(false);
    this.error.set(null);
    this.creating.set(true);
  }

  protected amountMissing(): boolean {
    return this.submitted() && this.form.controls.observedBalance.value === '';
  }

  protected submit(): void {
    this.submitted.set(true);
    const value = this.form.getRawValue();

    if (value.observedBalance === '') {
      return;
    }

    this.run(
      this.createReconciliation.execute({
        accountId: this.accountId(),
        referenceDate: value.referenceDate || null,
        observedBalance: Number(value.observedBalance),
        note: value.note,
      }),
      (created) => {
        this.creating.set(false);
        this.replace(created, true);
        this.notice.set(this.transloco.translate('accounts.reconciliation.created'));
      },
    );
  }

  /** Vuelve a pedir la conciliación: el backend recalcula con los movimientos registrados o corregidos. */
  protected recalculate(item: Reconciliation): void {
    this.run(this.getReconciliation.execute(item.id), (updated) => {
      this.replace(updated);
      this.notice.set(this.transloco.translate('accounts.reconciliation.recalculated'));
    });
  }

  protected complete(item: Reconciliation): void {
    this.run(this.completeReconciliation.execute(item.id, this.resolutionOf(item)), (updated) => {
      this.replace(updated);
      this.notice.set(this.transloco.translate('accounts.reconciliation.completed'));
    });
  }

  protected discard(item: Reconciliation): void {
    this.run(this.discardReconciliation.execute(item.id, this.resolutionOf(item)), (updated) => {
      this.replace(updated);
      this.notice.set(this.transloco.translate('accounts.reconciliation.discarded'));
    });
  }

  protected resolutionOf(item: Reconciliation): string {
    return this.resolutions()[item.id] ?? '';
  }

  protected setResolution(item: Reconciliation, value: string): void {
    this.resolutions.update((notes) => ({ ...notes, [item.id]: value }));
  }

  protected money(value: number): string {
    return formatMoney(value, this.currency(), this.locale()).replace(/^-/, '−');
  }

  protected day(value: string): string {
    return formatDate(`${value}T00:00:00`, dayPattern(this.locale()), this.locale());
  }

  /** Cómo se lee la diferencia: el banco muestra más, menos o lo mismo que la app. */
  protected differenceKey(value: number): string {
    return value === 0
      ? 'accounts.reconciliation.matches'
      : value > 0
        ? 'accounts.reconciliation.bankHasMore'
        : 'accounts.reconciliation.bankHasLess';
  }

  protected abs(value: number): number {
    return Math.abs(value);
  }

  private replace(updated: Reconciliation, prepend = false): void {
    this.items.update((items) =>
      prepend
        ? [updated, ...items.filter((item) => item.id !== updated.id)]
        : items.map((item) => (item.id === updated.id ? updated : item)),
    );
  }

  private run<T>(request: Observable<T>, done: (value: T) => void): void {
    if (this.busy()) {
      return;
    }

    this.busy.set(true);
    this.error.set(null);
    request.pipe(finalize(() => this.busy.set(false))).subscribe({
      next: done,
      error: (error: unknown) =>
        this.error.set(
          error instanceof AccountError
            ? error.message
            : this.transloco.translate(GENERIC_ERROR_KEY),
        ),
    });
  }
}
