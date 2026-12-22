import { Observable } from 'rxjs';
import { CalendarMonth } from './financial-product';
import {
  AccountTaxTreatments,
  GmfBaselineDraft,
  GmfBaselineKey,
  GmfCharge,
  GmfConfirmation,
  GmfConfirmationDraft,
  GmfMonth,
  GmfOperationExemptionDraft,
  GmfPending,
  GmfRefund,
  GmfRefundDraft,
  GmfStandaloneChargeDraft,
  TaxHolder,
  TaxHolderDraft,
  TaxTreatmentDraft,
} from './gmf';

/**
 * Puerto: GMF, exenciones y conciliación (fase 09). Se implementa en infrastructure y todo fallo llega como
 * `AccountError`. Ningún cálculo tributario se hace en Angular.
 */
export abstract class GmfRepository {
  abstract holders(): Observable<TaxHolder[]>;
  abstract createHolder(draft: TaxHolderDraft): Observable<TaxHolder>;
  abstract updateHolder(id: number, draft: TaxHolderDraft): Observable<TaxHolder>;
  abstract deleteHolder(id: number): Observable<void>;

  abstract treatments(accountId: number): Observable<AccountTaxTreatments>;
  abstract setTreatment(accountId: number, draft: TaxTreatmentDraft): Observable<AccountTaxTreatments>;

  /** El GMF del mes de todas las cuentas o, con `accountId`, de una. */
  abstract month(month: CalendarMonth, accountId?: number): Observable<GmfMonth>;
  /** Movimientos con GMF pendiente de confirmar (12 meses). */
  abstract pending(): Observable<GmfPending>;

  abstract setBaseline(draft: GmfBaselineDraft): Observable<GmfMonth>;
  abstract deleteBaseline(key: GmfBaselineKey): Observable<void>;

  abstract confirm(transactionId: number, draft: GmfConfirmationDraft): Observable<GmfConfirmation>;
  abstract setOperationExemption(transactionId: number, draft: GmfOperationExemptionDraft): Observable<void>;

  /** Cobro sin movimiento original; la clave evita duplicarlo si se reintenta. */
  abstract createStandaloneCharge(draft: GmfStandaloneChargeDraft, idempotencyKey: string): Observable<GmfCharge>;
  abstract deleteStandaloneCharge(id: number): Observable<void>;

  abstract saveRefund(id: number | null, draft: GmfRefundDraft): Observable<GmfRefund>;
  abstract deleteRefund(id: number): Observable<void>;
}
