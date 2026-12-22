import { Observable, of, throwError } from 'rxjs';
import { CalendarMonth } from '../domain/financial-product';
import {
  AccountTaxTreatments,
  GmfBaselineDraft,
  GmfBaselineKey,
  GmfCharge,
  GmfConfirmation,
  GmfConfirmationDraft,
  GmfMonth,
  GmfMovement,
  GmfOperationExemptionDraft,
  GmfPending,
  GmfRefund,
  GmfRefundDraft,
  GmfStandaloneChargeDraft,
  TaxHolder,
  TaxHolderDraft,
  TaxTreatmentDraft,
} from '../domain/gmf';
import { GmfRepository } from '../domain/gmf.repository';

export const FAKE_HOLDERS: TaxHolder[] = [
  { id: 1, name: 'Yo', kind: 'naturalPerson', isSelf: true, allExemptAccountsRegistered: true },
];

/** Movimiento de marzo de 2026: transferencia gravada de 1.000.000 con GMF estimado de 4.000 (caso 1). */
export function sampleGmfMovement(overrides: Partial<GmfMovement> = {}): GmfMovement {
  return {
    transactionId: 501,
    date: '2026-03-10',
    accountId: 12,
    accountName: 'Nu',
    description: 'A Bancolombia',
    operationAmount: 1_000_000,
    status: 'estimated',
    operation: 'taxable',
    exemption: null,
    remainingBefore: null,
    coveredByExemption: 0,
    taxableAmount: 1_000_000,
    rate: 0.004,
    estimatedGmf: 4_000,
    remainingAfter: null,
    upperBound: null,
    thresholdMode: null,
    reasons: [],
    confirmation: {
      chargeId: null,
      status: 'pending',
      amount: null,
      estimatedAtConfirmation: null,
      difference: null,
      chargeTransactionId: null,
      refundsReceived: 0,
      refundsExpected: 0,
    },
    declaredExemption: null,
    ...overrides,
  };
}

/** Marzo de 2026 con UVT 52.374: bolsa general de 18.330.900 con acumulado previo de 18.000.000 (caso 4). */
export function sampleGmfMonth(): GmfMonth {
  return {
    year: 2026,
    month: 3,
    parameters: {
      rate: 0.004,
      uvt: 52_374,
      generalLimitUvt: 350,
      generalLimit: 18_330_900,
      specialLimitUvt: 65,
      specialLimit: 3_404_310,
      available: true,
      missing: [],
      sources: [
        {
          id: 1,
          countryCode: 'CO',
          code: 'UVT',
          value: 52_374,
          unit: 'COP',
          effectiveFrom: '2026-01-01',
          effectiveTo: '2026-12-31',
          sourceReference: 'Resolución DIAN 000238 de 2025',
          sourceUrl: null,
        },
      ],
    },
    totals: {
      estimatedGmf: 6_676.4,
      pendingEstimatedGmf: 4_000,
      pendingCount: 2,
      unknownCount: 1,
      confirmedGmf: 4_200,
      refundsReceived: 1_000,
      refundsExpected: 0,
      netTaxCost: 3_200,
      confirmedDifference: 200,
    },
    holders: [...FAKE_HOLDERS],
    buckets: [
      {
        kind: 'general',
        holderId: 1,
        holderName: 'Yo',
        institutionId: null,
        institutionName: null,
        limitUvt: 350,
        limit: 18_330_900,
        baselineAmount: 18_000_000,
        baselineReferenceDate: '2026-03-05',
        recordedEligible: 1_000_000,
        accumulated: 19_000_000,
        exemptionUsed: 18_330_900,
        remaining: 0,
        taxableAmount: 669_100,
        estimatedGmf: 2_676.4,
        isComplete: true,
        incompleteReasons: [],
        accountIds: [13],
      },
    ],
    accounts: [
      {
        accountId: 12,
        name: 'Nu',
        currency: 'COP',
        product: 'savingsAccount',
        institutionId: 2,
        treatment: 'taxed',
        estimatedGmf: 4_000,
        confirmedGmf: 4_200,
        refundsReceived: 1_000,
        pendingCount: 1,
        unknownCount: 0,
      },
    ],
    movements: [
      sampleGmfMovement(),
      sampleGmfMovement({
        transactionId: 502,
        accountId: 14,
        accountName: 'Sin clasificar',
        description: 'Retiro',
        status: 'unknown',
        operation: 'treatmentUnknown',
        taxableAmount: null,
        estimatedGmf: null,
        upperBound: 800,
        operationAmount: 200_000,
        reasons: ['treatmentUnknown'],
      }),
    ],
    charges: [
      {
        id: 90,
        sourceTransactionId: 400,
        accountId: 12,
        accountName: 'Nu',
        date: '2026-03-02',
        status: 'confirmed',
        amount: 4_200,
        estimatedAmount: 4_000,
        difference: 200,
        chargeTransactionId: 401,
        note: null,
        refunds: [],
      },
    ],
    refunds: [
      {
        id: 70,
        gmfChargeId: 90,
        accountId: 12,
        accountName: 'Nu',
        status: 'received',
        amount: 1_000,
        date: '2026-03-15',
        incomeTransactionId: 402,
        note: null,
      },
    ],
    isComplete: false,
    alerts: [{ code: 'GMF_TREATMENT_UNKNOWN', message: 'Hay cuentas sin tratamiento del GMF.' }],
  };
}

export function sampleTreatments(): AccountTaxTreatments {
  return {
    accountId: 12,
    accountName: 'Nu',
    product: 'savingsAccount',
    institutionId: 2,
    current: null,
    history: [],
    eligibility: { generalExemption: true, lowAmountSpecialExemption: false, notApplicable: false },
    warnings: [],
  };
}

/** Puerto del GMF en memoria: devuelve los resultados configurados y anota cada llamada. */
export class FakeGmfRepository extends GmfRepository {
  holderList: TaxHolder[] = [...FAKE_HOLDERS];
  treatmentsResult: AccountTaxTreatments = sampleTreatments();
  monthResult: GmfMonth = sampleGmfMonth();
  pendingResult: GmfPending = { items: [sampleGmfMovement()], pendingEstimatedGmf: 4_000, unknownCount: 0 };
  failWith: unknown = null;
  calls: { action: string; args?: unknown }[] = [];

  holders(): Observable<TaxHolder[]> {
    this.calls.push({ action: 'holders' });
    return this.respond(() => [...this.holderList]);
  }

  createHolder(draft: TaxHolderDraft): Observable<TaxHolder> {
    this.calls.push({ action: 'createHolder', args: draft });
    return this.respond(() => {
      const created: TaxHolder = { id: 50 + this.holderList.length, ...draft };
      this.holderList = [...this.holderList, created];
      return created;
    });
  }

  updateHolder(id: number, draft: TaxHolderDraft): Observable<TaxHolder> {
    this.calls.push({ action: 'updateHolder', args: { id, draft } });
    return this.respond(() => ({ id, ...draft }));
  }

  deleteHolder(id: number): Observable<void> {
    this.calls.push({ action: 'deleteHolder', args: id });
    return this.respond(() => {
      this.holderList = this.holderList.filter((holder) => holder.id !== id);
    });
  }

  treatments(accountId: number): Observable<AccountTaxTreatments> {
    this.calls.push({ action: 'treatments', args: accountId });
    return this.respond(() => ({ ...this.treatmentsResult, accountId }));
  }

  setTreatment(accountId: number, draft: TaxTreatmentDraft): Observable<AccountTaxTreatments> {
    this.calls.push({ action: 'setTreatment', args: { accountId, draft } });
    return this.respond(() => {
      const period = {
        id: 900 + this.treatmentsResult.history.length,
        ...draft,
        holderName: this.holderList.find((holder) => holder.id === draft.holderId)?.name ?? null,
        effectiveFrom: draft.effectiveFrom ?? '2026-01-01',
        effectiveTo: null,
      };
      this.treatmentsResult = { ...this.treatmentsResult, current: period, history: [...this.treatmentsResult.history, period] };
      return { ...this.treatmentsResult, accountId };
    });
  }

  month(month: CalendarMonth, accountId?: number): Observable<GmfMonth> {
    this.calls.push({ action: 'month', args: { month, accountId } });
    return this.respond(() => ({ ...this.monthResult, year: month.year, month: month.month }));
  }

  pending(): Observable<GmfPending> {
    this.calls.push({ action: 'pending' });
    return this.respond(() => this.pendingResult);
  }

  setBaseline(draft: GmfBaselineDraft): Observable<GmfMonth> {
    this.calls.push({ action: 'setBaseline', args: draft });
    return this.respond(() => this.monthResult);
  }

  deleteBaseline(key: GmfBaselineKey): Observable<void> {
    this.calls.push({ action: 'deleteBaseline', args: key });
    return this.respond(() => undefined);
  }

  confirm(transactionId: number, draft: GmfConfirmationDraft): Observable<GmfConfirmation> {
    this.calls.push({ action: 'confirm', args: { transactionId, draft } });
    return this.respond(() => ({
      chargeId: draft.status === 'pending' ? null : 91,
      status: draft.status,
      amount: draft.amount,
      estimatedAtConfirmation: 4_000,
      difference: draft.amount === null ? null : draft.amount - 4_000,
      chargeTransactionId: draft.status === 'confirmed' ? 403 : null,
      refundsReceived: 0,
      refundsExpected: 0,
    }));
  }

  setOperationExemption(transactionId: number, draft: GmfOperationExemptionDraft): Observable<void> {
    this.calls.push({ action: 'setOperationExemption', args: { transactionId, draft } });
    return this.respond(() => undefined);
  }

  createStandaloneCharge(draft: GmfStandaloneChargeDraft, idempotencyKey: string): Observable<GmfCharge> {
    this.calls.push({ action: 'createStandaloneCharge', args: { draft, idempotencyKey } });
    return this.respond(() => ({
      id: 95,
      sourceTransactionId: null,
      accountId: draft.accountId,
      accountName: null,
      date: draft.date.slice(0, 10),
      status: 'confirmed',
      amount: draft.amount,
      estimatedAmount: null,
      difference: null,
      chargeTransactionId: 404,
      note: draft.note,
      refunds: [],
    }));
  }

  deleteStandaloneCharge(id: number): Observable<void> {
    this.calls.push({ action: 'deleteStandaloneCharge', args: id });
    return this.respond(() => undefined);
  }

  saveRefund(id: number | null, draft: GmfRefundDraft): Observable<GmfRefund> {
    this.calls.push({ action: 'saveRefund', args: { id, draft } });
    return this.respond(() => ({
      id: id ?? 71,
      ...draft,
      accountName: null,
      date: draft.date.slice(0, 10),
      incomeTransactionId: draft.status === 'received' ? 405 : null,
    }));
  }

  deleteRefund(id: number): Observable<void> {
    this.calls.push({ action: 'deleteRefund', args: id });
    return this.respond(() => undefined);
  }

  private respond<T>(value: () => T): Observable<T> {
    const error = this.failWith;
    this.failWith = null;

    return error ? throwError(() => error) : of(value());
  }
}
