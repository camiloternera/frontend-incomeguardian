import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { finalize } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { dayPattern } from '@shared/dates/date-patterns';
import { moneyDigits } from '@shared/money/money-format';
import { MoneyPipe } from '@shared/money/money.pipe';
import { ConfirmBankScheduleUseCase, GetScheduleHistoryUseCase } from '../../../application/card-financing-use-cases';
import { AccountError } from '../../../domain/account-error';
import { CONFIRMED_INSTALLMENTS_MAX, ScheduleHistory, parseWholeNumber } from '../../../domain/card-financing';

/**
 * Abonos y cambios de cronograma de una compra financiada. Con un cronograma provisional (abono «pendiente del
 * cronograma del banco») ofrece confirmar cuántas cuotas informó el banco.
 */
@Component({
  selector: 'app-schedule-history',
  imports: [ReactiveFormsModule, TranslocoDirective, MoneyPipe, DatePipe],
  host: { class: 'block' },
  template: `
    <section *transloco="let t" data-testid="schedule-history" class="flex flex-col gap-3" [attr.aria-label]="t('accounts.financing.history.title')">
      @switch (status()) {
        @case ('loading') {
          <p class="m-0 text-[13px] text-ig-muted" role="status">{{ t('accounts.financing.history.loading') }}</p>
        }
        @case ('error') {
          <p data-testid="schedule-history-error" class="m-0 text-[13px]" role="alert">{{ error() }}</p>
        }
        @default {
          @if (history(); as h) {
            @if (h.scheduleStatus === 'pendingBankConfirmation') {
              <form
                data-testid="confirm-bank-schedule"
                class="flex flex-col gap-2 rounded-lg border border-ig-warning px-3 py-3"
                novalidate
                (submit)="$event.preventDefault(); confirm()"
              >
                <p class="m-0 text-[13px]">{{ t('accounts.financing.history.pendingNote') }}</p>
                <label class="text-[13px] font-bold" [for]="inputId">{{ t('accounts.financing.history.bankInstallments') }}</label>
                <div class="flex flex-wrap items-start gap-2">
                  <input
                    [id]="inputId"
                    data-testid="bank-installments"
                    class="min-h-11 w-[120px] rounded-lg border border-ig-border bg-ig-canvas px-3 text-[14px] tabular-nums text-ig-text focus-visible:outline-2 focus-visible:outline-ig-accent focus-visible:outline-offset-2"
                    inputmode="numeric"
                    autocomplete="off"
                    [formControl]="installments"
                    [attr.aria-invalid]="!!confirmError()"
                  />
                  <button
                    data-testid="bank-schedule-confirm"
                    type="submit"
                    class="inline-flex min-h-11 items-center justify-center rounded-lg border border-ig-accent bg-ig-accent px-4 text-[14px] font-bold text-ig-on-accent focus-visible:outline-2 focus-visible:outline-ig-accent focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                    [disabled]="busy()"
                  >
                    {{ busy() ? t('accounts.financing.saving') : t('accounts.financing.history.confirmBank') }}
                  </button>
                </div>
                @if (confirmError(); as message) {
                  <p data-testid="bank-schedule-error" class="m-0 text-[13px] text-ig-danger" role="alert">{{ message }}</p>
                }
              </form>
            }

            @if (h.prepayments.length) {
              <ul class="m-0 flex list-none flex-col gap-2 p-0" data-testid="prepayment-records">
                @for (item of h.prepayments; track item.id) {
                  <li class="flex flex-col gap-1 border-b border-ig-border pb-2 text-[13px] last:border-b-0">
                    <span class="font-bold">
                      {{ t('accounts.financing.prepay.kinds.' + item.kind) }}
                      · {{ item.appliedOn | date: day() : 'UTC' : locale() }}
                    </span>
                    <span class="text-ig-muted">
                      @if (item.kind === 'principal') {
                        {{ item.amount | money: currency() : moneyDigits(currency(), item.amount) : locale() }}
                        @if (item.strategy) {
                          · {{ t('accounts.financing.prepay.strategies.' + item.strategy) }}
                        }
                      } @else {
                        {{ t('accounts.financing.history.prepaidInstallments', { count: item.prepaidInstallments ?? 0 }) }}
                      }
                    </span>
                    <span class="tabular-nums text-ig-muted">
                      {{
                        t('accounts.financing.history.change', {
                          principalBefore: (item.principalBefore | money: currency() : moneyDigits(currency(), item.principalBefore) : locale()),
                          principalAfter: (item.principalAfter | money: currency() : moneyDigits(currency(), item.principalAfter) : locale()),
                          before: item.installmentsBefore,
                          after: item.installmentsAfter
                        })
                      }}
                    </span>
                  </li>
                }
              </ul>
            }

            @if (h.revisions.length) {
              <ul class="m-0 flex list-none flex-col gap-1 p-0 text-[12px] text-ig-muted" data-testid="schedule-revisions">
                @for (revision of h.revisions; track revision.id) {
                  <li>
                    {{ revision.createdAt | date: day() : undefined : locale() }} ·
                    {{ t('accounts.financing.history.reasons.' + revision.reason) }}
                    @if (revision.previousInstallments !== null && revision.newInstallments !== null) {
                      · {{ t('accounts.financing.history.revisionCount', { before: revision.previousInstallments, after: revision.newInstallments }) }}
                    }
                  </li>
                }
              </ul>
            }

            @if (!h.prepayments.length && !h.revisions.length) {
              <p data-testid="schedule-history-empty" class="m-0 text-[13px] text-ig-muted">{{ t('accounts.financing.history.empty') }}</p>
            }
          }
        }
      }
    </section>
  `,
})
export class ScheduleHistoryComponent implements OnInit {
  private readonly getHistory = inject(GetScheduleHistoryUseCase);
  private readonly confirmSchedule = inject(ConfirmBankScheduleUseCase);
  private readonly transloco = inject(TranslocoService);

  readonly accountId = input.required<number>();
  readonly transactionId = input.required<number>();
  readonly currency = input.required<string>();

  /** El cronograma del banco quedó confirmado: la financiación de la tarjeta cambió. */
  readonly confirmed = output<ScheduleHistory>();

  protected readonly locale = inject(LanguageService).language;
  protected readonly day = computed(() => dayPattern(this.locale()));
  protected readonly moneyDigits = moneyDigits;
  protected readonly inputId = `bank-installments-${Math.random().toString(36).slice(2, 8)}`;
  protected readonly installments = new FormControl('', { nonNullable: true });

  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly error = signal('');
  protected readonly history = signal<ScheduleHistory | null>(null);
  protected readonly busy = signal(false);
  protected readonly confirmError = signal<string | null>(null);

  ngOnInit(): void {
    this.getHistory.execute(this.accountId(), this.transactionId()).subscribe({
      next: (history) => {
        this.history.set(history);
        this.status.set('ready');
      },
      error: (error: unknown) => {
        this.error.set(this.messageOf(error));
        this.status.set('error');
      },
    });
  }

  protected confirm(): void {
    const count = parseWholeNumber(this.installments.value, 1, CONFIRMED_INSTALLMENTS_MAX);

    if (count === null) {
      this.confirmError.set(this.transloco.translate('accounts.financing.history.invalidInstallments', { max: CONFIRMED_INSTALLMENTS_MAX }));
      return;
    }

    if (this.busy()) {
      return;
    }

    this.busy.set(true);
    this.confirmError.set(null);
    this.confirmSchedule
      .execute(this.accountId(), this.transactionId(), count)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: (history) => {
          this.history.set(history);
          this.confirmed.emit(history);
        },
        error: (error: unknown) => this.confirmError.set(this.messageOf(error)),
      });
  }

  private messageOf(error: unknown): string {
    return error instanceof AccountError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}
