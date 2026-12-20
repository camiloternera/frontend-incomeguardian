import {
  INTEREST_STATUSES,
  STATEMENT_STATUSES,
  canConfirmItemInterest,
  canPayStatement,
  isStatementStatus,
  isValidBilledInterest,
  toInterestStatus,
} from './card-statement';

describe('card statement', () => {
  it('recognizes every known status, upcoming included', () => {
    expect(STATEMENT_STATUSES.every((status) => isStatementStatus(status))).toBe(true);
    expect(isStatementStatus('upcoming')).toBe(true);
    expect(isStatementStatus('frozen')).toBe(false);
    expect(isStatementStatus(null)).toBe(false);
  });

  it.each(['open', 'due', 'partial', 'overdue'] as const)('can pay a %s statement with a balance due', (status) => {
    expect(canPayStatement({ status, balanceDue: 1000 })).toBe(true);
  });

  it('cannot pay a statement with nothing due', () => {
    expect(canPayStatement({ status: 'paid', balanceDue: 0 })).toBe(false);
    expect(canPayStatement({ status: 'due', balanceDue: 0 })).toBe(false);
  });

  it('cannot pay an upcoming statement even with installments scheduled', () => {
    expect(canPayStatement({ status: 'upcoming', balanceDue: 101500 })).toBe(false);
  });

  describe('interest (phase 06)', () => {
    it('keeps every known interest status and treats anything else as projected, never as confirmed', () => {
      expect(INTEREST_STATUSES.map(toInterestStatus)).toEqual(['projected', 'pendingConfirmation', 'confirmed']);
      expect(toInterestStatus('billed')).toBe('projected');
      expect(toInterestStatus(undefined)).toBe('projected');
      expect(toInterestStatus(null)).toBe('projected');
    });

    it('accepts 0 (the bank charged no interest) and up to 3 decimals', () => {
      expect(isValidBilledInterest(0)).toBe(true);
      expect(isValidBilledInterest(42500)).toBe(true);
      expect(isValidBilledInterest(1234.567)).toBe(true);
    });

    it('rejects an empty, negative or over-precise interest', () => {
      expect(isValidBilledInterest(null)).toBe(false);
      expect(isValidBilledInterest(-1)).toBe(false);
      expect(isValidBilledInterest(1.2345)).toBe(false);
      expect(isValidBilledInterest(Number.NaN)).toBe(false);
      expect(isValidBilledInterest(Number.POSITIVE_INFINITY)).toBe(false);
    });

    it('confirms the interest of purchases and advances with an installment id, not of fees', () => {
      expect(canConfirmItemInterest({ installmentId: 801, kind: 'purchase' })).toBe(true);
      expect(canConfirmItemInterest({ installmentId: 802, kind: 'advance' })).toBe(true);
      expect(canConfirmItemInterest({ installmentId: 803, kind: 'fee' })).toBe(false);
      // Backend anterior a la fase 06: sin id no hay a qué confirmar.
      expect(canConfirmItemInterest({ installmentId: 0, kind: 'purchase' })).toBe(false);
    });
  });
});
