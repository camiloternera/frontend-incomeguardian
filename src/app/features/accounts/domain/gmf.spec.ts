import { awaitsConfirmation, claimsGeneral, treatmentAllowed } from './gmf';

describe('gmf domain', () => {
  it('knows which treatments claim the general exemption', () => {
    expect(claimsGeneral('generalExemption')).toBe(true);
    expect(claimsGeneral('lowAmountSpecialAndGeneral')).toBe(true);
    expect(claimsGeneral('lowAmountSpecialExemption')).toBe(false);
    expect(claimsGeneral('taxed')).toBe(false);
    expect(claimsGeneral('unknown')).toBe(false);
  });

  it('filters the treatments the product does not allow', () => {
    const savings = { generalExemption: true, lowAmountSpecialExemption: false, notApplicable: false };
    const lowAmount = { generalExemption: true, lowAmountSpecialExemption: true, notApplicable: false };

    expect(treatmentAllowed('generalExemption', savings)).toBe(true);
    expect(treatmentAllowed('lowAmountSpecialExemption', savings)).toBe(false);
    expect(treatmentAllowed('lowAmountSpecialAndGeneral', savings)).toBe(false);
    expect(treatmentAllowed('lowAmountSpecialAndGeneral', lowAmount)).toBe(true);
    expect(treatmentAllowed('notApplicable', savings)).toBe(false);
    // Gravada y desconocido siempre se pueden registrar.
    expect(treatmentAllowed('taxed', savings)).toBe(true);
    expect(treatmentAllowed('unknown', savings)).toBe(true);
  });

  it('awaits confirmation only for a pending positive or unknown estimate', () => {
    const pending = { status: 'pending' as const, amount: null, chargeId: null, estimatedAtConfirmation: null, difference: null, chargeTransactionId: null, refundsReceived: 0, refundsExpected: 0 };

    expect(awaitsConfirmation({ status: 'estimated', estimatedGmf: 2676.4, confirmation: pending })).toBe(true);
    expect(awaitsConfirmation({ status: 'unknown', estimatedGmf: null, confirmation: pending })).toBe(true);
    expect(awaitsConfirmation({ status: 'estimated', estimatedGmf: 0, confirmation: pending })).toBe(false);
    expect(awaitsConfirmation({ status: 'exempt', estimatedGmf: 0, confirmation: pending })).toBe(false);
    expect(awaitsConfirmation({ status: 'estimated', estimatedGmf: 10, confirmation: { ...pending, status: 'confirmed' } })).toBe(false);
  });
});
