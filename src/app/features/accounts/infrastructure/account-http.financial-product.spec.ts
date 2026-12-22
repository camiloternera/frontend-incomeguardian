import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '@env/environment';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { Account, AccountDraft } from '../domain/account';
import { AccountHttpRepository } from './account-http.repository';

const URL = `${environment.apiUrl}/api/v1/accounts`;

const DTO = {
  id: 12,
  name: 'Nequi',
  kind: 'standard',
  accountKindId: 1,
  initialBalance: 0,
  currentBalance: 5000000,
  currency: 'COP',
  currencyId: 1,
  isActive: true,
  openingDate: '2026-10-01T05:00:00Z',
  createdAt: '2026-10-01T05:00:00Z',
  updatedAt: null,
};

const DRAFT: AccountDraft = {
  name: 'Nequi',
  kind: 'standard',
  accountKindId: 1,
  initialBalance: 0,
  currencyId: 1,
  openingDate: '2026-10-01T00:00:00-05:00',
  creditLimit: null,
  statementDay: null,
  paymentDay: null,
  isCushion: false,
};

function ok(data: unknown) {
  return { data, isSuccess: true, message: 'ok', errors: [] };
}

describe('AccountHttpRepository with financial products', () => {
  let repository: AccountHttpRepository;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideHttpClient(), provideHttpClientTesting(), AccountHttpRepository],
    });
    repository = TestBed.inject(AccountHttpRepository);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('maps the institution, the product, the low-amount summary and the warnings', () => {
    let result: Account | undefined;
    repository.get(12).subscribe((value) => (result = value));

    http.expectOne(`${URL}/12`).flush(
      ok({
        ...DTO,
        financialInstitutionId: 2,
        financialInstitution: 'Nequi',
        financialProduct: 'lowAmountDeposit',
        lowAmount: {
          year: 2026,
          month: 12,
          balance: { limit: 11024727, used: 5000000, remaining: 6024727, excess: 0, usedPercent: 45.35, level: 'normal' },
          debits: { limit: 11024727, used: 11500000, remaining: -475273, excess: 475273, usedPercent: 104.31, level: 'exceeded' },
          informationStatus: 'complete',
          parametersAvailable: true,
          isEstimated: false,
          alerts: [{ code: 'LOW_AMOUNT_DEBITS_EXCEEDED', limit: 'debits', level: 'exceeded', message: 'Excedido' }],
        },
        warnings: ['LOW_AMOUNT_DUPLICATE_INSTITUTION'],
      }),
    );

    expect(result).toMatchObject({
      financialInstitutionId: 2,
      financialInstitution: 'Nequi',
      financialProduct: 'lowAmountDeposit',
      warnings: ['LOW_AMOUNT_DUPLICATE_INSTITUTION'],
    });
    expect(result!.lowAmount).toEqual({
      year: 2026,
      month: 12,
      balance: { limit: 11024727, used: 5000000, remaining: 6024727, excess: 0, usedPercent: 45.35, level: 'normal' },
      debits: { limit: 11024727, used: 11500000, remaining: -475273, excess: 475273, usedPercent: 104.31, level: 'exceeded' },
      informationStatus: 'complete',
      parametersAvailable: true,
      isEstimated: false,
      alerts: [{ code: 'LOW_AMOUNT_DEBITS_EXCEEDED', limit: 'debits', level: 'exceeded', message: 'Excedido' }],
    });
  });

  it('treats a backend without the phase 08 fields, or an unknown product, as unclassified', () => {
    let result: Account[] | undefined;
    repository.list().subscribe((value) => (result = value));

    http.expectOne(URL).flush(ok([DTO, { ...DTO, id: 13, financialProduct: 'crypto' }]));

    expect(result!.map((account) => [account.financialProduct, account.financialInstitutionId, account.lowAmount, account.warnings])).toEqual([
      [null, null, null, []],
      [null, null, null, []],
    ]);
  });

  it('sends the institution always, the product only when chosen and the effective date only with it', () => {
    repository.create({ ...DRAFT, financialInstitutionId: 2, financialProduct: 'lowAmountDeposit', productEffectiveFrom: null }).subscribe();
    expect(http.expectOne(URL).request.body).toEqual({
      name: 'Nequi',
      accountKindId: 1,
      initialBalance: 0,
      currencyId: 1,
      openingDate: '2026-10-01T00:00:00-05:00',
      isCushion: false,
      financialInstitutionId: 2,
      financialProduct: 'lowAmountDeposit',
    });

    // Un cambio de producto con fecha efectiva.
    repository.update(12, { ...DRAFT, financialInstitutionId: 2, financialProduct: 'savingsAccount', productEffectiveFrom: '2027-01-01' }).subscribe();
    expect(http.expectOne(`${URL}/12`).request.body).toMatchObject({
      financialInstitutionId: 2,
      financialProduct: 'savingsAccount',
      productEffectiveFrom: '2027-01-01',
    });

    // Sin producto se conserva la clasificación; la entidad en null la quita; la fecha sola no se envía.
    repository.update(12, { ...DRAFT, financialInstitutionId: null, financialProduct: null, productEffectiveFrom: '2027-01-01' }).subscribe();
    const body = http.expectOne(`${URL}/12`).request.body;
    expect(body.financialInstitutionId).toBeNull();
    expect(body).not.toHaveProperty('financialProduct');
    expect(body).not.toHaveProperty('productEffectiveFrom');
  });
});
