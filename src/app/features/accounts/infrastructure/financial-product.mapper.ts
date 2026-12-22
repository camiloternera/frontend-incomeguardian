import {
  ALERT_LEVELS,
  ALERT_LIMITS,
  AccountProducts,
  AppliedParameter,
  ESTIMATE_REASONS,
  EXCLUSION_REASONS,
  EXEMPTION_KINDS,
  FINANCIAL_PRODUCTS,
  FinancialInstitution,
  FinancialParameter,
  FinancialProductOption,
  INFORMATION_STATUSES,
  INSTITUTION_KINDS,
  InformationStatus,
  LIMIT_LEVELS,
  LimitUsage,
  LowAmountAlert,
  LowAmountStatus,
  LowAmountSummary,
  MOVEMENT_DIRECTIONS,
  MOVEMENT_KINDS,
  knownCode,
} from '../domain/financial-product';
import {
  AccountProductsDto,
  AppliedParameterDto,
  FinancialInstitutionDto,
  FinancialParameterDto,
  FinancialProductDto,
  LimitUsageDto,
  LowAmountAlertDto,
  LowAmountStatusDto,
  LowAmountSummaryDto,
} from './financial-product.dto';

/**
 * Traduce las respuestas de la fase 08 al dominio. No calcula nada: los límites, porcentajes y niveles llegan del
 * backend. Un uso con un nivel desconocido se descarta (se muestra como no disponible) en vez de inventar el nivel.
 */

export function toInstitution(dto: FinancialInstitutionDto): FinancialInstitution {
  return {
    id: dto.id,
    name: dto.name,
    kind: knownCode(INSTITUTION_KINDS, dto.kind) ?? 'other',
    isGlobal: dto.isGlobal,
    isActive: dto.isActive,
  };
}

/** Un producto que la app no conoce no se ofrece. */
export function toProductOptions(dtos: FinancialProductDto[]): FinancialProductOption[] {
  return dtos.flatMap((dto): FinancialProductOption[] => {
    const code = knownCode(FINANCIAL_PRODUCTS, dto.code);

    return code ? [{ code, forCreditCards: dto.forCreditCards, hasLowAmountLimits: dto.hasLowAmountLimits }] : [];
  });
}

export function toParameter(dto: FinancialParameterDto): FinancialParameter {
  return {
    id: dto.id,
    countryCode: dto.countryCode,
    code: dto.code,
    value: dto.value,
    unit: dto.unit,
    effectiveFrom: dto.effectiveFrom,
    effectiveTo: dto.effectiveTo ?? null,
    sourceReference: dto.sourceReference,
    sourceUrl: dto.sourceUrl ?? null,
  };
}

export function toAccountProducts(dto: AccountProductsDto): AccountProducts {
  return {
    accountId: dto.accountId,
    currentProduct: knownCode(FINANCIAL_PRODUCTS, dto.currentProduct),
    periods: (dto.periods ?? []).map((period) => ({
      id: period.id,
      product: knownCode(FINANCIAL_PRODUCTS, period.product),
      effectiveFrom: period.effectiveFrom,
      effectiveTo: period.effectiveTo ?? null,
      isCurrent: period.isCurrent,
    })),
  };
}

export function toUsage(dto: LimitUsageDto | null | undefined): LimitUsage | null {
  const level = dto ? knownCode(LIMIT_LEVELS, dto.level) : null;

  if (!dto || !level) {
    return null;
  }

  return {
    limit: dto.limit,
    used: dto.used,
    remaining: dto.remaining,
    excess: dto.excess,
    usedPercent: dto.usedPercent,
    level,
  };
}

export function toAlert(dto: LowAmountAlertDto): LowAmountAlert {
  return {
    code: dto.code,
    limit: knownCode(ALERT_LIMITS, dto.limit),
    level: knownCode(ALERT_LEVELS, dto.level) ?? 'info',
    message: dto.message ?? '',
  };
}

function toInformationStatus(value: string | null | undefined): InformationStatus {
  // Un estado desconocido no se presenta como completo.
  return knownCode(INFORMATION_STATUSES, value) ?? 'incomplete';
}

function toAppliedParameter(dto: AppliedParameterDto): AppliedParameter {
  return {
    code: dto.code,
    value: dto.value,
    unit: dto.unit,
    effectiveFrom: dto.effectiveFrom,
    effectiveTo: dto.effectiveTo ?? null,
    sourceReference: dto.sourceReference,
    sourceUrl: dto.sourceUrl ?? null,
  };
}

export function toLowAmountSummary(dto: LowAmountSummaryDto | null | undefined): LowAmountSummary | null {
  if (!dto) {
    return null;
  }

  return {
    year: dto.year,
    month: dto.month,
    balance: toUsage(dto.balance),
    debits: toUsage(dto.debits),
    informationStatus: toInformationStatus(dto.informationStatus),
    parametersAvailable: dto.parametersAvailable,
    isEstimated: dto.isEstimated,
    alerts: (dto.alerts ?? []).map(toAlert),
  };
}

export function toLowAmountStatus(dto: LowAmountStatusDto): LowAmountStatus {
  const balance = dto.balance;
  const debits = dto.debits;

  return {
    accountId: dto.accountId,
    accountName: dto.accountName,
    currency: dto.currency,
    year: dto.year,
    month: dto.month,
    product: knownCode(FINANCIAL_PRODUCTS, dto.product),
    applies: dto.applies,
    windows: (dto.windows ?? []).map((window) => ({ from: window.from, to: window.to })),
    informationFrom: dto.informationFrom,
    informationStatus: toInformationStatus(dto.informationStatus),
    parametersAvailable: dto.parametersAvailable,
    missingParameters: dto.missingParameters ?? [],
    isEstimated: dto.isEstimated,
    estimateReasons: (dto.estimateReasons ?? []).flatMap((reason) => {
      const known = knownCode(ESTIMATE_REASONS, reason);

      return known ? [known] : [];
    }),
    parameters: (dto.parameters ?? []).map(toAppliedParameter),
    balance: balance
      ? {
          referenceDate: balance.referenceDate,
          currentBalance: balance.currentBalance,
          exemptBalance: balance.exemptBalance,
          eligibleBalance: balance.eligibleBalance,
          peakEligibleBalance: balance.peakEligibleBalance,
          peakDate: balance.peakDate ?? null,
          maximumBalance: balance.maximumBalance ?? null,
          usage: toUsage(balance.usage),
          exceededDuringMonth: balance.exceededDuringMonth,
        }
      : null,
    debits: debits
      ? {
          recorded: debits.recorded,
          baseline: debits.baseline,
          baselineReferenceDate: debits.baselineReferenceDate ?? null,
          exempt: debits.exempt,
          total: debits.total,
          maximumMonthlyDebits: debits.maximumMonthlyDebits ?? null,
          usage: toUsage(debits.usage),
          breakdown: {
            expenses: debits.breakdown?.expenses ?? 0,
            transfers: debits.breakdown?.transfers ?? 0,
            cardPayments: debits.breakdown?.cardPayments ?? 0,
            charges: debits.breakdown?.charges ?? 0,
            taxes: debits.breakdown?.taxes ?? 0,
          },
        }
      : null,
    // Un movimiento con un sentido desconocido se omite: no se sabe si suma o no.
    movements: (dto.movements ?? []).flatMap((movement) => {
      const direction = knownCode(MOVEMENT_DIRECTIONS, movement.direction);

      return direction
        ? [
            {
              transactionId: movement.transactionId,
              date: movement.date,
              direction,
              kind: knownCode(MOVEMENT_KINDS, movement.kind),
              description: movement.description ?? null,
              amount: movement.amount,
              countsForDebits: movement.countsForDebits,
              exclusionReason: knownCode(EXCLUSION_REASONS, movement.exclusionReason),
              exemption: knownCode(EXEMPTION_KINDS, movement.exemption),
            },
          ]
        : [];
    }),
    baseline: dto.baseline
      ? {
          id: dto.baseline.id,
          year: dto.baseline.year,
          month: dto.baseline.month,
          amount: dto.baseline.amount,
          referenceDate: dto.baseline.referenceDate,
          note: dto.baseline.note ?? null,
        }
      : null,
    alerts: (dto.alerts ?? []).map(toAlert),
    gmf: dto.gmf
      ? {
          treatment: dto.gmf.treatment,
          operationalDebits: dto.gmf.operationalDebits ?? null,
          taxEligibleDebits: dto.gmf.taxEligibleDebits ?? null,
          gmfCharged: dto.gmf.gmfCharged,
          estimatedGmf: dto.gmf.estimatedGmf,
          specialExemptionLimit: dto.gmf.specialExemptionLimit ?? null,
          specialExemptionRemaining: dto.gmf.specialExemptionRemaining ?? null,
          operationalRemaining: dto.gmf.operationalRemaining ?? null,
          isComplete: dto.gmf.isComplete,
        }
      : null,
  };
}
