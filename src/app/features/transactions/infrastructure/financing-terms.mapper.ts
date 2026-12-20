import {
  AMORTIZATION_METHODS,
  FINANCING_RATE_KINDS,
  FINANCING_RATE_SOURCES,
  FINANCING_RATE_TYPES,
  FinancingTermsInput,
  PROMOTION_KINDS,
  TransactionFinancing,
  financingCode,
} from '../domain/financing-terms';
import { FinancingDto, FinancingRequestFieldsDto } from './transaction.dto';

/** Campos de la financiación que se envían; sin condiciones (o fuera de una compra a cuotas) no se envía nada. */
export function toFinancingFields(terms: FinancingTermsInput | null | undefined): FinancingRequestFieldsDto {
  if (!terms) {
    return {};
  }

  const fields: FinancingRequestFieldsDto = { rateKind: terms.rateKind };

  if (terms.rateSource) {
    fields.rateSource = terms.rateSource;
  }
  if (terms.rateType) {
    fields.rateType = terms.rateType;
  }
  if (terms.amortizationMethod) {
    fields.amortizationMethod = terms.amortizationMethod;
  }

  const promotion = terms.promotion;

  if (promotion?.kind === 'interestFree') {
    fields.promotion = { kind: 'interestFree' };
  } else if (promotion?.kind === 'interestFreeInstallments') {
    fields.promotion = { kind: promotion.kind, installments: promotion.installments };
  } else if (promotion?.kind === 'preferentialRate') {
    fields.promotion = { kind: promotion.kind, installments: promotion.installments, annualInterestRate: promotion.annualInterestRate };
  }

  return fields;
}

/** Condiciones de una compra registrada; un código desconocido queda en null en vez de inventarlo. */
export function toTransactionFinancing(dto: FinancingDto | null | undefined): TransactionFinancing | null {
  if (!dto) {
    return null;
  }

  return {
    rateKind: financingCode(FINANCING_RATE_KINDS, dto.rateKind),
    rateSource: financingCode(FINANCING_RATE_SOURCES, dto.rateSource),
    rateType: financingCode(FINANCING_RATE_TYPES, dto.rateType),
    amortizationMethod: financingCode(AMORTIZATION_METHODS, dto.amortizationMethod),
    promotion: financingCode(PROMOTION_KINDS, dto.promotion),
    promotionInstallments: dto.promotionInstallments ?? null,
    promotionAnnualRate: dto.promotionAnnualRate ?? null,
    projectionIncomplete: dto.projectionIncomplete === true,
    // Lo desconocido se trata como confirmado: nunca se pide confirmar algo que el backend no marcó.
    scheduleStatus: dto.scheduleStatus === 'pendingBankConfirmation' ? 'pendingBankConfirmation' : 'confirmed',
  };
}
