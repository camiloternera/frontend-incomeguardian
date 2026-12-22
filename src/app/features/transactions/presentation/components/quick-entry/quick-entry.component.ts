import { Component, ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LucideSparkles, LucideX } from '@lucide/angular';
import { catchError, debounceTime, distinctUntilChanged, finalize, map, of, switchMap } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { MoneyInputDirective } from '@shared/money/money-input.directive';
import { SelectComponent, SelectOption } from '@shared/ui/select/select.component';
import {
  CreateTransactionUseCase,
  GetLastAccountsUseCase,
  ListTransactionAccountOptionsUseCase,
  ListTransactionCategoryOptionsUseCase,
  SaveStoredDraftUseCase,
  SuggestCategoryUseCase,
  normalizeDescription,
} from '../../../application/transaction-use-cases';
import {
  CategorySuggestion,
  INSTALLMENT_CHOICES,
  LastAccounts,
  ROUTE_CATEGORY_CODES,
  StoredDraftInput,
  TRANSACTION_AMOUNT_MAX_DECIMALS,
  TRANSACTION_AMOUNT_MAX_INTEGER_DIGITS,
  TRANSACTION_DESCRIPTION_MAX_LENGTH,
  TRANSACTION_TIME_ZONE,
  Transaction,
  TransactionAccountOption,
  TransactionCategoryOption,
  TransactionDraft,
  TransactionGmfChoice,
  TransactionPrefill,
  categoryAppliesTo,
  isUsableAccount,
  suggestedAccountId,
} from '../../../domain/transaction';
import { TransactionError, TransactionErrorCode } from '../../../domain/transaction-error';
import { PREFILL_STATE_KEY, newIdempotencyKey } from '../../idempotency-key';
import { currencySymbol, formatMoney } from '../../money-format';
import { TransactionWorkspace } from '../../transaction-workspace';
import { UnconfirmedSubmissions } from '../../unconfirmed-submissions';
import { amountValidator, parseAmount } from '../../validators/amount.validator';
import { LowAmountImpactRequest } from '../../../domain/low-amount-impact';
import { LowAmountImpactComponent } from '../low-amount-impact/low-amount-impact.component';
import { GmfPreviewComponent } from '../gmf-preview/gmf-preview.component';
import { UnconfirmedSubmissionComponent } from '../unconfirmed-submission/unconfirmed-submission.component';
import { GmfPreviewRequest } from '../../../domain/gmf-preview';

/** Tipos que admite el registro rápido; una transferencia se registra con «Más opciones». */
export type QuickType = 'expense' | 'income';

const QUICK_TYPES: readonly QuickType[] = ['expense', 'income'];

/** Lo que se acaba de guardar, para confirmarlo y ofrecer registrar otro. */
type Saved = { kind: 'transaction'; transaction: Transaction; account: string; currency: string } | { kind: 'draft' };

/** Espera antes de pedir la sugerencia de categoría mientras se escribe la descripción. */
export const SUGGESTION_DEBOUNCE_MS = 400;

/**
 * Registro rápido de un gasto o ingreso: monto, cuenta y, si se quiere, descripción y categoría. La
 * fecha es hoy en Colombia. Usa los mismos casos de uso que el formulario completo y, para lo demás
 * (otra fecha, transferencias, tasa), «Más opciones» abre ese formulario con lo ya escrito.
 */
@Component({
  selector: 'app-quick-entry',
  imports: [ReactiveFormsModule, TranslocoDirective, SelectComponent, MoneyInputDirective, LucideX, LucideSparkles, LowAmountImpactComponent, GmfPreviewComponent, UnconfirmedSubmissionComponent],
  templateUrl: './quick-entry.component.html',
  host: { class: 'block' },
})
export class QuickEntryComponent {
  private readonly createTransaction = inject(CreateTransactionUseCase);
  private readonly saveDraft = inject(SaveStoredDraftUseCase);
  private readonly listAccounts = inject(ListTransactionAccountOptionsUseCase);
  private readonly listCategories = inject(ListTransactionCategoryOptionsUseCase);
  private readonly getLastAccounts = inject(GetLastAccountsUseCase);
  private readonly suggestCategory = inject(SuggestCategoryUseCase);
  private readonly workspace = inject(TransactionWorkspace, { optional: true });
  private readonly submissions = inject(UnconfirmedSubmissions);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly formBuilder = inject(NonNullableFormBuilder);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly amountInput = viewChild<ElementRef<HTMLInputElement>>('amountInput');

  protected readonly locale = inject(LanguageService).language;
  protected readonly types = QUICK_TYPES;
  protected readonly installmentChoices = INSTALLMENT_CHOICES;
  protected readonly descriptionMax = TRANSACTION_DESCRIPTION_MAX_LENGTH;
  protected readonly amountParams = {
    decimals: TRANSACTION_AMOUNT_MAX_DECIMALS,
    digits: TRANSACTION_AMOUNT_MAX_INTEGER_DIGITS,
  };

  protected readonly type = signal<QuickType>('expense');
  protected readonly isSubmitting = signal(false);
  protected readonly isSavingDraft = signal(false);
  protected readonly busy = computed(() => this.isSubmitting() || this.isSavingDraft());
  protected readonly formError = signal('');
  protected readonly saved = signal<Saved | null>(null);

  protected readonly accountsStatus = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly accounts = signal<TransactionAccountOption[]>([]);
  private readonly categoryOptions = signal<TransactionCategoryOption[]>([]);
  private readonly lastAccounts = signal<LastAccounts | null>(null);
  /** Si la última cuenta usada en este tipo ya no está disponible y hay que elegir otra. */
  protected readonly lastAccountUnavailable = signal(false);

  protected readonly suggestion = signal<CategorySuggestion | null>(null);
  /** Descripciones (normalizadas) cuya sugerencia se descartó: no se vuelve a ofrecer. */
  private readonly dismissed = signal<ReadonlySet<string>>(new Set());

  /**
   * Clave de idempotencia del movimiento que se está registrando: se repite en los reintentos y se
   * cambia al guardarlo, así dos compras iguales y legítimas no se confunden con un reintento.
   */
  protected readonly idempotencyKey = signal(newIdempotencyKey());
  /**
   * Fecha del envío que quedó sin respuesta: su reintento la conserva aunque pase la medianoche. null si no hay ninguno.
   */
  private unansweredDate: string | null = null;

  protected readonly form = this.formBuilder.group({
    amount: ['', amountValidator],
    accountId: this.formBuilder.control<number | null>(null),
    description: [''],
    categoryId: this.formBuilder.control<number | null>(null),
    installments: this.formBuilder.control(1),
  });

  /** Se pidió confirmar que la compra a cuotas se registra sin intereses. */
  private readonly askingNoInterest = signal(false);
  /** La persona confirmó «Registrar sin intereses» para estas cuotas. */
  private readonly noInterestConfirmed = signal(false);

  private readonly value = toSignal(this.form.valueChanges.pipe(map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  private readonly usableAccounts = computed(() => this.accounts().filter(isUsableAccount));

  protected readonly accountOptions = computed<SelectOption<number>[]>(() =>
    this.usableAccounts().map((account) => ({
      value: account.id,
      label: `${account.name} · ${account.currency}`,
    })),
  );

  protected readonly categoryChoices = computed<SelectOption<number>[]>(() =>
    this.categoryOptions()
      .filter(
        (category) =>
          category.isActive &&
          categoryAppliesTo(category, this.type()) &&
          !(category.code !== null && ROUTE_CATEGORY_CODES.includes(category.code)),
      )
      .map((category) => ({ value: category.id, label: category.name })),
  );

  protected readonly selectedAccount = computed(
    () => this.usableAccounts().find((account) => account.id === this.value().accountId) ?? null,
  );
  protected readonly currency = computed(() => this.selectedAccount()?.currency ?? 'COP');
  protected readonly symbol = computed(() => currencySymbol(this.currency(), this.locale()));
  /**
   * Movimiento para el aviso de impacto en los depósitos de bajo monto (fase 08): la fecha es hoy, así que se envía sin
   * fecha y el backend usa la de ahora. null mientras falte un monto válido o la cuenta. Nunca bloquea el guardado.
   */
  protected readonly lowAmountImpactRequest = computed<LowAmountImpactRequest | null>(() => {
    const value = this.value();
    const amount = parseAmount(value.amount);
    const account = this.selectedAccount();

    if (amount === null || !(amount > 0) || !account) {
      return null;
    }

    const income = this.type() === 'income';

    return {
      type: this.type(),
      fromAccountId: income ? null : account.id,
      toAccountId: income ? account.id : null,
      amount,
      date: null,
      excludeTransactionId: null,
    };
  });

  protected readonly isCardExpense = computed(() => this.type() === 'expense' && this.selectedAccount()?.isCreditCard === true);

  /**
   * Fase 09: movimiento para la estimación del GMF. Solo un gasto puede causarlo en el registro rápido (un ingreso no
   * es disposición); el backend decide si aplica según la cuenta. Nunca bloquea el guardado.
   */
  protected readonly gmfPreviewRequest = computed<GmfPreviewRequest | null>(() =>
    this.type() === 'expense' ? this.lowAmountImpactRequest() : null,
  );
  /** Fase 09: GMF que se confirma al guardar; null = queda estimado y pendiente de confirmar. */
  protected readonly gmfChoice = signal<TransactionGmfChoice | null>(null);
  /** Se eligió «ya lo cobró» con un importe que no es válido: no se guarda como si no se hubiera elegido. */
  protected readonly gmfInvalid = signal(false);

  /**
   * Compra con tarjeta a 2 cuotas o más: el registro rápido no tiene tasa, así que no se asume en silencio que no
   * tiene intereses. Se pide «Registrar sin intereses» o agregar la tasa en «Más opciones».
   */
  private readonly needsNoInterestConfirmation = computed(
    () => this.isCardExpense() && this.value().installments > 1 && !this.noInterestConfirmed(),
  );

  protected readonly showNoInterestPrompt = computed(() => this.askingNoInterest() && this.needsNoInterestConfirmation());

  /** Sugerencia visible: no aplicada, no descartada y de una categoría que se puede elegir. */
  protected readonly visibleSuggestion = computed(() => {
    const suggestion = this.suggestion();
    const value = this.value();

    if (
      !suggestion ||
      value.categoryId !== null ||
      this.dismissed().has(normalizeDescription(value.description)) ||
      !this.categoryChoices().some((option) => option.value === suggestion.categoryId)
    ) {
      return null;
    }

    return suggestion;
  });

  protected readonly amountError = computed<{ key: string; params?: object } | null>(() => {
    this.value();
    const control = this.form.controls.amount;

    if (!control.touched || control.valid) {
      return null;
    }

    if (control.hasError('amountTooLarge')) {
      return { key: 'transactions.form.amountTooLarge', params: this.amountParams };
    }

    if (control.hasError('amountInvalid')) {
      return { key: 'transactions.form.amountInvalid', params: this.amountParams };
    }

    return control.hasError('amountNotPositive')
      ? { key: 'transactions.form.amountPositive' }
      : { key: 'transactions.form.amountRequired' };
  });

  protected readonly accountMissing = computed(() => {
    this.value();
    const control = this.form.controls.accountId;

    return control.touched && control.value === null;
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((query) => {
      if (query.get('type') === 'income') {
        this.setType('income');
      }
    });

    // Otro número de cuotas pide confirmar de nuevo que no tiene intereses.
    this.form.controls.installments.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.noInterestConfirmed.set(false));

    this.loadAccounts();
    this.loadCategories();
    this.getLastAccounts
      .execute()
      .pipe(catchError(() => of(null)), takeUntilDestroyed())
      .subscribe((last) => this.lastAccounts.set(last));

    // Cuenta sugerida: la última usada en el tipo, solo si sigue disponible. Nunca una incompatible.
    effect(() => {
      const last = this.lastAccounts();
      const type = this.type();
      const usable = this.usableAccounts();

      if (this.accountsStatus() !== 'ready' || last === null) {
        return;
      }

      untracked(() => this.suggestAccount(last, type, usable));
    });

    // Sugerencia de categoría desde el historial propio, mientras se escribe la descripción.
    toObservable(computed(() => ({ type: this.type(), description: normalizeDescription(this.value().description) })))
      .pipe(
        debounceTime(SUGGESTION_DEBOUNCE_MS),
        distinctUntilChanged((a, b) => a.type === b.type && a.description === b.description),
        switchMap(({ type, description }) =>
          description ? this.suggestCategory.execute(type, description).pipe(catchError(() => of(null))) : of(null),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((suggestion) => this.suggestion.set(suggestion));

    afterNextRender(() => this.heading()?.nativeElement.focus());
  }

  protected setType(type: QuickType): void {
    if (this.type() === type || this.busy()) {
      return;
    }

    this.type.set(type);
    this.formError.set('');
    this.suggestion.set(null);
    this.form.controls.categoryId.setValue(null);
    this.form.controls.installments.setValue(1);
    this.form.controls.accountId.setValue(null);
    this.form.controls.accountId.markAsUntouched();
    this.loadCategories();
    const last = this.lastAccounts();

    if (last) {
      this.suggestAccount(last, type, this.usableAccounts());
    }
  }

  protected useSuggestion(): void {
    const suggestion = this.visibleSuggestion();

    if (suggestion) {
      this.form.controls.categoryId.setValue(suggestion.categoryId);
      this.form.controls.categoryId.markAsDirty();
    }
  }

  protected dismissSuggestion(): void {
    const key = normalizeDescription(this.form.controls.description.value);
    this.dismissed.update((current) => new Set([...current, key]));
  }

  protected submit(): void {
    this.formError.set('');

    // Un envío en curso no se repite, aunque se pulse otra vez o se use Enter.
    if (this.busy()) {
      return;
    }

    this.form.markAllAsTouched();
    const draft = this.draft();

    if (draft === null || this.gmfInvalid()) {
      return;
    }

    if (this.needsNoInterestConfirmation()) {
      this.askingNoInterest.set(true);
      return;
    }

    const account = this.selectedAccount();
    this.askingNoInterest.set(false);
    this.isSubmitting.set(true);
    this.formError.set('');
    const key = this.idempotencyKey();
    this.submissions.start(key, draft, account?.currency ?? 'COP');
    this.createTransaction
      .execute(draft, key)
      .pipe(finalize(() => this.isSubmitting.set(false)))
      .subscribe({
        next: (transaction) => {
          this.submissions.finish(key);
          this.renewKey();
          this.saved.set({
            kind: 'transaction',
            transaction,
            account: account?.name ?? '',
            currency: account?.currency ?? 'COP',
          });
          this.workspace?.saved(transaction);
          // El saldo y el cupo cambiaron: se vuelven a pedir para el siguiente registro.
          this.loadAccounts();
          this.lastAccounts.update((last) => last && this.remember(last, transaction));
        },
        error: (error: unknown) => this.handleError(error, draft.date),
      });
  }

  /** «Registrar sin intereses»: confirma que la compra a cuotas no tiene interés y la registra. */
  protected confirmNoInterest(): void {
    this.noInterestConfirmed.set(true);
    this.askingNoInterest.set(false);
    this.submit();
  }

  /** Guarda lo escrito como borrador: no afecta saldos ni reportes hasta confirmarlo. */
  protected saveAsDraft(): void {
    if (this.busy()) {
      return;
    }

    this.formError.set('');
    this.isSavingDraft.set(true);
    this.saveDraft
      .execute(this.draftInput())
      .pipe(finalize(() => this.isSavingDraft.set(false)))
      .subscribe({
        next: () => {
          this.saved.set({ kind: 'draft' });
          this.workspace?.draftSaved();
        },
        error: (error: unknown) => this.formError.set(this.messageOf(error)),
      });
  }

  /** Abre el formulario completo con «Con interés» elegido, para escribir la tasa de la compra a cuotas. */
  protected addInterestRate(): void {
    this.moreOptions(true);
  }

  /** Abre el formulario completo con lo que ya se escribió. */
  protected moreOptions(askInterestRate = false): void {
    const value = this.form.getRawValue();
    const amount = parseAmount(value.amount);
    const type = this.type();
    const prefill: TransactionPrefill = {
      type,
      amount: amount !== null && amount > 0 ? amount : null,
      fromAccountId: type === 'expense' ? value.accountId : null,
      toAccountId: type === 'income' ? value.accountId : null,
      categoryId: value.categoryId,
      description: value.description.trim() || null,
      installments: this.isCardExpense() ? value.installments : null,
      annualInterestRate: null,
      day: this.unansweredDate?.slice(0, 10) ?? null,
      draftId: null,
      idempotencyKey: this.unansweredDate === null ? null : this.idempotencyKey(),
      ...(askInterestRate && this.isCardExpense() && value.installments > 1 ? { askInterestRate: true } : {}),
    };

    void this.router.navigate(['/transactions', 'new', type], {
      queryParamsHandling: 'preserve',
      state: { [PREFILL_STATE_KEY]: prefill },
    });
  }

  /** Deja el formulario listo para otro movimiento del mismo tipo y en la misma cuenta. */
  protected registerAnother(): void {
    const accountId = this.form.controls.accountId.value;
    this.saved.set(null);
    this.suggestion.set(null);
    this.form.reset({ amount: '', accountId, description: '', categoryId: null, installments: 1 });
    this.noInterestConfirmed.set(false);
    this.askingNoInterest.set(false);
    this.renewKey();
    setTimeout(() => this.amountInput()?.nativeElement.focus());
  }

  protected close(): void {
    void this.router.navigate(['/transactions'], { queryParamsHandling: 'preserve' });
  }

  protected closeOnEscape(): void {
    if (!this.form.dirty || this.saved() !== null) {
      this.close();
    }
  }

  /** Texto de la confirmación: «Gasto de $ 35.000 registrado en Nequi». */
  protected savedMessage(saved: Saved): { key: string; params: Record<string, string> } {
    if (saved.kind === 'draft') {
      return { key: 'transactions.quick.savedDraft', params: {} };
    }

    return {
      key: `transactions.quick.saved.${saved.transaction.type}`,
      params: {
        amount: formatMoney(saved.transaction.amount, saved.currency, this.locale()),
        account: saved.account,
      },
    };
  }

  private suggestAccount(last: LastAccounts, type: QuickType, usable: readonly TransactionAccountOption[]): void {
    const control = this.form.controls.accountId;

    if (control.value !== null) {
      return;
    }

    const lastId = type === 'income' ? last.incomeAccountId : last.expenseAccountId;
    const suggested = suggestedAccountId(last, type, usable);
    // Había una última cuenta pero ya no se puede usar: se pide elegir otra.
    this.lastAccountUnavailable.set(suggested === null && lastId !== null);

    if (suggested !== null) {
      control.setValue(suggested);
    }
  }

  private remember(last: LastAccounts, transaction: Transaction): LastAccounts {
    return transaction.type === 'income'
      ? { ...last, incomeAccountId: transaction.toAccountId }
      : transaction.type === 'expense'
        ? { ...last, expenseAccountId: transaction.fromAccountId }
        : last;
  }

  private draft(): TransactionDraft | null {
    const value = this.form.getRawValue();
    const amount = parseAmount(value.amount);

    if (this.form.controls.amount.invalid || amount === null || value.accountId === null) {
      return null;
    }

    const base = {
      amount,
      date: this.unansweredDate ?? todayUtcIso(),
      categoryId: value.categoryId,
      description: value.description,
    };

    return this.type() === 'income'
      ? { ...base, type: 'income', toAccountId: value.accountId }
      : {
          ...base,
          type: 'expense',
          fromAccountId: value.accountId,
          installments: this.isCardExpense() ? value.installments : 1,
          annualInterestRate: null,
          ...(this.gmfChoice() ? { gmf: this.gmfChoice() } : {}),
        };
  }

  private draftInput(): StoredDraftInput {
    const value = this.form.getRawValue();
    const amount = parseAmount(value.amount);
    const type = this.type();

    return {
      type,
      amount: amount !== null && amount > 0 ? amount : null,
      date: todayUtcIso(),
      fromAccountId: type === 'expense' ? value.accountId : null,
      toAccountId: type === 'income' ? value.accountId : null,
      categoryId: value.categoryId,
      description: value.description,
      installments: this.isCardExpense() ? value.installments : null,
      annualInterestRate: null,
      advanceFee: null,
    };
  }

  private loadAccounts(): void {
    this.listAccounts.execute().subscribe({
      next: (accounts) => {
        this.accounts.set(accounts);
        this.accountsStatus.set('ready');
      },
      error: () => this.accountsStatus.set(this.accounts().length ? 'ready' : 'error'),
    });
  }

  protected retryAccounts(): void {
    this.accountsStatus.set('loading');
    this.loadAccounts();
  }

  private loadCategories(): void {
    this.listCategories
      .execute(this.type())
      .pipe(catchError(() => of<TransactionCategoryOption[]>([])))
      .subscribe((categories) => this.categoryOptions.set(categories));
  }

  private renewKey(): void {
    this.idempotencyKey.set(newIdempotencyKey());
    this.unansweredDate = null;
  }

  private handleError(error: unknown, date: string): void {
    // Sin respuesta no se sabe si quedó guardado: se conserva el envío para repetirlo con la misma clave.
    if (error instanceof TransactionError && error.outcomeUnknown) {
      this.unansweredDate = date;
      this.formError.set(this.transloco.translate('transactions.unconfirmed.retryHere'));
      return;
    }

    this.submissions.finish(this.idempotencyKey());
    this.unansweredDate = null;

    // La clave ya registró otro movimiento con otros datos: el próximo envío cuenta como nuevo.
    if (error instanceof TransactionError && error.code === TransactionErrorCode.IdempotencyConflict) {
      this.renewKey();
    }

    // La cuenta pudo cambiar (desactivada, sin saldo en otro dispositivo): se recargan las opciones.
    this.loadAccounts();
    this.formError.set(this.messageOf(error));
  }

  private messageOf(error: unknown): string {
    return error instanceof TransactionError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}

/** Ahora como instante UTC: la fecha del registro rápido es hoy en hora de Colombia. */
function todayUtcIso(): string {
  // Mediodía del día en Colombia, para que el día no cambie al pasar a UTC.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: TRANSACTION_TIME_ZONE }).format(new Date());

  return `${day}T17:00:00.000Z`;
}
