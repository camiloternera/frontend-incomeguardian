import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { finalize, forkJoin } from 'rxjs';
import { GENERIC_ERROR_KEY } from '@core/http/api-error';
import { LanguageService } from '@core/i18n/language.service';
import { DatePickerComponent } from '@shared/ui/date-picker/date-picker.component';
import { InfoTooltipComponent } from '@shared/ui/info-tooltip/info-tooltip.component';
import {
  GetAccountTaxTreatmentsUseCase,
  ListTaxHoldersUseCase,
  SaveTaxHolderUseCase,
  SetAccountTaxTreatmentUseCase,
} from '../../../application/gmf-use-cases';
import { AccountError, BANK_INCONSISTENCY_CODES } from '../../../domain/account-error';
import { todayInColombia } from '../../../domain/card-financing';
import {
  AccountTaxTreatments,
  GMF_MARKING_STATUSES,
  GMF_OPERATING_MODES,
  GMF_THRESHOLD_MODES,
  GMF_TREATMENTS,
  GmfMarkingStatus,
  GmfOperatingMode,
  GmfThresholdMode,
  GmfTreatment,
  TAX_HOLDER_NAME_MAX_LENGTH,
  TaxHolder,
  claimsGeneral,
  treatmentAllowed,
} from '../../../domain/gmf';

/** Avisos del tratamiento con texto propio (`accounts.gmf.alerts.<CODIGO>`); otro se muestra tal cual. */
const KNOWN_WARNINGS = ['GMF_MARKED_ACCOUNT_INCONSISTENCY'];

/**
 * Configuración tributaria (GMF) de una cuenta (fase 09): tratamiento desde una fecha efectiva, titular, titular único,
 * marcación, modo (cuenta marcada o consolidado), umbral, inconsistencia del banco e historial. La app nunca deduce el
 * tratamiento por el nombre de la cuenta: sin registrarlo, el GMF es desconocido (no cero). Las reglas las valida el
 * backend; aquí solo se filtran los tratamientos que el producto vigente no admite.
 */
@Component({
  selector: 'app-tax-treatment-editor',
  imports: [ReactiveFormsModule, TranslocoDirective, DatePipe, RouterLink, DatePickerComponent, InfoTooltipComponent],
  templateUrl: './tax-treatment-editor.component.html',
  host: { class: 'block' },
})
export class TaxTreatmentEditorComponent {
  private readonly getTreatments = inject(GetAccountTaxTreatmentsUseCase);
  private readonly setTreatment = inject(SetAccountTaxTreatmentUseCase);
  private readonly listHolders = inject(ListTaxHoldersUseCase);
  private readonly saveHolder = inject(SaveTaxHolderUseCase);
  private readonly transloco = inject(TranslocoService);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly accountId = input.required<number>();
  /** Una cuenta inactiva se consulta pero no se edita. */
  readonly readonly = input(false);

  protected readonly locale = inject(LanguageService).language;
  protected readonly today = todayInColombia();
  protected readonly markings = GMF_MARKING_STATUSES;
  protected readonly modes = GMF_OPERATING_MODES;
  protected readonly thresholds = GMF_THRESHOLD_MODES;
  protected readonly holderNameMax = TAX_HOLDER_NAME_MAX_LENGTH;

  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly treatments = signal<AccountTaxTreatments | null>(null);
  protected readonly holders = signal<TaxHolder[]>([]);
  protected readonly editing = signal(false);
  protected readonly isSaving = signal(false);
  protected readonly error = signal<string | null>(null);
  /** El backend rechazó por conflicto de marcación o de modo: se ofrece registrarlo como inconsistencia del banco. */
  protected readonly canRecordInconsistency = signal(false);
  protected readonly creatingHolder = signal(false);
  protected readonly notice = signal('');

  protected readonly form = this.fb.group({
    treatment: this.fb.control<GmfTreatment>('unknown'),
    holderId: this.fb.control<number | null>(null),
    soleHolder: [true],
    markingStatus: this.fb.control<GmfMarkingStatus>('unknown'),
    operatingMode: this.fb.control<GmfOperatingMode>('unknown'),
    thresholdMode: this.fb.control<GmfThresholdMode>('excessOnly'),
    bankInconsistency: [false],
    effectiveFrom: [''],
    note: [''],
    newHolderName: [''],
  });

  private readonly treatmentValue = toSignal(this.form.controls.treatment.valueChanges, { initialValue: 'unknown' as GmfTreatment });
  /** El tratamiento elegido reclama la exención general: se piden marcación y modo. */
  protected readonly claimsGeneral = computed(() => claimsGeneral(this.treatmentValue()));
  /** Tratamientos que el producto vigente admite (los demás los rechazaría el backend). */
  protected readonly treatmentOptions = computed(() => {
    const eligibility = this.treatments()?.eligibility;

    return GMF_TREATMENTS.filter((treatment) => !eligibility || treatmentAllowed(treatment, eligibility));
  });

  constructor() {
    effect(() => {
      const id = this.accountId();
      untracked(() => this.load(id));
    });
  }

  protected load(id = this.accountId()): void {
    this.status.set('loading');
    forkJoin({ treatments: this.getTreatments.execute(id), holders: this.listHolders.execute() }).subscribe({
      next: ({ treatments, holders }) => {
        this.treatments.set(treatments);
        this.holders.set(holders);
        this.status.set('ready');
      },
      error: () => this.status.set('error'),
    });
  }

  protected open(): void {
    const current = this.treatments()?.current;
    const self = this.holders().find((holder) => holder.isSelf) ?? this.holders()[0];

    this.form.reset({
      treatment: current?.treatment ?? 'unknown',
      holderId: current?.holderId ?? self?.id ?? null,
      soleHolder: current?.soleHolder ?? true,
      markingStatus: current?.markingStatus ?? 'unknown',
      operatingMode: current?.operatingMode ?? 'unknown',
      thresholdMode: current?.thresholdMode ?? 'excessOnly',
      bankInconsistency: false,
      // Con un tratamiento vigente, la fecha sugerida es hoy (cambio); sin él, vacía (desde la apertura).
      effectiveFrom: current ? this.today : '',
      note: '',
      newHolderName: '',
    });
    this.error.set(null);
    this.canRecordInconsistency.set(false);
    this.creatingHolder.set(false);
    this.editing.set(true);
  }

  protected cancel(): void {
    this.editing.set(false);
    this.error.set(null);
  }

  protected createHolder(): void {
    const name = this.form.controls.newHolderName.value.trim();

    if (!name) {
      this.error.set(this.transloco.translate('accounts.gmf.holders.nameRequired'));
      return;
    }

    this.isSaving.set(true);
    this.saveHolder
      .execute(null, { name, kind: 'naturalPerson', isSelf: !this.holders().some((holder) => holder.isSelf), allExemptAccountsRegistered: null })
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: (holder) => {
          this.holders.update((list) => [...list, holder]);
          this.form.controls.holderId.setValue(holder.id);
          this.form.controls.newHolderName.setValue('');
          this.creatingHolder.set(false);
          this.error.set(null);
        },
        error: (error: unknown) => this.error.set(this.messageOf(error)),
      });
  }

  protected submit(): void {
    if (this.isSaving()) {
      return;
    }

    const value = this.form.getRawValue();
    const general = claimsGeneral(value.treatment);

    this.isSaving.set(true);
    this.error.set(null);
    this.setTreatment
      .execute(this.accountId(), {
        treatment: value.treatment,
        holderId: value.holderId,
        soleHolder: value.soleHolder,
        markingStatus: general ? value.markingStatus : 'unknown',
        operatingMode: general ? value.operatingMode : 'unknown',
        thresholdMode: value.thresholdMode,
        bankInconsistency: value.bankInconsistency,
        effectiveFrom: value.effectiveFrom || null,
        note: value.note,
      })
      .pipe(finalize(() => this.isSaving.set(false)))
      .subscribe({
        next: (treatments) => {
          this.treatments.set(treatments);
          this.editing.set(false);
          this.canRecordInconsistency.set(false);
          this.notice.set(this.transloco.translate('accounts.gmf.treatment.saved'));
        },
        error: (error: unknown) => {
          const code = error instanceof AccountError ? error.code : null;
          this.canRecordInconsistency.set(code !== null && BANK_INCONSISTENCY_CODES.includes(code));
          this.error.set(this.messageOf(error));
        },
      });
  }

  protected warningText(code: string): string {
    return KNOWN_WARNINGS.includes(code) ? this.transloco.translate(`accounts.gmf.alerts.${code}`) : code;
  }

  private messageOf(error: unknown): string {
    return error instanceof AccountError ? error.message : this.transloco.translate(GENERIC_ERROR_KEY);
  }
}
