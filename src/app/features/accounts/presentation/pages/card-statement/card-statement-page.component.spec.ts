import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { LanguageService } from '@core/i18n/language.service';
import { Account } from '../../../domain/account';
import { AccountError, AccountErrorCode } from '../../../domain/account-error';
import { CardStatement } from '../../../domain/card-statement';
import { FakeAccountRepository, fakeAccountsRoutes } from '../../account-repository.fake';

/** Tarjeta activa con deuda, en pesos. */
const CARD: Account = {
  id: 9,
  name: 'Visa Oro',
  kind: 'credit_card',
  accountKindId: 2,
  initialBalance: -150000,
  currentBalance: -400000,
  currency: 'COP',
  currencyId: 1,
  isActive: true,
  hasTransactions: true,
  openingDate: '2026-09-01T00:00:00Z',
  creditLimit: 2000000,
  statementDay: 15,
  paymentDay: 5,
  availableCredit: 1600000,
  nextStatementDate: '2026-11-15',
  nextPaymentDueDate: '2026-12-05',
  isCushion: false,
  financialInstitutionId: null,
  financialInstitution: null,
  financialProduct: null,
  lowAmount: null,
  warnings: [],
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: null,
};

/** Extracto vencido parcialmente: saldo anterior, dos cuotas y un pago repartido. */
const STATEMENT: CardStatement = {
  accountId: 9,
  month: { year: 2026, month: 10 },
  statementDay: 15,
  periodStart: '2026-09-16',
  periodEnd: '2026-10-15',
  paymentDueDate: '2026-11-05',
  total: 251500,
  paymentsTotal: 100000,
  balanceDue: 151500,
  status: 'partial',
  openingDebt: 150000,
  items: [
    {
      transactionId: 41,
      kind: 'purchase',
      description: 'Televisor',
      categoryName: 'Hogar',
      purchaseDate: '2026-09-20',
      number: 2,
      installments: 6,
      principal: 50000,
      interest: 1500,
      amount: 51500,
      installmentId: 401,
      dueDate: '2026-11-05',
      billedInterest: null,
      interestDifference: null,
      interestStatus: 'pendingConfirmation',
      coveredByStatement: false,
      total: 51500,
    },
    {
      transactionId: 42,
      kind: 'purchase',
      description: null,
      categoryName: null,
      purchaseDate: '2026-10-02',
      number: 1,
      installments: 1,
      principal: 50000,
      interest: 0,
      amount: 50000,
      installmentId: 402,
      dueDate: '2026-11-05',
      billedInterest: null,
      interestDifference: null,
      interestStatus: 'pendingConfirmation',
      coveredByStatement: false,
      total: 50000,
    },
  ],
  payments: [
    {
      transactionId: 70,
      date: '2026-10-28T15:00:00Z',
      fromAccountId: 2,
      fromAccountName: 'Bancolombia',
      paymentAmount: 300000,
      appliedAmount: 100000,
    },
    {
      transactionId: 71,
      date: '2026-10-30T15:00:00Z',
      fromAccountId: 2,
      fromAccountName: 'Nequi',
      paymentAmount: 20000,
      appliedAmount: 20000,
    },
  ],
  previous: { year: 2026, month: 9 },
  next: null,
  interest: {
    status: 'pendingConfirmation',
    projected: 1500,
    confirmed: 0,
    estimated: 1500,
    individuallyConfirmed: 0,
    statementBilledInterest: null,
    unallocated: 0,
    difference: null,
    statementConfirmedAt: null,
  },
  principal: 100000,
  fees: 0,
  projectedTotal: 251500,
  confirmedTotal: null,
  isEstimated: true,
  canConfirmInterest: false,
};

describe('CardStatementPageComponent', () => {
  let fake: FakeAccountRepository;

  beforeEach(async () => {
    localStorage.clear();
    fake = new FakeAccountRepository();
    fake.accounts.push(CARD);
    fake.statementResult = STATEMENT;
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter([...fakeAccountsRoutes(fake), { path: '**', children: [] }])],
    }).compileComponents();
  });

  async function open(url: string) {
    const harness = await RouterTestingHarness.create(url);

    return { harness, element: harness.routeNativeElement as HTMLElement };
  }

  function byTestId(element: HTMLElement, testId: string): HTMLElement | null {
    return element.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  it('asks for the next statement when the URL has no month', async () => {
    await open('/accounts/9/statement');

    expect(fake.lastStatementMonth).toBeUndefined();
  });

  it('asks for the month of the URL and ignores a malformed one', async () => {
    const { harness } = await open('/accounts/9/statement?month=2026-10');
    expect(fake.lastStatementMonth).toEqual({ year: 2026, month: 10 });

    await harness.navigateByUrl('/accounts/9/statement?month=2026-13');
    expect(fake.lastStatementMonth).toBeUndefined();
  });

  it('shows the status, the amounts and the installments of the statement', async () => {
    const { element } = await open('/accounts/9/statement?month=2026-10');

    expect(element.querySelector('h1')?.textContent).toContain('Visa Oro statement');
    expect(byTestId(element, 'statement-month')?.textContent).toContain('October 2026');
    expect(byTestId(element, 'statement-balance-due')?.textContent).toContain('151,500');
    expect(byTestId(element, 'statement-status')?.textContent).toContain('Partly paid');
    expect(byTestId(element, 'statement-total')?.textContent).toContain('251,500');
    expect(byTestId(element, 'statement-paid')?.textContent).toContain('100,000');

    const items = byTestId(element, 'statement-items')!;
    expect(items.textContent).toContain('Televisor');
    expect(items.textContent).toContain('2 of 6');
    expect(items.textContent).toContain('No description');
    expect(items.querySelector('a[href="/transactions/41"]')).toBeTruthy();
    expect(byTestId(element, 'statement-empty')).toBeNull();
  });

  it('shows the previous balance only on the statement that has it', async () => {
    const { harness, element } = await open('/accounts/9/statement?month=2026-10');
    expect(byTestId(element, 'statement-opening-debt')?.textContent).toContain('Previous balance');

    fake.statementResult = { ...STATEMENT, openingDebt: 0 };
    await harness.navigateByUrl('/accounts/9/statement?month=2026-09');
    expect(byTestId(element, 'statement-opening-debt')).toBeNull();
  });

  it('shows the previous balance in Spanish', async () => {
    TestBed.inject(LanguageService).setLanguage('es-CO');
    const { element } = await open('/accounts/9/statement?month=2026-10');

    expect(byTestId(element, 'statement-opening-debt')?.textContent).toContain('Saldo anterior');
  });

  it('shows an empty statement when it has no purchases nor previous balance', async () => {
    fake.statementResult = { ...STATEMENT, items: [], openingDebt: 0 };
    const { element } = await open('/accounts/9/statement');

    expect(byTestId(element, 'statement-empty')?.textContent).toContain('This statement has no purchases.');
    expect(byTestId(element, 'statement-items')).toBeNull();
  });

  it('lists the payments and says when only part of a payment went to this statement', async () => {
    const { element } = await open('/accounts/9/statement?month=2026-10');
    const [split, whole] = [...byTestId(element, 'statement-payments')!.querySelectorAll('li')].map(
      (item) => item.textContent ?? '',
    );

    expect(split).toContain('Transfer from Bancolombia');
    expect(split).toContain('(from a COP\u00A0300,000 payment)');
    expect(split).toContain('100,000');
    expect(whole).toContain('Transfer from Nequi');
    expect(whole).not.toContain('from a');
  });

  it('hides the payments when there are none', async () => {
    fake.statementResult = { ...STATEMENT, payments: [] };
    const { element } = await open('/accounts/9/statement');

    expect(byTestId(element, 'statement-payments')).toBeNull();
  });

  it('enables the arrows according to the neighbor statements', async () => {
    const { harness, element } = await open('/accounts/9/statement?month=2026-10');

    expect((byTestId(element, 'statement-previous') as HTMLButtonElement).disabled).toBe(false);
    expect((byTestId(element, 'statement-next') as HTMLButtonElement).disabled).toBe(true);

    fake.statementResult = { ...STATEMENT, previous: null, next: { year: 2026, month: 11 } };
    await harness.navigateByUrl('/accounts/9/statement?month=2026-09');

    expect((byTestId(element, 'statement-previous') as HTMLButtonElement).disabled).toBe(true);
    expect((byTestId(element, 'statement-next') as HTMLButtonElement).disabled).toBe(false);
  });

  it('moves to another month with ?month=', async () => {
    fake.statementResult = { ...STATEMENT, next: { year: 2026, month: 11 } };
    const { harness, element } = await open('/accounts/9/statement?month=2026-10');

    byTestId(element, 'statement-previous')!.click();
    await harness.fixture.whenStable();
    harness.detectChanges();

    expect(TestBed.inject(Router).url).toBe('/accounts/9/statement?month=2026-09');
    expect(fake.lastStatementMonth).toEqual({ year: 2026, month: 9 });

    byTestId(element, 'statement-next')!.click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/accounts/9/statement?month=2026-11');
    expect(fake.lastStatementMonth).toEqual({ year: 2026, month: 11 });
  });

  it('links the payment to the transfer form with the card, the month and the amount due', async () => {
    const { element } = await open('/accounts/9/statement?month=2026-10');
    const pay = byTestId(element, 'statement-pay')!;

    expect(pay.textContent).toContain('Pay COP\u00A0151,500');
    const url = new URL(pay.getAttribute('href')!, 'http://localhost');
    expect(url.pathname).toBe('/transactions/new/transfer');
    expect(url.searchParams.get('payCard')).toBe('9');
    expect(url.searchParams.get('statement')).toBe('2026-10');
    expect(url.searchParams.get('due')).toBe('151500');
  });

  it('does not offer to pay a statement with nothing due', async () => {
    fake.statementResult = { ...STATEMENT, balanceDue: 0, status: 'paid' };
    const { element } = await open('/accounts/9/statement');

    expect(byTestId(element, 'statement-pay')).toBeNull();
    expect(byTestId(element, 'statement-status')?.textContent).toContain('Paid');
  });

  it('does not offer to pay from a deactivated card', async () => {
    fake.accounts = fake.accounts.map((account) => (account.id === 9 ? { ...account, isActive: false } : account));
    const { element } = await open('/accounts/9/statement');

    expect(byTestId(element, 'statement-summary')).toBeTruthy();
    expect(byTestId(element, 'statement-pay')).toBeNull();
  });

  it('says when an open statement has not closed yet', async () => {
    fake.statementResult = { ...STATEMENT, status: 'open' };
    const { element } = await open('/accounts/9/statement');

    expect(element.textContent).toContain("This statement hasn't closed yet");
  });

  it('treats an account that is not a card as not found', async () => {
    const { element } = await open('/accounts/2/statement');

    expect(byTestId(element, 'statement-not-found')).toBeTruthy();
    expect(fake.lastStatementMonth).toBeUndefined();
  });

  it('treats a missing account as not found', async () => {
    const { element } = await open('/accounts/404/statement');

    expect(byTestId(element, 'statement-not-found')?.textContent).toContain('Statement not available');
  });

  it('treats ACCOUNT_NOT_CREDIT_CARD from the statement as not found', async () => {
    const statement = fake.statement.bind(fake);
    fake.statement = (id, month) => {
      fake.failWith = new AccountError('Not a card', AccountErrorCode.NotCreditCard);
      return statement(id, month);
    };
    const { element } = await open('/accounts/9/statement');

    expect(byTestId(element, 'statement-not-found')).toBeTruthy();
  });

  it('shows any other error with a retry', async () => {
    const statement = fake.statement.bind(fake);
    let fail = true;
    fake.statement = (id, month) => {
      if (fail) {
        fake.failWith = new AccountError('Server down');
        fail = false;
      }
      return statement(id, month);
    };
    const { harness, element } = await open('/accounts/9/statement');

    expect(byTestId(element, 'load-error')?.textContent).toContain('Server down');

    byTestId(element, 'retry')!.click();
    harness.detectChanges();

    expect(byTestId(element, 'statement-summary')).toBeTruthy();
  });
  describe('an upcoming statement', () => {
    const UPCOMING: CardStatement = {
      ...STATEMENT,
      month: { year: 2026, month: 12 },
      periodStart: '2026-11-16',
      periodEnd: '2026-12-15',
      paymentDueDate: '2027-01-05',
      status: 'upcoming',
      openingDebt: 0,
      paymentsTotal: 0,
      payments: [],
      balanceDue: 101500,
    };

    it('shows when its cycle starts and does not offer to pay it', async () => {
      fake.statementResult = UPCOMING;
      const { element } = await open('/accounts/9/statement?month=2026-12');

      expect(byTestId(element, 'statement-status')?.textContent).toContain('Upcoming · starts Nov 16');
      expect(byTestId(element, 'statement-pay')).toBeNull();
      const note = byTestId(element, 'statement-upcoming-note')?.textContent ?? '';
      expect(note).toContain("This statement hasn't started yet: its cycle begins November 16");
      expect(note).toContain('by January 5');
      expect(element.textContent).not.toContain("This statement hasn't closed yet");
    });

    it('has no upcoming note on other statements', async () => {
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(byTestId(element, 'statement-upcoming-note')).toBeNull();
    });

    it('translates it into Spanish', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      fake.statementResult = UPCOMING;
      const { element } = await open('/accounts/9/statement?month=2026-12');

      expect(byTestId(element, 'statement-status')?.textContent).toContain('Próximo · empieza el 16 nov');
      const note = byTestId(element, 'statement-upcoming-note')?.textContent ?? '';
      expect(note).toContain('Este extracto aún no empieza: su ciclo arranca el 16 de noviembre');
      expect(note).toContain('hasta el 5 de enero');
    });
  });
  describe('dates with the month in words', () => {
    it('writes the period, the due date and the payments in English', async () => {
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(element.textContent).toContain('Sep 16 – Oct 15, 2026 · closes on day 15');
      expect(byTestId(element, 'statement-due-date')?.textContent?.trim()).toBe('Nov 5, 2026');
      expect(byTestId(element, 'statement-payments')?.textContent).toContain('on Oct 28, 2026');
    });

    it('writes them in Spanish without numeric dates', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(byTestId(element, 'statement-due-date')?.textContent?.trim()).toBe('5 nov 2026');
      expect(element.textContent).toContain('15 oct 2026');
      expect(element.textContent).not.toMatch(/\d{1,2}\/\d{1,2}\/\d{4}/);
    });

    it('writes the day of the cut inside the open note', async () => {
      fake.statementResult = { ...STATEMENT, status: 'open' };
      const { element } = await open('/accounts/9/statement');

      expect(element.textContent).toContain('purchases you make through October 15 are added here');
    });

    it('writes the day of the cut inside the open note in Spanish', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      fake.statementResult = { ...STATEMENT, status: 'open' };
      const { element } = await open('/accounts/9/statement');

      expect(element.textContent).toContain('15 de octubre');
    });
  });

  describe('advances and their fees', () => {
    const [purchase] = STATEMENT.items;

    beforeEach(() => {
      fake.statementResult = {
        ...STATEMENT,
        items: [
          purchase,
          { ...purchase, transactionId: 50, kind: 'advance', description: 'Avance viaje', categoryName: 'Avance de tarjeta' },
          { ...purchase, transactionId: 51, kind: 'fee', description: null, categoryName: 'Comisiones bancarias' },
          { ...purchase, transactionId: 52, kind: 'fee', description: 'Comisión avance', categoryName: 'Comisiones bancarias' },
        ],
      };
    });

    /** Fila del extracto que enlaza a ese movimiento. */
    function row(element: HTMLElement, id: number): HTMLElement {
      return byTestId(element, 'statement-items')!.querySelector(`a[href="/transactions/${id}"]`)!.closest('tr')!;
    }

    function kind(element: HTMLElement, id: number): string | null {
      return row(element, id).querySelector('[data-testid="statement-item-kind"]')?.textContent?.trim() ?? null;
    }

    it('marks the advances and the fees, not the purchases', async () => {
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(kind(element, 41)).toBeNull();
      expect(kind(element, 50)).toBe('Advance');
      expect(kind(element, 51)).toBe('Fee');
    });

    it('names a fee without description by its category', async () => {
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(row(element, 51).querySelector('a')?.textContent?.trim()).toBe('Comisiones bancarias');
      expect(row(element, 52).querySelector('a')?.textContent?.trim()).toBe('Comisión avance');
      expect(row(element, 50).querySelector('a')?.textContent?.trim()).toBe('Avance viaje');
    });

    it('keeps "No description" for a purchase without description, even with a category', async () => {
      fake.statementResult = {
        ...STATEMENT,
        items: [{ ...purchase, transactionId: 53, description: null, categoryName: 'Hogar' }],
      };
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(row(element, 53).querySelector('a')?.textContent?.trim()).toBe('No description');
    });

    it('marks them in Spanish', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(kind(element, 50)).toBe('Avance');
      expect(kind(element, 51)).toBe('Comisión');
    });
  });


  describe('interest reconciliation (phase 06)', () => {
    const [televisor, other] = STATEMENT.items;

    /** Extracto cortado y abierto: la primera cuota confirmada (con diferencia), la segunda pendiente. */
    const CONFIRMABLE: CardStatement = {
      ...STATEMENT,
      canConfirmInterest: true,
      items: [
        { ...televisor, billedInterest: 2000, interestDifference: 500, interestStatus: 'confirmed', total: 52000 },
        { ...other, interest: 1200, amount: 51200, total: 51200 },
      ],
      interest: { ...STATEMENT.interest, projected: 2700, confirmed: 2000, estimated: 1200, individuallyConfirmed: 2000, difference: 500 },
    };

    function row(element: HTMLElement, installmentId: number): HTMLElement {
      return byTestId(element, `statement-item-${installmentId}`)!;
    }

    function inRow(element: HTMLElement, installmentId: number, testId: string): HTMLElement | null {
      return row(element, installmentId).querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    }

    function typeInterest(element: HTMLElement, value: string): void {
      const input = element.querySelector<HTMLInputElement>('[data-testid="interest-editor-input"]')!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }

    async function save(harness: RouterTestingHarness, element: HTMLElement): Promise<void> {
      element.querySelector<HTMLButtonElement>('[data-testid="interest-editor-save"]')!.click();
      await harness.fixture.whenStable();
      harness.detectChanges();
    }

    it('shows the projected and the billed interest, the difference, the current total and the due date', async () => {
      fake.statementResult = CONFIRMABLE;
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(inRow(element, 401, 'statement-item-projected')?.textContent).toContain('1,500');
      expect(inRow(element, 401, 'statement-item-billed')?.textContent).toContain('2,000');
      expect(inRow(element, 401, 'statement-item-difference')?.textContent).toContain('+');
      expect(inRow(element, 401, 'statement-item-difference')?.textContent).toContain('500');
      expect(inRow(element, 401, 'statement-item-total')?.textContent).toContain('52,000');
      expect(inRow(element, 401, 'statement-item-due')?.textContent).toContain('due Nov 5');
      expect(inRow(element, 402, 'statement-item-billed')?.textContent?.trim()).toBe('—');
      expect(inRow(element, 402, 'statement-item-difference')?.textContent?.trim()).toBe('—');
    });

    it('labels each interest status with text and explains it in a tooltip', async () => {
      fake.statementResult = {
        ...CONFIRMABLE,
        items: [...CONFIRMABLE.items, { ...other, installmentId: 403, transactionId: 43, interestStatus: 'projected' }],
      };
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(inRow(element, 401, 'statement-item-interest-status')?.textContent?.trim()).toBe('Confirmed');
      expect(inRow(element, 402, 'statement-item-interest-status')?.textContent?.trim()).toBe('Pending confirmation');
      expect(inRow(element, 403, 'statement-item-interest-status')?.textContent?.trim()).toBe('Projected');
      const tooltip = inRow(element, 402, 'info-tooltip-panel');
      expect(tooltip?.textContent).toContain('confirm the interest with your bank statement');
      expect(inRow(element, 403, 'info-tooltip-panel')?.textContent).toContain('IncomeGuardian estimate');
    });

    it('summarizes principal, fees, confirmed and estimated interest and never shows an estimated total as exact', async () => {
      fake.statementResult = { ...CONFIRMABLE, fees: 15000 };
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(byTestId(element, 'statement-principal')?.textContent).toContain('100,000');
      expect(byTestId(element, 'statement-fees')?.textContent).toContain('15,000');
      expect(byTestId(element, 'statement-interest-confirmed')?.textContent).toContain('2,000');
      expect(byTestId(element, 'statement-interest-estimated')?.textContent).toContain('Estimated interest (unconfirmed)');
      expect(byTestId(element, 'statement-interest-estimated')?.textContent).toContain('1,200');
      expect(byTestId(element, 'statement-projected-total')?.textContent).toContain('251,500');
      expect(byTestId(element, 'statement-current-total')?.textContent).toContain('Total (estimated)');
      expect(byTestId(element, 'statement-pending')?.textContent).toContain('Pending (estimated)');
      expect(byTestId(element, 'statement-total-estimated')?.textContent).toContain('Estimated');
      expect(byTestId(element, 'statement-balance-estimated')).toBeTruthy();
      expect(byTestId(element, 'statement-interest-status')?.textContent?.trim()).toBe('Pending confirmation');
    });

    it('presents a fully confirmed statement as confirmed, without estimate labels', async () => {
      fake.statementResult = {
        ...CONFIRMABLE,
        isEstimated: false,
        confirmedTotal: 252000,
        interest: { ...CONFIRMABLE.interest, status: 'confirmed', estimated: 0 },
      };
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(byTestId(element, 'statement-current-total')?.textContent).toContain('Confirmed total');
      expect(byTestId(element, 'statement-total-estimated')).toBeNull();
      expect(byTestId(element, 'statement-balance-estimated')).toBeNull();
    });

    it('offers no confirmation while the statement cannot be confirmed (not cut yet or closed month)', async () => {
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(byTestId(element, 'statement-item-confirm')).toBeNull();
      expect(byTestId(element, 'statement-interest-confirm')).toBeNull();
      // Cortado pero con el mes cerrado: se explica por qué no se puede confirmar.
      expect(byTestId(element, 'statement-interest-note')?.textContent).toContain('its month is closed');
    });

    it('confirms the interest of an installment with 0 (no interest charged) and reloads the statement', async () => {
      fake.statementResult = CONFIRMABLE;
      const { harness, element } = await open('/accounts/9/statement?month=2026-10');
      const loads = fake.statementCalls;

      const confirm = inRow(element, 402, 'statement-item-confirm') as HTMLButtonElement;
      expect(confirm.textContent?.trim()).toBe('Confirm interest');
      expect(confirm.getAttribute('aria-label')).toBe('Confirm interest of No description, installment 1');
      confirm.click();
      harness.detectChanges();

      const editor = byTestId(element, 'interest-editor')!;
      const input = editor.querySelector<HTMLInputElement>('input')!;
      expect(document.activeElement).toBe(input);
      expect(editor.querySelector(`label[for="${input.id}"]`)?.textContent).toContain('Billed interest of No description, installment 1');
      expect(editor.textContent).toContain('Enter 0 if the bank charged no interest.');

      typeInterest(element, '0');
      await save(harness, element);

      expect(fake.interestCalls).toEqual([{ action: 'confirmInstallment', accountId: 9, target: 402, billedInterest: 0 }]);
      expect(fake.statementCalls).toBe(loads + 1);
      expect(byTestId(element, 'interest-editor')).toBeNull();
    });

    it('validates the amount before sending it', async () => {
      fake.statementResult = CONFIRMABLE;
      const { harness, element } = await open('/accounts/9/statement?month=2026-10');

      (inRow(element, 402, 'statement-item-confirm') as HTMLButtonElement).click();
      harness.detectChanges();
      await save(harness, element);

      const error = byTestId(element, 'interest-editor-error')!;
      expect(error.getAttribute('role')).toBe('alert');
      expect(error.textContent).toContain('Enter an amount of 0 or more, with at most 3 decimals.');
      expect(fake.interestCalls).toEqual([]);
    });

    it('shows the backend error next to the control and keeps the editor open', async () => {
      fake.statementResult = CONFIRMABLE;
      const { harness, element } = await open('/accounts/9/statement?month=2026-10');

      (inRow(element, 402, 'statement-item-confirm') as HTMLButtonElement).click();
      harness.detectChanges();
      typeInterest(element, '1500');
      fake.failWith = new AccountError('Ese extracto todavía no corta.', AccountErrorCode.InterestNotBilledYet);
      await save(harness, element);

      expect(byTestId(element, 'interest-editor-error')?.textContent).toContain('Ese extracto todavía no corta.');
      expect(byTestId(element, 'interest-editor')).toBeTruthy();
    });

    it('corrects and removes the confirmation of an installment', async () => {
      fake.statementResult = CONFIRMABLE;
      const { harness, element } = await open('/accounts/9/statement?month=2026-10');

      const correct = inRow(element, 401, 'statement-item-confirm') as HTMLButtonElement;
      expect(correct.textContent?.trim()).toBe('Correct interest');
      correct.click();
      harness.detectChanges();
      // Se abre con el valor facturado actual.
      expect(element.querySelector<HTMLInputElement>('[data-testid="interest-editor-input"]')?.value).toBe('2,000');
      typeInterest(element, '2100.5');
      await save(harness, element);

      (inRow(element, 401, 'statement-item-clear') as HTMLButtonElement).click();
      await harness.fixture.whenStable();

      expect(fake.interestCalls).toEqual([
        { action: 'confirmInstallment', accountId: 9, target: 401, billedInterest: 2100.5 },
        { action: 'clearInstallment', accountId: 9, target: 401 },
      ]);
    });

    it('confirms the total interest of the statement without inventing a split between purchases', async () => {
      fake.statementResult = CONFIRMABLE;
      const { harness, element } = await open('/accounts/9/statement?month=2026-10');

      const confirm = byTestId(element, 'statement-interest-confirm') as HTMLButtonElement;
      expect(confirm.textContent?.trim()).toBe('Confirm statement total interest');
      confirm.click();
      harness.detectChanges();
      typeInterest(element, '100000');
      await save(harness, element);

      expect(fake.interestCalls).toEqual([
        { action: 'confirmStatement', accountId: 9, target: { year: 2026, month: 10 }, billedInterest: 100000 },
      ]);
    });

    it('shows the unallocated part and the installments covered by the statement total, and removes it', async () => {
      fake.statementResult = {
        ...CONFIRMABLE,
        items: [CONFIRMABLE.items[0], { ...CONFIRMABLE.items[1], coveredByStatement: true, total: 50000 }],
        interest: {
          ...CONFIRMABLE.interest,
          status: 'confirmed',
          confirmed: 100000,
          estimated: 0,
          statementBilledInterest: 100000,
          unallocated: 98000,
          statementConfirmedAt: '2026-10-20T15:00:00Z',
        },
        isEstimated: false,
      };
      const { harness, element } = await open('/accounts/9/statement?month=2026-10');

      expect(byTestId(element, 'statement-interest-unallocated')?.textContent).toContain('98,000');
      expect(inRow(element, 402, 'statement-item-covered')?.textContent).toContain('Covered by the statement total');
      expect(byTestId(element, 'statement-interest-confirm')?.textContent?.trim()).toBe('Correct statement total interest');

      (byTestId(element, 'statement-interest-clear') as HTMLButtonElement).click();
      await harness.fixture.whenStable();

      expect(fake.interestCalls).toEqual([{ action: 'clearStatement', accountId: 9, target: { year: 2026, month: 10 } }]);
    });

    it('shows the statement total error with role="alert"', async () => {
      fake.statementResult = CONFIRMABLE;
      const { harness, element } = await open('/accounts/9/statement?month=2026-10');

      (byTestId(element, 'statement-interest-confirm') as HTMLButtonElement).click();
      harness.detectChanges();
      typeInterest(element, '1000');
      fake.failWith = new AccountError('Total menor que lo confirmado.', AccountErrorCode.StatementInterestBelowConfirmed);
      await save(harness, element);

      const error = byTestId(element, 'interest-editor-error')!;
      expect(error.getAttribute('role')).toBe('alert');
      expect(error.textContent).toContain('Total menor que lo confirmado.');
    });

    it('translates the reconciliation into Spanish', async () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      fake.statementResult = CONFIRMABLE;
      const { element } = await open('/accounts/9/statement?month=2026-10');

      expect(inRow(element, 402, 'statement-item-interest-status')?.textContent?.trim()).toBe('Pendiente de confirmación');
      expect(inRow(element, 402, 'statement-item-confirm')?.textContent?.trim()).toBe('Confirmar interés');
      expect(inRow(element, 401, 'statement-item-clear')?.textContent?.trim()).toBe('Quitar confirmación');
      expect(byTestId(element, 'statement-interest-confirm')?.textContent?.trim()).toBe('Confirmar interés total del extracto');
      expect(byTestId(element, 'statement-current-total')?.textContent).toContain('Total (estimado)');
    });
  });
});
