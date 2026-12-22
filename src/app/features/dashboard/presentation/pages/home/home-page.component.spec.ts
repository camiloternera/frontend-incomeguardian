import { formatDate } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of } from 'rxjs';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { LanguageService } from '@core/i18n/language.service';
import { FakePeriodRepository, periodYear, provideFakePeriods } from '@features/periods/testing';
import { HomePageComponent } from './home-page.component';
import { provideDashboard } from '../../../dashboard.providers';
import { DashboardError, DashboardErrorCode } from '../../../domain/dashboard-error';
import { Cushion } from '../../../domain/cushion';
import { CushionRepository } from '../../../domain/cushion.repository';
import {
  CategorySpent,
  CurrencyMonth,
  HorizonRequest,
  MonthSummary,
  SummaryMonth,
  monthKey,
  monthOfDay,
  todayInDashboardZone,
} from '../../../domain/month-summary';
import { MonthSummaryRepository } from '../../../domain/month-summary.repository';
import { RECENT_MOVEMENTS_LIMIT, RecentMovement } from '../../../domain/recent-movement';
import { RecentMovementsRepository } from '../../../domain/recent-movements.repository';
import { PendingSummaryRepository } from '../../../domain/pending-summary.repository';
import { FakePendingSummaryRepository, pendingSummaryItem } from '../../pending-summary-repository.fake';
import { FakeCushionRepository, sampleCushion } from '../../cushion-repository.fake';
import { FakeMonthSummaryRepository, sampleCop, sampleHorizon, sampleMonthlyExpenses, sampleUsd } from '../../month-summary-repository.fake';
import { FakeRecentMovementsRepository, daysBefore, recentMovement } from '../../recent-movements-repository.fake';

/** El bloque principal pide el mes en curso en hora de Colombia: depende del reloj real. */
const TODAY = todayInDashboardZone();
const CURRENT: SummaryMonth = monthOfDay(TODAY);
const LAST_DAY = new Date(Date.UTC(CURRENT.year, CURRENT.month, 0)).getUTCDate();
const MONTH_END = `${monthKey(CURRENT)}-${String(LAST_DAY).padStart(2, '0')}`;

/** Textos exactos de los tooltips que pide la fase 02. */
const SPANISH_TOOLTIPS = {
  income:
    'Dinero recibido durante el período seleccionado, como salarios, rendimientos y otros ingresos. Excluye transferencias entre tus cuentas, avances y préstamos.',
  monthlyExpenses:
    'Incluye los gastos realizados con efectivo o débito y las cuotas de compras con tarjeta de crédito que corresponden a este mes, junto con sus costos financieros. Los pagos de tarjeta no se contabilizan nuevamente.',
  balance:
    'Diferencia entre tus ingresos y tu gasto mensual. Te permite conocer cuánto de tus ingresos queda después de cubrir los gastos correspondientes al mes.',
  committed:
    'Dinero que necesitas para cubrir obligaciones pendientes de pago dentro del período seleccionado. Incluye cuotas de tarjetas y otras obligaciones registradas. Los presupuestos sin consumir no se incluyen.',
  available:
    'Dinero que tienes actualmente en tus cuentas operativas después de descontar las obligaciones pendientes del período y las reservas voluntarias. Excluye tu colchón financiero y los ingresos que todavía no has recibido.',
  economicExpenses:
    'Valor total de las compras realizadas durante el mes, incluyendo las compras con tarjeta de crédito por su valor completo, independientemente del número de cuotas.',
  operatingCash:
    'Dinero disponible actualmente en tus cuentas y efectivo, sin incluir tarjetas de crédito ni tu colchón financiero.',
};

/** Resumen del mes en curso con las monedas dadas. */
function summaryWith(...currencies: CurrencyMonth[]): MonthSummary {
  return { ...CURRENT, today: TODAY, horizon: sampleHorizon(), currencies, uncategorized: 0 };
}

/** Pesos del caso 1 de la fase 02 (3 meses de historial), con cambios. */
function cop(overrides: Partial<CurrencyMonth> = {}): CurrencyMonth {
  return { ...sampleCop(CURRENT), ...overrides };
}

/** Dólares de ejemplo (1 mes de historial y 1 categoría), con cambios. */
function usd(overrides: Partial<CurrencyMonth> = {}): CurrencyMonth {
  return { ...sampleUsd(CURRENT), ...overrides };
}

/** `count` categorías de gasto de 100.000 cada una. */
function categories(count: number): CategorySpent[] {
  return Array.from({ length: count }, (_, index) => ({
    categoryId: index + 1,
    name: `Categoría ${index + 1}`,
    type: 'expense' as const,
    spent: 100_000,
  }));
}

interface Setup {
  /** El colchón que devuelve el repositorio falso. */
  cushion?: FakeCushionRepository;
  periods?: FakePeriodRepository;
  summaries?: MonthSummaryRepository;
  recent?: RecentMovementsRepository;
  pending?: PendingSummaryRepository;
}

async function setup({ cushion = new FakeCushionRepository(), periods = new FakePeriodRepository(), summaries, recent, pending }: Setup = {}) {
  const fake = new FakeMonthSummaryRepository();

  await TestBed.configureTestingModule({
    imports: [HomePageComponent, translocoTesting()],
    providers: [
      provideRouter([{ path: '', component: HomePageComponent }]),
      provideDashboard(),
      provideFakePeriods(periods),
      { provide: CushionRepository, useValue: cushion },
      { provide: MonthSummaryRepository, useValue: summaries ?? fake },
      { provide: RecentMovementsRepository, useValue: recent ?? new FakeRecentMovementsRepository(TODAY) },
      { provide: PendingSummaryRepository, useValue: pending ?? new FakePendingSummaryRepository() },
    ],
  }).compileComponents();

  return fake;
}

/** Fija la respuesta del mes en curso en el repositorio falso. */
async function setupWith(summary: MonthSummary): Promise<FakeMonthSummaryRepository> {
  const fake = new FakeMonthSummaryRepository();
  fake.summaries[monthKey(CURRENT)] = summary;
  await setup({ summaries: fake });

  return fake;
}

function render() {
  const fixture = TestBed.createComponent(HomePageComponent);
  fixture.detectChanges();

  return { fixture, element: fixture.nativeElement as HTMLElement };
}

function text(element: HTMLElement, testId: string): string {
  return element.querySelector(`[data-testid="${testId}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** El monto principal de un indicador: su primer párrafo (sin la explicación del tooltip ni la nota). */
function amount(element: HTMLElement, testId: string): string {
  return element.querySelector(`[data-testid="${testId}"] p`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** Filas de «En qué se fue» como «nombre | monto · %». */
function categoryRows(element: HTMLElement): string[] {
  return [...element.querySelectorAll('[data-testid="category-row"]')].map((row) => {
    const [name, value] = [...row.querySelectorAll('span')].map((span) => span.textContent!.replace(/\s+/g, ' ').trim());
    return `${name} | ${value}`;
  });
}

/** Filas del desglose del gasto mensual como «componente | monto». */
function breakdownRows(element: HTMLElement): string[] {
  return [...element.querySelectorAll('[data-testid="breakdown-row"], [data-testid="breakdown-total"]')].map((row) =>
    [row.querySelector('dt')!, row.querySelector('dd')!].map((cell) => cell.textContent!.replace(/\s+/g, ' ').trim()).join(' | '),
  );
}

/** Texto de la explicación del tooltip dentro del bloque indicado. */
function tooltip(element: HTMLElement, testId: string): string {
  return element.querySelector(`[data-testid="${testId}"] [data-testid="info-tooltip-panel"]`)?.textContent?.trim() ?? '';
}

/** Elige una opción del selector de horizonte por su texto. */
function chooseHorizon(fixture: { detectChanges(): void }, element: HTMLElement, label: string): void {
  element.querySelector<HTMLElement>('[data-testid="horizon-select"] [data-testid="select-trigger"]')!.click();
  fixture.detectChanges();
  [...element.querySelectorAll<HTMLElement>('[data-testid="horizon-select"] [role="option"]')]
    .find((option) => option.textContent?.trim() === label)!
    .click();
  fixture.detectChanges();
}

/** Indicadores, flujo de caja y categorías solo existen con cifras en la moneda activa. */
function expectNoMonthSections(element: HTMLElement): void {
  for (const testId of ['kpis', 'secondary', 'breakdown', 'obligations', 'cash-flow', 'categories']) {
    expect(element.querySelector(`[data-testid="${testId}"]`)).toBeNull();
  }
}

/** «From November 8 to November 30» o «Today only, November 30», como lo escribe el período del horizonte. */
function periodOf(start: string, end: string): string {
  const format = (date: string) => formatDate(`${date}T00:00:00`, 'MMMM d', 'en-US');

  return start === end ? `Today only, ${format(end)}` : `From ${format(start)} to ${format(end)}`;
}

describe('HomePageComponent', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('branch review regressions', () => {
    async function choose(element: HTMLElement, fixture: { whenStable(): Promise<unknown> }, label: string) {
      element.querySelector<HTMLElement>('[data-testid="horizon-select"] [data-testid="select-trigger"]')!.click();
      await fixture.whenStable();
      [...element.querySelectorAll<HTMLElement>('[data-testid="horizon-select"] [role="option"]')]
        .find((option) => option.textContent?.trim() === label)!.click();
      await fixture.whenStable();
    }

    it('R1 keeps the latest horizon when an older response arrives last', async () => {
      const fake = await setup();
      const { fixture, element } = render();
      await fixture.whenStable();
      const older = new Subject<MonthSummary>();
      const latest = new Subject<MonthSummary>();
      vi.spyOn(fake, 'summary').mockReturnValueOnce(older).mockReturnValueOnce(latest);

      await choose(element, fixture, 'Next 30 days');
      await choose(element, fixture, 'Until month end');
      latest.next({ ...summaryWith(cop({ availableToSpend: 800 })), horizon: sampleHorizon({ type: 'EndOfMonth' }) });
      latest.complete();
      await fixture.whenStable();
      expect(text(element, 'available')).toBe('$800');

      older.next({ ...summaryWith(cop({ availableToSpend: 200 })), horizon: sampleHorizon({ type: 'Next30Days' }) });
      older.complete();
      await fixture.whenStable();
      expect(text(element, 'available')).toBe('$800');
      expect(text(element, 'horizon-select')).toContain('Until month end');
    });

    it('R2 allows correcting the horizon after a validation failure', async () => {
      const fake = await setup();
      const { fixture, element } = render();
      await fixture.whenStable();
      const rejected = new Subject<MonthSummary>();
      vi.spyOn(fake, 'summary').mockReturnValueOnce(rejected);
      await choose(element, fixture, 'Until a date');
      rejected.error(new DashboardError('DASHBOARD_HORIZON_END_INVALID'));
      await fixture.whenStable();

      expect(element.querySelector('[data-testid="horizon-select"]')).not.toBeNull();
      await choose(element, fixture, 'Until month end');
      expect(text(element, 'available')).toBe('$3,800,000');
      expect(fake.horizons.at(-1)).toEqual({ type: 'EndOfMonth' });
    });

    it('R5 refreshes operating cash and available after saving cushion accounts', async () => {
      const cushion = new FakeCushionRepository();
      cushion.candidateList = [{ id: 1, name: 'Operating account', currency: 'COP', balance: 1_000_000, isCushion: false }];
      cushion.current = sampleCushion({ hasCushionAccounts: false, currencies: [] });
      const fake = new FakeMonthSummaryRepository();
      fake.summaries[monthKey(CURRENT)] = summaryWith(cop({ operatingCash: 1_000_000, committed: 0, availableToSpend: 1_000_000, cushionBalance: 0 }));
      await setup({ cushion, summaries: fake });
      const { fixture, element } = render();
      await fixture.whenStable();
      expect(text(element, 'available')).toBe('$1,000,000');
      element.querySelector<HTMLButtonElement>('[data-testid="cushion-choose"]')!.click();
      await fixture.whenStable();
      element.querySelector<HTMLButtonElement>('[data-testid="cushion-candidate"]')!.click();
      await fixture.whenStable();
      vi.spyOn(cushion, 'saveAccounts').mockImplementation((ids) => {
        cushion.savedAccounts.push([...ids]);
        fake.summaries[monthKey(CURRENT)] = summaryWith(cop({ operatingCash: 0, committed: 0, availableToSpend: 0, cushionBalance: 1_000_000 }));
        cushion.current = sampleCushion({ currencies: [{ ...sampleCushion().currencies[0], savings: 1_000_000 }] });
        return of(undefined);
      });
      element.querySelector<HTMLButtonElement>('[data-testid="cushion-sheet-save"]')!.click();
      await fixture.whenStable();

      expect(cushion.savedAccounts).toEqual([[1]]);
      expect(cushion.cushionCalls).toBe(2);
      expect(text(element, 'available')).toBe('$0');
      expect(amount(element, 'secondary-operating-cash')).toBe('$0');
      expect(amount(element, 'secondary-cushion')).toBe('$1,000,000');
    });

    it('R6 never saves the previous horizon while the new selection is pending', async () => {
      const fake = await setup();
      const { fixture, element } = render();
      await fixture.whenStable();
      await choose(element, fixture, 'Next 30 days');
      const pending = new Subject<MonthSummary>();
      vi.spyOn(fake, 'summary').mockReturnValueOnce(pending);
      await choose(element, fixture, 'Until my next income');
      element.querySelector<HTMLButtonElement>('[data-testid="horizon-save-default"]')?.click();
      await fixture.whenStable();

      // Ocultar/deshabilitar el botón o guardar la selección nueva son salidas válidas.
      expect(fake.savedPreferences.map((preference) => preference.financialHorizon)).not.toContain('Next30Days');
      pending.complete();
    });

    it('R7 closes or reloads an open expense detail when route currency changes', async () => {
      const fake = new FakeMonthSummaryRepository();
      vi.spyOn(fake, 'monthlyExpenses').mockImplementation((month, currency) => {
        fake.detailRequests.push({ month, currency });
        const detail = sampleMonthlyExpenses(month, currency);
        return of({ ...detail, items: [{ ...sampleMonthlyExpenses(month, 'COP').items[0], description: `${currency} only`, amount: currency === 'USD' ? 12.5 : 900 }] });
      });
      await setup({ summaries: fake });
      const harness = await RouterTestingHarness.create('/?currency=USD');
      await harness.fixture.whenStable();
      const page = harness.routeDebugElement!.componentInstance;
      const element = harness.routeNativeElement as HTMLElement;
      element.querySelector<HTMLButtonElement>('[data-testid="breakdown-detail"]')!.click();
      await harness.fixture.whenStable();
      expect(text(element, 'monthly-expenses-sheet')).toContain('USD only');

      await TestBed.inject(Router).navigateByUrl('/');
      await harness.fixture.whenStable();
      expect(harness.routeDebugElement!.componentInstance).toBe(page);
      expect(text(element, 'available-currency')).toBe('COP');
      expect(text(element, 'monthly-expenses-sheet')).not.toContain('USD only');
      const dialog = element.querySelector<HTMLDialogElement>('[data-testid="monthly-expenses-sheet"]');
      if (dialog?.open) {
        expect(fake.detailRequests.at(-1)?.currency).toBe('COP');
        expect(dialog.textContent).toContain('COP only');
      }
    });
  });

  describe('with the sample month (acceptance case 1)', () => {
    let fake: FakeMonthSummaryRepository;

    beforeEach(async () => {
      fake = await setup();
    });

    it('asks the backend for the current month in Colombian time, with the saved horizon', () => {
      render();

      expect(fake.requested).toEqual([CURRENT]);
      expect(fake.horizons).toEqual([null]);
    });

    it('leads with what is available to spend and the exact period of the horizon', () => {
      const { element } = render();

      expect(text(element, 'available')).toBe('$3,800,000');
      expect(text(element, 'available-currency')).toBe('COP');
      expect(text(element, 'hero')).toContain('Available to spend');
      expect(text(element, 'horizon-period')).toBe(periodOf(TODAY, MONTH_END));
      expect(text(element, 'hero-summary')).toBe(
        'You have $4,000,000 in your operating accounts and $200,000 committed for this period.',
      );
    });

    it('shows the four main indicators as the backend computed them', () => {
      const { element } = render();

      expect(amount(element, 'kpi-income')).toBe('$4,500,000');
      expect(amount(element, 'kpi-monthly-expenses')).toBe('$1,700,000');
      expect(amount(element, 'kpi-balance')).toBe('$2,800,000');
      expect(amount(element, 'kpi-committed')).toBe('$200,000');
      expect(text(element, 'kpi-committed')).toContain('1 pending obligation');
      expect(text(element, 'kpi-balance')).toContain("Left from your income after this month's spending");
    });

    it('shows the secondary indicators, with the cushion apart from the operating balance', () => {
      const { element } = render();

      expect(amount(element, 'secondary-operating-cash')).toBe('$4,000,000');
      expect(amount(element, 'secondary-cushion')).toBe('$3,000,000');
      expect(amount(element, 'secondary-economic-expenses')).toBe('$3,900,000');
      expect(amount(element, 'secondary-economic-result')).toBe('$600,000');
      expect(amount(element, 'secondary-total-debt')).toBe('$2,400,000');
      expect(amount(element, 'secondary-cash-flow-net')).toBe('$3,000,000');
      expect(text(element, 'secondary-cash-flow-net')).toContain('In $4,500,000 · Out $1,500,000');
    });

    it('breaks the monthly spending down by component and reconciles with the total', () => {
      const { element } = render();

      expect(breakdownRows(element)).toEqual([
        'Debit and cash | $1,500,000',
        'Installment principal | $200,000',
        'Confirmed interest | $0',
        'Fees | $0',
        'Taxes | $0',
        'Total | $1,700,000',
      ]);
      expect(element.querySelector('[data-testid="breakdown-estimated"]')).toBeNull();
    });

    it('lists the pending obligations of the period', () => {
      const { element } = render();
      const obligations = element.querySelectorAll('[data-testid="obligation"]');

      expect(obligations.length).toBe(1);
      expect(obligations[0].textContent).toContain('Visa');
      expect(obligations[0].textContent).toContain('$200,000');
      expect(element.querySelector('[data-testid="obligation-overdue"]')).toBeNull();
    });

    it('opens the detail of the monthly spending with every component', async () => {
      const { fixture, element } = render();

      element.querySelector<HTMLButtonElement>('[data-testid="breakdown-detail"]')!.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(fake.detailRequests).toEqual([{ month: CURRENT, currency: 'COP' }]);
      expect(element.querySelectorAll('[data-testid="monthly-expenses-group"]').length).toBe(2);
      expect(element.querySelectorAll('[data-testid="monthly-expense-item"]').length).toBe(3);
      expect(text(element, 'monthly-expenses-sheet')).toContain('Installment 1 of 12');
    });

    it('opens the detail on the component of the row', async () => {
      const { fixture, element } = render();

      [...element.querySelectorAll<HTMLButtonElement>('[data-testid="breakdown-row"] button')]
        .find((button) => button.textContent?.includes('Installment principal'))!
        .click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const groups = element.querySelectorAll('[data-testid="monthly-expenses-group"]');
      expect(groups.length).toBe(1);
      expect(groups[0].textContent).toContain('Installment principal');
      expect(element.querySelectorAll('[data-testid="monthly-expense-item"]').length).toBe(1);
    });

    it('puts an information icon on every indicator', () => {
      const { element } = render();

      for (const testId of [
        'tooltip-available',
        'kpi-income',
        'kpi-monthly-expenses',
        'kpi-balance',
        'kpi-committed',
        'secondary-operating-cash',
        'secondary-cushion',
        'secondary-economic-expenses',
        'secondary-economic-result',
        'secondary-total-debt',
        'secondary-cash-flow-net',
      ]) {
        const trigger = element.querySelector(`[data-testid="${testId}"] [data-testid="info-tooltip-trigger"]`);
        expect(trigger, testId).toBeTruthy();
        expect(tooltip(element, testId), testId).not.toBe('');
      }
      expect(
        element.querySelector('[data-testid="kpi-income"] [data-testid="info-tooltip-trigger"]')?.getAttribute('aria-label'),
      ).toBe('What Income means');
    });

    it('uses the exact Spanish tooltip texts', () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(tooltip(element, 'kpi-income')).toBe(SPANISH_TOOLTIPS.income);
      expect(tooltip(element, 'kpi-monthly-expenses')).toBe(SPANISH_TOOLTIPS.monthlyExpenses);
      expect(tooltip(element, 'kpi-balance')).toBe(SPANISH_TOOLTIPS.balance);
      expect(tooltip(element, 'kpi-committed')).toBe(SPANISH_TOOLTIPS.committed);
      expect(tooltip(element, 'tooltip-available')).toBe(SPANISH_TOOLTIPS.available);
      expect(tooltip(element, 'secondary-economic-expenses')).toBe(SPANISH_TOOLTIPS.economicExpenses);
      expect(tooltip(element, 'secondary-operating-cash')).toBe(SPANISH_TOOLTIPS.operatingCash);
    });

    it('opens a tooltip with the keyboard and closes it with Escape', () => {
      const { fixture, element } = render();
      const trigger = element.querySelector<HTMLButtonElement>('[data-testid="kpi-income"] [data-testid="info-tooltip-trigger"]')!;
      const panel = element.querySelector<HTMLElement>('[data-testid="kpi-income"] [data-testid="info-tooltip-panel"]')!;

      trigger.dispatchEvent(new FocusEvent('focus'));
      fixture.detectChanges();
      expect(panel.hidden).toBe(false);

      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(panel.hidden).toBe(true);
    });

    it('compares the month with the average of the previous months in the history', () => {
      const { element } = render();

      // Promedios de los 2 meses anteriores: ingreso 4.050.000 y gasto mensual 3.600.000.
      expect(text(element, 'kpi-income')).toContain('11.1% above your 2-month average');
      expect(text(element, 'kpi-monthly-expenses')).toContain('47.2% of your average monthly spending');
    });

    it('draws the actual money in and out per month of the history', () => {
      const { element } = render();

      expect(element.querySelectorAll('app-cash-flow-chart svg rect').length).toBe(6);
      expect(element.querySelector('app-cash-flow-chart line[stroke-dasharray]')).toBeTruthy();
      expect(text(element, 'cash-flow')).toContain('· last 3 months');
      expect(text(element, 'cash-flow')).toContain('Money in');
      expect(text(element, 'cash-flow')).toContain('Money out');
      expect(text(element, 'chart-average')).toContain('Average in $4');
    });

    it('lists the monthly spending by category, uncategorized included', () => {
      const { element } = render();

      expect(categoryRows(element)).toEqual([
        'Vivienda | $1,150,000 · 67.6%',
        'Comida y mercado | $350,000 · 20.6%',
        'Uncategorized | $200,000 · 11.8%',
      ]);
    });

    it('groups the recent movements by day', () => {
      const { element } = render();
      const days = element.querySelectorAll('[data-testid="movement-day"]');

      expect(days.length).toBe(3);
      expect(days[0].querySelector('h3')?.textContent).toContain('Today');
      expect(days[1].querySelector('h3')?.textContent).toContain('Yesterday');
    });

    it('masks every amount on demand', () => {
      const { fixture, element } = render();
      const toggle = element.querySelector('[data-testid="toggle-amounts"]') as HTMLButtonElement;

      toggle.click();
      fixture.detectChanges();

      expect(toggle.getAttribute('aria-pressed')).toBe('true');
      expect(text(element, 'available')).toBe('•••••');
      expect(text(element, 'hero-summary')).toBe('You have ••••• in your operating accounts and ••••• committed for this period.');
      for (const value of ['4,500,000', '3,800,000', '1,700,000', '2,800,000', '200,000', '3,000,000', '2,400,000', '1,150,000']) {
        expect(element.textContent, value).not.toContain(value);
      }
      expect(amount(element, 'kpi-income')).toBe('•••••');
      expect(text(element, 'chart-average')).toBe('Average in •••••');
      expect(categoryRows(element)[0]).toBe('Vivienda | ••••• · 67.6%');
      const ticks = [...element.querySelectorAll('app-cash-flow-chart svg text')].map((tick) => tick.textContent!.trim());
      expect(ticks.some((label) => /\d/.test(label) && !/^[A-Za-z]/.test(label))).toBe(false);
      expect(toggle.textContent).toContain('Show amounts');
    });

    it('translates the view into Spanish', () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(element.querySelector('h1')?.textContent).toContain('Resumen');
      expect(text(element, 'hero')).toContain('Disponible para gastar');
      expect(text(element, 'kpis')).toContain('Gasto mensual');
      expect(text(element, 'kpis')).toContain('Balance mensual');
      expect(text(element, 'secondary')).toContain('Saldo operativo');
      expect(text(element, 'breakdown')).toContain('Capital de cuotas');
      expect(text(element, 'hero-summary')).toContain('en tus cuentas operativas');
      expect(element.textContent).toContain('Flujo de caja');
    });
  });

  describe('with the horizon', () => {
    let fake: FakeMonthSummaryRepository;

    beforeEach(async () => {
      fake = await setup();
    });

    it('changes the horizon only for this visit and keeps the month', () => {
      const { fixture, element } = render();

      chooseHorizon(fixture, element, 'Next 30 days');

      expect(fake.horizons).toEqual([null, { type: 'Next30Days' } satisfies HorizonRequest]);
      expect(fake.requested).toEqual([CURRENT, CURRENT]);
      expect(fake.savedPreferences).toEqual([]);
      // Distinto del guardado (fin de mes): ofrece guardarlo.
      expect(element.querySelector('[data-testid="horizon-save-default"]')).toBeTruthy();
    });

    it('asks for a custom end date starting at the end of the current period', () => {
      const { fixture, element } = render();

      chooseHorizon(fixture, element, 'Until a date');

      expect(fake.horizons.at(-1)).toEqual({ type: 'CustomDate', endDate: MONTH_END });
      expect(element.querySelector('[data-testid="horizon-end"]')).toBeTruthy();
      // La fecha personalizada nunca se guarda como predeterminada.
      expect(element.querySelector('[data-testid="horizon-save-default"]')).toBeNull();
    });

    it('asks for the income day when the next income is not configured, and saves it', () => {
      const { fixture, element } = render();

      chooseHorizon(fixture, element, 'Until my next income');

      expect(text(element, 'horizon-fallback')).toContain("We don't know which day you get paid yet, so we show until month end.");
      const save = element.querySelector<HTMLButtonElement>('[data-testid="horizon-save-income-day"]')!;
      expect(save.disabled).toBe(true);

      element.querySelector<HTMLElement>('[data-testid="horizon-fallback"] [data-testid="select-trigger"]')!.click();
      fixture.detectChanges();
      [...element.querySelectorAll<HTMLElement>('[data-testid="horizon-fallback"] [role="option"]')]
        .find((option) => option.textContent?.trim() === 'Day 25')!
        .click();
      fixture.detectChanges();
      save.click();
      fixture.detectChanges();

      expect(fake.savedPreferences).toEqual([{ expectedIncomeDay: 25, financialHorizon: 'EndOfMonth' }]);
      expect(text(element, 'horizon-saved')).toBe('Done, we saved it to your account.');
    });

    it('saves the chosen horizon as the default on demand', () => {
      const { fixture, element } = render();

      chooseHorizon(fixture, element, 'Next 30 days');
      element.querySelector<HTMLButtonElement>('[data-testid="horizon-save-default"]')!.click();
      fixture.detectChanges();

      expect(fake.savedPreferences).toEqual([{ expectedIncomeDay: null, financialHorizon: 'Next30Days' }]);
      expect(element.querySelector('[data-testid="horizon-save-default"]')).toBeNull();
    });
  });

  describe('phase 10: recurring and pending', () => {
    it('shows the recurring projection labeled as a projection, with the figures of the API', async () => {
      await setupWith({
        ...summaryWith({
          ...cop(),
          recurring: {
            expectedIncome: 4_500_000,
            expectedIncomeCount: 1,
            overdueIncome: 4_500_000,
            overdueIncomeCount: 1,
            knownObligations: 1_500_000,
            knownObligationCount: 1,
            expectedExpenses: 0,
            expectedExpenseCount: 0,
            unknownAmountCount: 1,
            excludedCount: 0,
            availableAfterObligations: 1_000_000,
            availableAfterExpected: null,
          },
        }),
      });
      const { element } = render();

      expect(text(element, 'recurring-projection')).toContain('Projection');
      expect(text(element, 'recurring-overdue-income')).toContain('4,500,000');
      expect(text(element, 'recurring-after-obligations')).toContain('1,000,000');
      expect(element.querySelector('[data-testid="recurring-after-expected"]')).toBeNull();
      expect(text(element, 'recurring-unknown')).toContain('1 variable recurring movement');
    });

    it('hides the projection when the API sends none', async () => {
      await setupWith(summaryWith(cop()));
      const { element } = render();

      expect(element.querySelector('[data-testid="recurring-projection"]')).toBeNull();
    });

    it('lists the pending incomes of the horizon as expected, not received', async () => {
      await setupWith({
        ...summaryWith(cop()),
        horizon: {
          ...sampleHorizon(),
          nextIncomeDate: MONTH_END,
          nextIncomeSource: 'recurring',
          pendingIncomes: [
            { occurrenceId: 5, name: 'Salario', expectedDate: MONTH_END, amount: 4_500_000, currency: 'COP', isOverdue: true },
            { occurrenceId: 6, name: 'Freelance', expectedDate: MONTH_END, amount: null, currency: 'COP', isOverdue: false },
          ],
        },
      });
      const { element } = render();

      expect(text(element, 'horizon-next-income-recurring')).toContain('based on your recurring income');
      const incomes = element.querySelectorAll('[data-testid="horizon-pending-income"]');
      expect(incomes).toHaveLength(2);
      expect(incomes[0].textContent).toContain('Expected income overdue: Salario');
      expect(incomes[1].textContent).toContain('Expected income pending: Freelance, amount to confirm');
      expect(incomes[0].querySelector('a')?.getAttribute('href')).toBe('/recurrences/upcoming?occurrence=5');
    });

    it('shows the pending summary card', async () => {
      const pending = new FakePendingSummaryRepository();
      pending.current = { total: 3, high: 1, top: [pendingSummaryItem()] };
      await setup({ pending });
      const { element } = render();

      expect(text(element, 'pending-summary-total')).toContain('3 pending items need action');
      expect(element.querySelectorAll('[data-testid="pending-summary-item"]')).toHaveLength(1);
    });
  });

  describe('with a known next income', () => {
    it('shows the next income date', async () => {
      await setupWith({
        ...summaryWith(cop()),
        horizon: { ...sampleHorizon(), type: 'NextIncome', requestedType: 'NextIncome', expectedIncomeDay: 25, nextIncomeDate: MONTH_END },
      });
      const { element } = render();

      expect(text(element, 'horizon-next-income')).toBe(
        `Your next income arrives on ${formatDate(`${MONTH_END}T00:00:00`, 'MMMM d', 'en-US')}.`,
      );
      expect(element.querySelector('[data-testid="horizon-fallback"]')).toBeNull();
    });

    it('explains that an unconfirmed income holds the period at today and what is due after', async () => {
      const today = sampleHorizon().startDate;
      await setupWith({
        ...summaryWith(cop({ dueAfterHorizon: 281_390 })),
        horizon: {
          ...sampleHorizon(),
          type: 'NextIncome',
          requestedType: 'NextIncome',
          isFallback: false,
          endDate: today,
          awaitedIncomeDate: today,
          lookAheadEndDate: MONTH_END,
        },
      });
      const { element } = render();

      expect(text(element, 'horizon-awaited-income')).toContain("hasn't been confirmed yet");
      expect(text(element, 'horizon-due-after')).toContain('$281,390');
    });
  });

  describe('when the obligations exceed the operating balance (case 5, next 30 days)', () => {
    it('shows the negative available with a typographic minus sign', async () => {
      await setupWith(summaryWith(cop({ operatingCash: 2_000_000, committed: 2_530_000, availableToSpend: -530_000 })));
      const { element } = render();

      expect(text(element, 'available')).toBe('−$530,000');
      expect(text(element, 'hero-summary')).toBe('Your obligations for the period exceed your operating balance by $530,000.');
    });
  });

  describe('with what the backend computes', () => {
    it('never recomputes the available amount on its own', async () => {
      // Cifras deliberadamente incoherentes: la vista muestra lo que llega, no income − spent − committed.
      await setupWith(summaryWith(cop({ availableToSpend: 123_000 })));
      const { element } = render();

      expect(text(element, 'available')).toBe('$123,000');
    });

    it('marks the estimated interest apart from confirmed amounts', async () => {
      await setupWith(
        summaryWith(
          cop({
            committedEstimated: 9_000,
            breakdown: { ...cop().breakdown, estimatedInterest: 9_000 },
            obligations: [{ ...cop().obligations[0], amount: 209_000, estimatedInterest: 9_000 }],
          }),
        ),
      );
      const { element } = render();

      expect(text(element, 'hero-estimated')).toContain('$9,000 of estimated interest');
      expect(text(element, 'breakdown-estimated')).toBe('Estimated interest (unconfirmed), not included: $9,000');
      expect(text(element, 'obligations')).toContain('Includes $9,000 of estimated interest (unconfirmed)');
      expect(text(element, 'kpi-committed-estimated')).toContain('Includes $9,000 of estimated interest');
      expect(breakdownRows(element).at(-1)).toBe('Total | $1,700,000');
    });

    it('marks the available as estimated and shows the estimated part of the debt (phase 06)', async () => {
      await setupWith(summaryWith(cop({ committedEstimated: 9_000, availableIsEstimated: true, totalDebtEstimated: 9_000 })));
      const { element } = render();

      expect(text(element, 'hero-available-estimated')).toBe('Estimated');
      expect(element.querySelector('[data-testid="tooltip-available-estimated"] [data-testid="info-tooltip-panel"]')?.textContent).toContain(
        "interest IncomeGuardian calculated that you haven't confirmed",
      );
      expect(text(element, 'secondary-total-debt-estimated')).toBe('Includes $9,000 of unconfirmed estimated interest');
    });

    it('flags an incomplete projection when some purchase has an unknown rate (phase 07)', async () => {
      await setupWith(summaryWith(cop({ incompleteProjections: 2 })));
      const { element } = render();

      expect(text(element, 'hero-incomplete-projections')).toBe('Incomplete projection');
      expect(element.querySelector('[data-testid="tooltip-incomplete-projections"] [data-testid="info-tooltip-panel"]')?.textContent).toContain(
        '2 financed purchases',
      );
    });

    it('does not flag an incomplete projection when every rate is known (phase 07)', async () => {
      await setupWith(summaryWith(cop()));
      const { element } = render();

      expect(element.querySelector('[data-testid="hero-incomplete-projections"]')).toBeNull();
    });

    it('does not mark the available as estimated when everything is confirmed (phase 06)', async () => {
      await setupWith(summaryWith(cop()));
      const { element } = render();

      expect(element.querySelector('[data-testid="hero-available-estimated"]')).toBeNull();
      expect(element.querySelector('[data-testid="secondary-total-debt-estimated"]')).toBeNull();
      expect(element.querySelector('[data-testid="kpi-committed-estimated"]')).toBeNull();
    });

    it('labels the interest that counts as confirmed with the bank statement (phase 06)', async () => {
      await setupWith(
        summaryWith(cop({ breakdown: { ...cop().breakdown, interest: 4_000, total: 1_704_000 } })),
      );
      const { element } = render();

      expect(breakdownRows(element)).toContain('Confirmed interest | $4,000');
      expect(text(element, 'breakdown-calculated')).toContain('Only the interest you confirmed with your bank statement counts.');
    });

    it('links the uncategorized movements of the month to the filtered list (phase 03)', async () => {
      await setupWith({ ...summaryWith(cop()), uncategorized: 3 });
      const { element } = render();

      const link = element.querySelector<HTMLAnchorElement>('[data-testid="uncategorized-link"]');
      expect(link?.textContent?.trim()).toBe('3 uncategorized transactions');
      expect(link?.getAttribute('href')).toContain('/transactions?month=');
      expect(link?.getAttribute('href')).toContain('category=uncategorized');
    });

    it('hides the uncategorized link when every movement has a category', async () => {
      await setupWith(summaryWith(cop()));
      const { element } = render();

      expect(element.querySelector('[data-testid="uncategorized-link"]')).toBeNull();
      expect(element.querySelector('[data-testid="breakdown-calculated"]')).toBeNull();
    });

    it('flags an overdue statement', async () => {
      await setupWith(summaryWith(cop({ obligations: [{ ...cop().obligations[0], isOverdue: true }] })));
      const { element } = render();

      expect(text(element, 'obligation-overdue')).toContain('Overdue since');
    });

    it('says when there is nothing pending in the period (case 2 after paying)', async () => {
      await setupWith(
        summaryWith(cop({ operatingCash: 3_800_000, committed: 0, availableToSpend: 3_800_000, totalDebt: 2_200_000, obligations: [] })),
      );
      const { element } = render();

      expect(text(element, 'available')).toBe('$3,800,000');
      expect(text(element, 'hero-summary')).toBe('You have $3,800,000 in your operating accounts and nothing pending for this period.');
      expect(text(element, 'kpi-committed')).toContain('No pending obligations in the period');
      expect(text(element, 'obligations-empty')).toBe('You have no pending obligations in this period.');
    });

    it('says when the month spending is above the income', async () => {
      await setupWith(summaryWith(cop({ balance: -100_000 })));
      const { element } = render();

      expect(amount(element, 'kpi-balance')).toBe('−$100,000');
      expect(text(element, 'kpi-balance')).toContain('You spent more than you received this month');
    });
  });

  describe('while the month is loading', () => {
    it('says it is working it out', async () => {
      const pending = new Subject<MonthSummary>();
      const requested: SummaryMonth[] = [];
      await setup({
        summaries: {
          summary: (month: SummaryMonth) => {
            requested.push(month);
            return pending;
          },
        } as unknown as MonthSummaryRepository,
      });
      const { fixture, element } = render();

      expect(requested).toEqual([CURRENT]);
      expect(element.querySelector('[data-testid="hero-loading"]')?.getAttribute('role')).toBe('status');
      expect(element.querySelector('[data-testid="hero-loading"] .sr-only')?.textContent?.trim()).toBe(
        "Working out what's available to spend…",
      );
      expect(element.querySelector('[data-testid="available"]')).toBeNull();
      expectNoMonthSections(element);

      pending.next(summaryWith(cop()));
      fixture.detectChanges();

      expect(element.querySelector('[data-testid="hero-loading"]')).toBeNull();
      expect(text(element, 'available')).toBe('$3,800,000');
    });
  });

  describe('with an empty month', () => {
    it('invites to record the first income when there are no currencies', async () => {
      await setupWith(summaryWith());
      const { element } = render();

      expect(text(element, 'hero-empty')).toContain('You have no income, spending or balances recorded yet.');
      expect(element.querySelector('[data-testid="hero-add-income"]')?.getAttribute('href')).toBe('/transactions/new/income');
      expect(element.querySelector('[data-testid="available"]')).toBeNull();
      expect(element.querySelector('[data-testid="summary-currency"]')).toBeNull();
      expectNoMonthSections(element);
    });

    it('treats a currency with every figure in zero as empty', async () => {
      await setupWith(
        summaryWith(cop({ income: 0, spent: 0, operatingCash: 0, committed: 0, totalDebt: 0, cushionBalance: 0, availableToSpend: 0 })),
      );
      const { element } = render();

      expect(element.querySelector('[data-testid="hero-empty"]')).toBeTruthy();
    });

    it('is not empty with only an operating balance (no income yet, case 8)', async () => {
      await setupWith(
        summaryWith(
          cop({
            income: 0,
            incomePayments: 0,
            spent: 0,
            operatingCash: 500_000,
            committed: 0,
            availableToSpend: 500_000,
            totalDebt: 0,
            cushionBalance: 0,
          }),
        ),
      );
      const { element } = render();

      expect(element.querySelector('[data-testid="hero-empty"]')).toBeNull();
      expect(text(element, 'available')).toBe('$500,000');
      expect(amount(element, 'kpi-income')).toBe('$0');
    });
  });

  describe('when the month fails to load', () => {
    it('shows the error and retries on demand', async () => {
      const fake = new FakeMonthSummaryRepository();
      fake.failWith = new DashboardError('That period is not valid.', DashboardErrorCode.HorizonInvalid);
      await setup({ summaries: fake });
      const { fixture, element } = render();

      const error = element.querySelector('[data-testid="hero-error"]');
      expect(error?.getAttribute('role')).toBe('alert');
      expect(text(element, 'hero-error')).toContain("We couldn't work out your financial summary.");
      expect(text(element, 'hero-error')).toContain('That period is not valid.');
      expectNoMonthSections(element);

      element.querySelector<HTMLButtonElement>('[data-testid="hero-retry"]')!.click();
      fixture.detectChanges();

      expect(fake.requested).toEqual([CURRENT, CURRENT]);
      expect(text(element, 'available')).toBe('$3,800,000');
    });
  });

  describe('with several currencies', () => {
    const dollars = usd({ income: 1_200.5, availableToSpend: 900.5, balance: 900.5 });

    beforeEach(() => setupWith(summaryWith(dollars, cop())));

    async function open(url = '/') {
      const harness = await RouterTestingHarness.create(url);
      await settle(harness);

      return { harness, element: harness.routeNativeElement as HTMLElement };
    }

    async function settle(harness: RouterTestingHarness): Promise<void> {
      harness.detectChanges();
      await harness.fixture.whenStable();
      harness.detectChanges();
    }

    function options(element: HTMLElement, harness: RouterTestingHarness): HTMLElement[] {
      element.querySelector<HTMLElement>('[data-testid="summary-currency"] [data-testid="select-trigger"]')!.click();
      harness.detectChanges();

      return [...element.querySelectorAll<HTMLElement>('[data-testid="summary-currency"] [role="option"]')];
    }

    async function choose(element: HTMLElement, harness: RouterTestingHarness, code: string): Promise<void> {
      options(element, harness)
        .find((option) => option.textContent?.includes(code))!
        .click();
      await settle(harness);
    }

    it('offers a currency selector with pesos first', async () => {
      const { harness, element } = await open();

      expect(element.querySelector('label[for="summary-currency"]')?.textContent?.trim()).toBe('Currency');
      expect(options(element, harness).map((option) => option.textContent!.trim())).toEqual([
        'Colombian pesos · COP',
        'US dollars · USD',
      ]);
      expect(text(element, 'available-currency')).toBe('COP');
    });

    it('keeps every currency apart and switches through ?currency= and back', async () => {
      const { harness, element } = await open();
      const router = TestBed.inject(Router);

      await choose(element, harness, 'USD');

      expect(router.url).toBe('/?currency=USD');
      expect(text(element, 'available-currency')).toBe('USD');
      expect(text(element, 'available')).toBe('$900.50');
      expect(amount(element, 'kpi-income')).toBe('$1,200.50');
      expect(amount(element, 'kpi-committed')).toBe('$0');
      expect(element.querySelectorAll('app-cash-flow-chart svg rect').length).toBe(2);
      expect(categoryRows(element)).toEqual(['Software | $300 · 100%']);

      await choose(element, harness, 'COP');

      expect(router.url).toBe('/');
      expect(text(element, 'available')).toBe('$3,800,000');
    });

    it('opens in the currency of the URL', async () => {
      const { element } = await open('/?currency=USD');

      expect(text(element, 'available-currency')).toBe('USD');
      expect(text(element, 'available')).toBe('$900.50');
    });

    it('falls back to pesos for a currency the month does not have', async () => {
      const { element } = await open('/?currency=EUR');

      expect(text(element, 'available-currency')).toBe('COP');
    });
  });

  describe('with a single currency', () => {
    it('shows no currency selector', async () => {
      await setupWith(summaryWith(cop()));
      const { element } = render();

      expect(element.querySelector('[data-testid="summary-currency"]')).toBeNull();
      expect(text(element, 'available-currency')).toBe('COP');
    });
  });

  describe('with the cushion', () => {
    it('asks to choose accounts when none is marked yet', async () => {
      const cushion = new FakeCushionRepository();
      cushion.current = sampleCushion({ hasCushionAccounts: false, currencies: [] });
      await setup({ cushion });
      const { element } = render();

      expect(element.querySelector('[data-testid="cushion-empty"]')).toBeTruthy();
    });

    it('shows how long the savings last against the goal', async () => {
      await setup();
      const { element } = render();

      expect(text(element, 'cushion')).toContain('2.4 months');
      expect(text(element, 'cushion')).toContain('Goal: 6 months · Davivienda ahorros, Bolsillo Nu');
    });

    it('opens the sheet from the card and reloads the cushion after saving', async () => {
      const cushion = new FakeCushionRepository();
      await setup({ cushion });
      const { fixture, element } = render();
      await fixture.whenStable();

      element.querySelector<HTMLButtonElement>('[data-testid="cushion-adjust"]')!.click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(element.querySelectorAll('[data-testid="cushion-candidate"]').length).toBe(3);

      element.querySelector<HTMLButtonElement>('[data-testid="cushion-sheet-save"]')!.click();
      fixture.detectChanges();

      expect(cushion.savedAccounts).toEqual([[1, 2]]);
      expect(cushion.savedGoals).toEqual([6]);
      expect(cushion.cushionCalls).toBe(2);
    });

    it('shows the error and retries the cushion on demand', async () => {
      const cushion = new FakeCushionRepository();
      cushion.cushionError = new DashboardError('No pudimos cargar el colchón');
      await setup({ cushion });
      const { fixture, element } = render();

      expect(text(element, 'cushion-error')).toContain('No pudimos cargar el colchón');

      cushion.cushionError = null;
      element.querySelector<HTMLButtonElement>('[data-testid="cushion-retry"]')!.click();
      fixture.detectChanges();

      expect(element.querySelector('[data-testid="cushion-error"]')).toBeNull();
      expect(text(element, 'cushion')).toContain('2.4 months');
    });
  });

  describe('without previous months in the history', () => {
    beforeEach(() => setupWith(summaryWith(cop({ history: cop().history.slice(-1) }))));

    it('has nothing to compare the indicators with', () => {
      const { element } = render();

      expect(text(element, 'kpi-income')).toContain('No earlier months with activity to compare yet');
      expect(text(element, 'kpi-monthly-expenses')).toContain('No earlier months with activity to compare yet');
    });

    it('says so in Spanish', () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(text(element, 'kpi-income')).toContain('Aún no hay meses anteriores con movimientos para comparar');
    });

    it('draws only this month without the average', () => {
      const { element } = render();

      expect(element.querySelectorAll('app-cash-flow-chart svg rect').length).toBe(2);
      expect(text(element, 'cash-flow')).toContain('· this month');
      expect(element.querySelector('[data-testid="chart-average"]')).toBeNull();
    });
  });

  describe('when the income is below the average', () => {
    it('says by how much', async () => {
      // Promedio de los 2 meses anteriores: 4.050.000; este mes 3.240.000 = 20% menos.
      await setupWith(summaryWith(cop({ income: 3_240_000 })));
      const { element } = render();

      expect(text(element, 'kpi-income')).toContain('20% below your 2-month average');
    });
  });

  describe('with the categories of the month', () => {
    it('says when nothing was spent by category', async () => {
      await setupWith(summaryWith(cop({ categories: [] })));
      const { element } = render();

      expect(element.querySelector('[data-testid="category-row"]')).toBeNull();
      expect(text(element, 'categories')).toContain('No spending this month yet.');
    });

    it('translates uncategorized spending in Spanish and updates it when the language changes', async () => {
      const uncategorized: CategorySpent = { categoryId: null, name: 'Backend fallback', type: 'expense', spent: 200_000 };
      await setupWith(summaryWith(cop({ categories: [uncategorized] })));
      const language = TestBed.inject(LanguageService);
      language.setLanguage('es-CO');
      const { fixture, element } = render();
      const label = () => element.querySelector('[data-testid="category-row"] span')?.textContent?.trim();

      expect(label()).toBe('Sin categorizar');

      language.setLanguage('en-US');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(label()).toBe('Uncategorized');
    });

    it('shows up to five categories without scrolling', async () => {
      await setupWith(summaryWith(cop({ categories: categories(5) })));
      const { element } = render();
      const list = element.querySelector('[data-testid="categories-scroll"]')!;

      expect(element.querySelectorAll('[data-testid="category-row"]').length).toBe(5);
      expect(list.classList.contains('categories-scroll')).toBe(false);
      expect(list.hasAttribute('tabindex')).toBe(false);
      expect(element.querySelector('[data-testid="categories-more"]')).toBeNull();
    });

    it('scrolls the sixth category and says one more is hidden', async () => {
      await setupWith(summaryWith(cop({ categories: categories(6) })));
      const { element } = render();
      const list = element.querySelector('[data-testid="categories-scroll"]')!;

      expect(list.classList.contains('categories-scroll')).toBe(true);
      expect(list.getAttribute('tabindex')).toBe('0');
      expect(list.getAttribute('role')).toBe('region');
      expect(list.getAttribute('aria-label')).toBe('Spending by category, 6 categories');
      expect(text(element, 'categories-more')).toBe('1 more category: scroll to see it');
    });

    it('counts several hidden categories in Spanish', async () => {
      await setupWith(summaryWith(cop({ categories: categories(7) })));
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(text(element, 'categories-more')).toBe('2 categorías más: desliza para verlas');
    });
  });

  describe('with the recent movements', () => {
    /** Monta la vista con estos movimientos y devuelve el repositorio falso. */
    async function renderWith(movements: RecentMovement[]) {
      const recent = new FakeRecentMovementsRepository(TODAY);
      recent.movements = movements;
      await setup({ recent });

      return { recent, ...render() };
    }

    /** Párrafos de cada fila (título, meta, monto y lo que llegó) separados por « | ». */
    function rows(element: HTMLElement): string[] {
      return [...element.querySelectorAll('[data-testid="recent-movement"]')].map((row) =>
        [...row.querySelectorAll('p')].map((p) => p.textContent!.replace(/\s+/g, ' ').trim()).join(' | '),
      );
    }

    it('asks for the last six movements', async () => {
      const { recent } = await renderWith([]);

      expect(RECENT_MOVEMENTS_LIMIT).toBe(6);
      expect(recent.requested).toEqual([RECENT_MOVEMENTS_LIMIT]);
    });

    it('links to every transaction', async () => {
      const { element } = await renderWith([]);
      const link = element.querySelector('[data-testid="recent-see-all"]')!;

      expect(link.getAttribute('href')).toBe('/transactions');
      expect(link.textContent?.trim()).toBe('See all');
    });

    it('says when there are no movements yet', async () => {
      const { element } = await renderWith([]);

      expect(text(element, 'recent-empty')).toBe('No transactions yet.');
      expect(element.querySelector('[data-testid="movement-day"]')).toBeNull();
    });

    it('names today with its date, yesterday alone and older days by their date', async () => {
      const older = daysBefore(TODAY, 4);
      const { element } = await renderWith([
        recentMovement(TODAY, { id: 1 }),
        recentMovement(daysBefore(TODAY, 1), { id: 2 }),
        recentMovement(older, { id: 3 }),
      ]);
      const headings = [...element.querySelectorAll('[data-testid="movement-day"] h3')].map((h3) =>
        h3.textContent!.replace(/\s+/g, ' ').trim(),
      );

      expect(headings[0]).toBe(`Today · ${formatDate(`${TODAY}T00:00:00`, 'EEEE, MMMM d', 'en-US')}`);
      expect(headings[1]).toBe('Yesterday');
      expect(headings[2]).toBe(formatDate(`${older}T00:00:00`, 'EEEE, MMMM d', 'en-US'));
    });

    it('signs an income and shows the account it reached', async () => {
      const { element } = await renderWith([
        recentMovement(TODAY, {
          kind: 'income',
          description: 'Pago Estudio Norte',
          amount: 3_200_000,
          categoryName: 'Freelance',
          fromAccountName: 'Otra',
          toAccountName: 'Bancolombia',
        }),
      ]);

      expect(rows(element)).toEqual(['Pago Estudio Norte | Freelance · Bancolombia | Income+ COP 3,200,000']);
    });

    it('signs an expense and shows the account it left', async () => {
      const { element } = await renderWith([
        recentMovement(TODAY, { description: 'Mercado', amount: 186_400, categoryName: 'Comida', fromAccountName: 'Nequi', toAccountName: 'Otra' }),
      ]);

      expect(rows(element)).toEqual(['Mercado | Comida · Nequi | Expense− COP 186,400']);
    });

    it('counts the installments of a purchase only when there are several', async () => {
      const { element } = await renderWith([
        recentMovement(TODAY, { id: 1, description: 'Portátil', categoryName: 'Tecnología', fromAccountName: 'Visa', installments: 12 }),
        recentMovement(TODAY, { id: 2, description: 'Café', categoryName: 'Comida', fromAccountName: 'Visa', installments: 1 }),
      ]);

      expect(rows(element)[0]).toContain('Tecnología · Visa · 12 installments');
      expect(rows(element)[1]).toContain('Comida · Visa |');
      expect(rows(element)[1]).not.toContain('installments');
    });

    it('titles a movement without description by card payment, then category, then type', async () => {
      const { element } = await renderWith([
        recentMovement(TODAY, { id: 1, isCardPayment: true, categoryName: 'Tarjeta' }),
        recentMovement(TODAY, { id: 2, categoryName: 'Transporte' }),
        recentMovement(TODAY, { id: 3, categoryName: null }),
      ]);

      // El título es el primer párrafo del primer bloque de texto de la fila (el ícono es un span).
      const titles = [...element.querySelectorAll('[data-testid="recent-movement"] > div:first-of-type > p:first-child')].map((p) =>
        p.textContent!.trim(),
      );

      expect(titles).toEqual(['Card payment', 'Transporte', 'Expense']);
    });

    it('prefers the description over the card payment label', async () => {
      const { element } = await renderWith([recentMovement(TODAY, { description: 'Pago Visa octubre', isCardPayment: true })]);

      expect(rows(element)[0]).toMatch(/^Pago Visa octubre \|/);
      expect(rows(element)[0]).not.toContain('Card payment');
    });

    it('shows a transfer as a route without a sign', async () => {
      const { element } = await renderWith([
        recentMovement(TODAY, { kind: 'transfer', amount: 500_000, categoryName: null, fromAccountName: 'Bancolombia', toAccountName: 'Nequi' }),
      ]);

      expect(rows(element)).toEqual(['Transfer | Bancolombia → Nequi | Transfer COP 500,000']);
      expect(element.querySelector('[data-testid="recent-destination"]')).toBeNull();
    });

    it('shows the amount in the currency of the movement and what arrived in another currency', async () => {
      const { element } = await renderWith([
        recentMovement(TODAY, {
          kind: 'transfer',
          amount: 400.5,
          currency: 'USD',
          categoryName: null,
          fromAccountName: 'Wise',
          toAccountName: 'Bancolombia',
          destination: { amount: 1_600_000, currency: 'COP' },
        }),
      ]);

      // Símbolo «wide» de la moneda: en en-US el dólar es «$» y el peso «COP».
      expect(rows(element)[0]).toMatch(/\| Transfer \$400\.50 \|/);
      expect(text(element, 'recent-destination')).toBe('COP 1,600,000 received');
    });

    it('masks the movement amounts with the others', async () => {
      const { fixture, element } = await renderWith([
        recentMovement(TODAY, { kind: 'transfer', amount: 400, currency: 'USD', destination: { amount: 1_600_000, currency: 'COP' } }),
      ]);

      element.querySelector<HTMLButtonElement>('[data-testid="toggle-amounts"]')!.click();
      fixture.detectChanges();

      expect(rows(element)[0]).toContain('| Transfer ••••• |');
      expect(text(element, 'recent')).not.toContain('400');
      expect(text(element, 'recent')).not.toContain('1,600,000');
      expect(text(element, 'recent-destination')).toBe('••••• received');
    });

    it('translates the rows into Spanish', async () => {
      const recent = new FakeRecentMovementsRepository(TODAY);
      recent.movements = [
        recentMovement(TODAY, { id: 1, isCardPayment: true, categoryName: null, fromAccountName: 'Nequi', installments: 3 }),
        recentMovement(TODAY, {
          id: 2,
          kind: 'transfer',
          amount: 400,
          currency: 'USD',
          categoryName: null,
          fromAccountName: 'Wise',
          toAccountName: 'Bancolombia',
          destination: { amount: 1_600_000, currency: 'COP' },
        }),
      ];
      await setup({ recent });
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(text(element, 'recent')).toContain('Movimientos recientes');
      expect(text(element, 'recent-see-all')).toBe('Ver todos');
      expect(rows(element)[0]).toContain('Pago de tarjeta');
      expect(rows(element)[0]).toContain('Nequi · 3 cuotas');
      expect(rows(element)[1]).toContain('Transferencia');
      expect(rows(element)[1]).toContain('Wise → Bancolombia');
      // En es-CO el dólar se distingue del peso: «US$ 400» frente a «$ 1.600.000».
      expect(rows(element)[1]).toContain('Transferencia US$ 400 |');
      expect(text(element, 'recent-destination')).toBe('Llegan $ 1.600.000');
    });

    it('names an advance and its fee without description, and counts the installments of the advance', async () => {
      const { element } = await renderWith([
        recentMovement(TODAY, {
          id: 1,
          kind: 'transfer',
          amount: 600_000,
          categoryName: 'Avance de tarjeta',
          isCardAdvance: true,
          installments: 6,
          fromAccountName: 'Visa',
          toAccountName: 'Bancolombia',
        }),
        recentMovement(TODAY, { id: 2, amount: 15_000, categoryName: 'Comisiones bancarias', isAdvanceFee: true, fromAccountName: 'Visa' }),
        recentMovement(TODAY, { id: 3, kind: 'transfer', categoryName: null, isCardAdvance: true, fromAccountName: 'Visa', toAccountName: 'Nequi' }),
      ]);

      expect(rows(element)[0]).toBe('Card advance | Visa → Bancolombia · 6 installments | Transfer COP 600,000');
      expect(rows(element)[1]).toBe('Advance fee | Comisiones bancarias · Visa | Expense− COP 15,000');
      // Un avance de una sola cuota no la menciona.
      expect(rows(element)[2]).toMatch(/^Card advance \| Visa → Nequi \|/);
      expect(rows(element)[2]).not.toContain('installments');
    });

    it('prefers the description of an advance and of its fee', async () => {
      const { element } = await renderWith([
        recentMovement(TODAY, { id: 1, kind: 'transfer', description: 'Avance viaje', isCardAdvance: true, fromAccountName: 'Visa', toAccountName: 'Nequi' }),
        recentMovement(TODAY, { id: 2, description: 'Comisión Visa', isAdvanceFee: true }),
      ]);

      expect(rows(element)[0]).toMatch(/^Avance viaje \|/);
      expect(rows(element)[1]).toMatch(/^Comisión Visa \|/);
    });

    it('names the GMF charge and refund instead of an advance fee', async () => {
      const recent = new FakeRecentMovementsRepository(TODAY);
      recent.movements = [
        recentMovement(TODAY, { id: 1, categoryName: 'Impuestos', taxNature: 'gmfCharge' }),
        recentMovement(TODAY, { id: 2, kind: 'income', categoryName: 'Reintegros de impuestos', taxNature: 'gmfRefund' }),
      ];
      await setup({ recent });
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(rows(element)[0]).toMatch(/^Impuesto GMF \(4×1000\) \|/);
      expect(rows(element)[1]).toMatch(/^Reintegro del GMF \|/);
    });

    it('names an advance and its fee in Spanish', async () => {
      const recent = new FakeRecentMovementsRepository(TODAY);
      recent.movements = [
        recentMovement(TODAY, { id: 1, kind: 'transfer', isCardAdvance: true, installments: 3, fromAccountName: 'Visa', toAccountName: 'Nequi' }),
        recentMovement(TODAY, { id: 2, isAdvanceFee: true, categoryName: null }),
      ];
      await setup({ recent });
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(rows(element)[0]).toMatch(/^Avance de tarjeta \| Visa → Nequi · 3 cuotas \|/);
      expect(rows(element)[1]).toMatch(/^Comisión del avance \|/);
    });

    it('says it is loading while the movements arrive', async () => {
      const pending = new Subject<RecentMovement[]>();
      await setup({ recent: { recent: () => pending } as unknown as RecentMovementsRepository });
      const { fixture, element } = render();

      expect(element.querySelector('[data-testid="recent-loading"]')?.getAttribute('role')).toBe('status');
      expect(text(element, 'recent-loading')).toBe('Loading transactions…');
      expect(element.querySelector('[data-testid="movement-day"]')).toBeNull();

      pending.next([recentMovement(TODAY)]);
      fixture.detectChanges();

      expect(element.querySelector('[data-testid="recent-loading"]')).toBeNull();
      expect(element.querySelectorAll('[data-testid="recent-movement"]').length).toBe(1);
    });

    it('shows the error and retries on demand without reloading the month', async () => {
      const recent = new FakeRecentMovementsRepository(TODAY);
      recent.failWith = new DashboardError('The number of recent transactions must be between 1 and 20.', DashboardErrorCode.RecentLimitInvalid);
      const summaries = new FakeMonthSummaryRepository();
      await setup({ recent, summaries });
      const { fixture, element } = render();

      expect(element.querySelector('[data-testid="recent-error"]')?.getAttribute('role')).toBe('alert');
      expect(text(element, 'recent-error')).toContain('We could not load your recent transactions.');
      expect(text(element, 'recent-error')).toContain('The number of recent transactions must be between 1 and 20.');
      expect(text(element, 'available')).toBe('$3,800,000');

      element.querySelector<HTMLButtonElement>('[data-testid="recent-retry"]')!.click();
      fixture.detectChanges();

      expect(recent.requested).toEqual([RECENT_MOVEMENTS_LIMIT, RECENT_MOVEMENTS_LIMIT]);
      expect(summaries.requested).toEqual([CURRENT]);
      expect(element.querySelector('[data-testid="recent-error"]')).toBeNull();
      expect(element.querySelectorAll('[data-testid="movement-day"]').length).toBe(3);
    });

    it('falls back to the generic message for a failure that is not an Error', async () => {
      await setup({
        recent: { recent: () => new Observable<RecentMovement[]>((subscriber) => subscriber.error('boom')) } as unknown as RecentMovementsRepository,
      });
      const { element } = render();

      expect(element.querySelector('[data-testid="recent-error"]')).toBeTruthy();
      expect(text(element, 'recent-error')).not.toContain('boom');
    });

    it('shows the movements while the cushion is still loading', async () => {
      const cushion = new FakeCushionRepository();
      cushion.cushionSource = new Subject<Cushion>();
      await setup({ cushion });
      const { element } = render();

      expect(element.querySelector('[data-testid="cushion-loading"]')).toBeTruthy();
      expect(element.querySelectorAll('[data-testid="movement-day"]').length).toBe(3);
    });
  });

  describe('with the period closing', () => {
    it('shows the month selector and proposes closing the month that ended', async () => {
      const periods = new FakePeriodRepository();
      periods.pendingPeriod = { year: 2026, month: 10, endedOn: '2026-10-31', autoCloseOn: null, canClose: true, closesFrom: '2026-10' };
      await setup({ periods });
      const { fixture, element } = render();

      expect(element.querySelector('[data-testid="period-selector"]')).toBeTruthy();
      expect(text(element, 'period-banner')).toContain('October is over. Close it?');

      element.querySelector<HTMLButtonElement>('[data-testid="period-banner-review"]')!.click();
      fixture.detectChanges();

      expect(periods.calls).toContain('review 2026-10');
    });

    it('marks the days of a closed month', async () => {
      const periods = new FakePeriodRepository();
      periods.years[2026] = periodYear(2026, Array(10).fill('closed').concat(['current']));
      const recent = new FakeRecentMovementsRepository(TODAY);
      recent.movements = [
        recentMovement('2026-10-20', { id: 1 }),
        recentMovement('2026-10-19', { id: 2 }),
        recentMovement('2026-10-17', { id: 3 }),
      ];
      await setup({ periods, recent });
      const { element } = render();

      expect(element.querySelectorAll('[data-testid="movement-day"] [data-testid="closed-month-badge"]').length).toBe(3);
    });

    it('does not mark the days while their month is open', async () => {
      await setup();
      const { element } = render();

      expect(element.querySelector('[data-testid="closed-month-badge"]')).toBeNull();
      expect(element.querySelector('[data-testid="period-banner"]')).toBeNull();
    });
  });
});
