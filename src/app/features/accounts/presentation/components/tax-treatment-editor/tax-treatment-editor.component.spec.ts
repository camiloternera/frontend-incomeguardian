import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { GMF_USE_CASES } from '../../../application/gmf-use-cases';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import { GmfRepository } from '../../../domain/gmf.repository';
import { FakeGmfRepository, sampleTreatments } from '../../gmf-repository.fake';
import { TaxTreatmentEditorComponent } from './tax-treatment-editor.component';

describe('TaxTreatmentEditorComponent', () => {
  let gmf: FakeGmfRepository;

  beforeEach(async () => {
    // Otra prueba del mismo worker puede dejar guardado otro idioma.
    localStorage.clear();
    gmf = new FakeGmfRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting(), TaxTreatmentEditorComponent],
      providers: [provideRouter([]), ...GMF_USE_CASES, { provide: GmfRepository, useValue: gmf }],
    }).compileComponents();
  });

  async function render(readonly = false) {
    const fixture = TestBed.createComponent(TaxTreatmentEditorComponent);
    fixture.componentRef.setInput('accountId', 12);
    fixture.componentRef.setInput('readonly', readonly);
    await settle(fixture);

    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function query(element: ParentNode, testId: string): HTMLElement | null {
    return element.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function select(element: HTMLElement, testId: string, label: string): void {
    const field = query(element, testId) as HTMLSelectElement;
    const option = [...field.options].find((item) => text(item) === label)!;
    field.value = option.value;
    field.dispatchEvent(new Event('change'));
  }

  function setTreatmentCalls() {
    return gmf.calls.filter((call) => call.action === 'setTreatment');
  }

  it('warns that an account without a treatment has an unknown GMF, never zero', async () => {
    const { element } = await render();

    expect(text(query(element, 'tax-treatment-unknown'))).toBe('Treatment not recorded: this account GMF is unknown.');
    expect(text(query(element, 'tax-treatment'))).toContain('The account name never decides its treatment.');
  });

  it('only offers the treatments the product allows', async () => {
    const { fixture, element } = await render();

    query(element, 'tax-treatment-edit')!.click();
    await settle(fixture);
    const options = [...(query(element, 'tax-treatment-select') as HTMLSelectElement).options].map((option) => text(option));

    expect(options).toContain('General exemption');
    expect(options).toContain('Taxed (no exemption)');
    expect(options).not.toContain('Special low-amount exemption');
    expect(options).not.toContain('GMF not applicable');
  });

  it('records a general exemption with the holder, marking and mode', async () => {
    const { fixture, element } = await render();

    query(element, 'tax-treatment-edit')!.click();
    await settle(fixture);
    expect(query(element, 'tax-treatment-marking')).toBeNull();
    select(element, 'tax-treatment-select', 'General exemption');
    await settle(fixture);
    select(element, 'tax-treatment-marking', 'Marked');
    select(element, 'tax-treatment-mode', 'One marked account');
    query(element, 'tax-treatment-save')!.click();
    await settle(fixture);

    expect(setTreatmentCalls()[0].args).toEqual({
      accountId: 12,
      draft: {
        treatment: 'generalExemption',
        holderId: 1,
        soleHolder: true,
        markingStatus: 'marked',
        operatingMode: 'singleMarkedAccount',
        thresholdMode: 'excessOnly',
        bankInconsistency: false,
        effectiveFrom: null,
        note: null,
      },
    });
    expect(text(query(element, 'tax-treatment-value'))).toBe('General exemption');
  });

  it('offers to record a bank inconsistency after a marked-account conflict', async () => {
    const { fixture, element } = await render();

    query(element, 'tax-treatment-edit')!.click();
    await settle(fixture);
    select(element, 'tax-treatment-select', 'General exemption');
    await settle(fixture);
    gmf.failWith = new AccountError('The holder already has another marked account on those dates.', AccountErrorCode.GmfMarkedAccountConflict);
    query(element, 'tax-treatment-save')!.click();
    await settle(fixture);

    expect(text(query(element, 'tax-treatment-error'))).toBe('The holder already has another marked account on those dates.');
    (query(element, 'tax-treatment-inconsistency-check') as HTMLInputElement).click();
    await settle(fixture);
    query(element, 'tax-treatment-save')!.click();
    await settle(fixture);

    expect((setTreatmentCalls()[1].args as { draft: { bankInconsistency: boolean } }).draft.bankInconsistency).toBe(true);
  });

  it('creates a holder inline and selects it', async () => {
    const { fixture, element } = await render();

    query(element, 'tax-treatment-edit')!.click();
    await settle(fixture);
    query(element, 'tax-treatment-new-holder-open')!.click();
    await settle(fixture);
    const name = query(element, 'tax-treatment-new-holder') as HTMLInputElement;
    name.value = 'Mamá';
    name.dispatchEvent(new Event('input'));
    query(element, 'tax-treatment-create-holder')!.click();
    await settle(fixture);

    const created = gmf.calls.find((call) => call.action === 'createHolder')!;
    expect(created.args).toEqual({ name: 'Mamá', kind: 'naturalPerson', isSelf: false, allExemptAccountsRegistered: null });
    const holder = query(element, 'tax-treatment-holder') as HTMLSelectElement;
    expect(text(holder.selectedOptions[0])).toBe('Mamá');
  });

  it('shows the history and warnings, and hides editing when read-only', async () => {
    const period = {
      id: 1,
      treatment: 'taxed' as const,
      holderId: 1,
      holderName: 'Yo',
      soleHolder: true,
      markingStatus: 'unknown' as const,
      operatingMode: 'unknown' as const,
      thresholdMode: 'excessOnly' as const,
      bankInconsistency: false,
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-05-31',
      note: null,
    };
    const current = { ...period, id: 2, treatment: 'generalExemption' as const, bankInconsistency: true, effectiveFrom: '2026-06-01', effectiveTo: null };
    gmf.treatmentsResult = { ...sampleTreatments(), current, history: [period, current], warnings: ['GMF_MARKED_ACCOUNT_INCONSISTENCY'] };
    const { element } = await render(true);

    expect(text(query(element, 'tax-treatment-history'))).toContain('bank inconsistency');
    expect(text(query(element, 'tax-treatment-warning'))).toContain('more than one exempt account');
    expect(query(element, 'tax-treatment-edit')).toBeNull();
  });
});
