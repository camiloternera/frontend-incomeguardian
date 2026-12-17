import { formatDate } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject } from 'rxjs';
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
  MonthSummary,
  SummaryMonth,
  monthKey,
  monthOfDay,
  todayInDashboardZone,
} from '../../../domain/month-summary';
import { MonthSummaryRepository } from '../../../domain/month-summary.repository';
import { monthOutlook } from '../../../domain/overview-insights';
import { RECENT_MOVEMENTS_LIMIT, RecentMovement } from '../../../domain/recent-movement';
import { RecentMovementsRepository } from '../../../domain/recent-movements.repository';
import { FakeCushionRepository, sampleCushion } from '../../cushion-repository.fake';
import { FakeMonthSummaryRepository, sampleMonthSummary } from '../../month-summary-repository.fake';
import { FakeRecentMovementsRepository, daysBefore, recentMovement } from '../../recent-movements-repository.fake';

/** El bloque principal pide el mes en curso en hora de Colombia: depende del reloj real. */
const TODAY = todayInDashboardZone();
const CURRENT: SummaryMonth = monthOfDay(TODAY);
const LAST_DAY = new Date(Date.UTC(CURRENT.year, CURRENT.month, 0)).getUTCDate();
const MONTH_END = `${monthKey(CURRENT)}-${String(LAST_DAY).padStart(2, '0')}`;

/** Lo que el bloque principal calcula para unas cifras del mes en curso. */
function outlookOf(figures: CurrencyMonth) {
  return monthOutlook({
    month: monthKey(CURRENT),
    asOf: TODAY,
    income: figures.income,
    expenses: figures.spent,
    committed: figures.committed,
  });
}

/** Resumen del mes en curso con las monedas dadas. */
function summaryWith(...currencies: CurrencyMonth[]): MonthSummary {
  return { ...CURRENT, currencies };
}

/** Pesos del mes de ejemplo (6 meses de historial y 6 categorías), con cambios. */
function cop(overrides: Partial<CurrencyMonth> = {}): CurrencyMonth {
  return { ...sampleMonthSummary(CURRENT).currencies[0], ...overrides };
}

/** Dólares del mes de ejemplo (1 mes de historial y 1 categoría), con cambios. */
function usd(overrides: Partial<CurrencyMonth> = {}): CurrencyMonth {
  return { ...sampleMonthSummary(CURRENT).currencies[1], ...overrides };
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
}

async function setup({ cushion = new FakeCushionRepository(), periods = new FakePeriodRepository(), summaries, recent }: Setup = {}) {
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

/** Segmentos de la barra del reparto y textos de su leyenda. */
function split(element: HTMLElement) {
  const bar = element.querySelector('[data-testid="hero-split"]')!;
  const legend = [...(bar.parentElement?.querySelectorAll('ul li') ?? [])].map((item) => item.textContent!.replace(/\s+/g, ' ').trim());

  return { bar, segments: bar.querySelectorAll('span').length, legend };
}

/** Indicadores, flujo de caja y categorías solo existen con cifras del mes en la moneda activa. */
/** Filas de «En qué se fue» como «nombre | monto · %». */
function categoryRows(element: HTMLElement): string[] {
  return [...element.querySelectorAll('[data-testid="category-row"]')].map((row) => {
    const [name, amount] = [...row.querySelectorAll('span')].map((span) => span.textContent!.replace(/\s+/g, ' ').trim());
    return `${name} | ${amount}`;
  });
}

function expectNoMonthSections(element: HTMLElement): void {
  for (const testId of ['stats', 'cash-flow', 'categories']) {
    expect(element.querySelector(`[data-testid="${testId}"]`)).toBeNull();
  }
}

describe('HomePageComponent', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('with the sample month', () => {
    let fake: FakeMonthSummaryRepository;

    beforeEach(async () => {
      fake = await setup();
    });

    it('asks the backend for the current month in Colombian time', () => {
      render();

      expect(fake.requested).toEqual([CURRENT]);
    });

    it('leads with what is available to spend until the end of the month', () => {
      const { element } = render();

      expect(text(element, 'available')).toBe('$2,840,000');
      expect(text(element, 'available-currency')).toBe('COP');
      expect(text(element, 'hero')).toContain(`Available to spend until ${formatDate(`${MONTH_END}T00:00:00`, 'MMMM d', 'en-US')}`);
      expect(text(element, 'hero-summary')).toBe(
        "You received $6,200,000 in 3 payments this month. You've spent $2,360,000 and have $1,000,000 committed to your budget limits.",
      );
    });

    it('splits the income into spent, committed and available', () => {
      const { element } = render();
      const { bar, segments, legend } = split(element);

      expect(segments).toBe(3);
      expect(bar.getAttribute('role')).toBe('img');
      expect(bar.getAttribute('aria-label')).toBe("This month's income: 38.1% spent, 16.1% committed and 45.8% available");
      expect(legend).toEqual(['Spent 38.1%', 'Committed 16.1%', 'Available 45.8%']);
    });

    it('spreads what is available over the days left', () => {
      const { element } = render();
      const { daysLeft } = outlookOf(cop());

      if (daysLeft === 0) {
        expect(element.querySelector('[data-testid="per-day"]')).toBeNull();
      } else if (daysLeft === 1) {
        expect(text(element, 'per-day')).toContain('for the last day of the month');
      } else {
        expect(text(element, 'per-day')).toContain(`for the next ${daysLeft} days`);
      }
    });

    it('shows how long the savings last against the goal', () => {
      const { element } = render();

      expect(text(element, 'cushion')).toContain('2.4 months');
      expect(text(element, 'cushion')).toContain('Goal: 6 months · Davivienda ahorros, Bolsillo Nu');
      expect(element.querySelectorAll('[data-testid="cushion-meter"] > span').length).toBe(6);
    });

    it('compares the month with the average of the previous months in the history', () => {
      const { element } = render();
      const { daysLeft } = outlookOf(cop());

      expect(element.querySelectorAll('[data-testid="stats"] > [data-testid^="stat-"]').length).toBe(2);
      expect(element.querySelector('[data-testid="stat-savings"]')).toBeNull();
      expect(text(element, 'stat-income')).toContain('$6,200,000');
      expect(text(element, 'stat-income')).toContain('18.3% above your 5-month average');
      expect(text(element, 'stat-expenses')).toContain('$2,360,000');
      // Promedio de gasto de los 5 meses anteriores: 3.880.000.
      expect(text(element, 'stat-expenses')).toContain(
        daysLeft > 1 ? `60.8% of your average, ${daysLeft} days before month end` : '60.8% of your monthly average',
      );
    });

    it('lists the spending by category with its share', () => {
      const { element } = render();
      // Nombres tal cual llegan del backend; parte sobre el total de categorías (2.360.000).
      expect(categoryRows(element)).toEqual([
        'Vivienda | $1,150,000 · 48.7%',
        'Comida y mercado | $520,000 · 22%',
        'Transporte | $240,000 · 10.2%',
        'Suscripciones | $180,000 · 7.6%',
        'Salud | $150,000 · 6.4%',
        'Ahorro | $120,000 · 5.1%',
      ]);
    });

    it('groups the recent movements by day', () => {
      const { element } = render();
      const days = element.querySelectorAll('[data-testid="movement-day"]');

      expect(days.length).toBe(3);
      expect(days[0].querySelector('h3')?.textContent).toContain('Today');
      expect(days[1].querySelector('h3')?.textContent).toContain('Yesterday');
      expect(days[0].querySelectorAll('li').length).toBe(2);
    });

    it('draws a pair of bars per month of the history and the income average', () => {
      const { element } = render();

      expect(element.querySelectorAll('app-cash-flow-chart svg rect').length).toBe(12);
      expect(element.querySelector('app-cash-flow-chart line[stroke-dasharray]')).toBeTruthy();
      expect(text(element, 'cash-flow')).toContain('· last 6 months');
      // Promedio de ingreso de los 5 meses anteriores: 5.240.000.
      expect(text(element, 'chart-average')).toBe('Average $5.2M');
    });

    it('masks every amount on demand', () => {
      const { fixture, element } = render();
      const toggle = element.querySelector('[data-testid="toggle-amounts"]') as HTMLButtonElement;

      toggle.click();
      fixture.detectChanges();

      expect(toggle.getAttribute('aria-pressed')).toBe('true');
      expect(text(element, 'available')).toBe('•••••');
      expect(text(element, 'hero-summary')).toBe(
        "You received ••••• in 3 payments this month. You've spent ••••• and have ••••• committed to your budget limits.",
      );
      if (element.querySelector('[data-testid="per-day"]')) {
        expect(text(element, 'per-day')).toContain('•••••');
        expect(text(element, 'per-day')).not.toContain('$');
      }
      expect(element.textContent).not.toContain('6,200,000');
      expect(element.textContent).not.toContain('2,840,000');
      expect(element.textContent).not.toContain('3,200,000');
      expect(text(element, 'stat-income')).toContain('•••••');
      expect(text(element, 'stat-expenses')).toContain('•••••');
      expect(text(element, 'stat-expenses')).not.toContain('2,360,000');
      expect(text(element, 'chart-average')).toBe('Average •••••');
      expect(categoryRows(element)[0]).toBe('Vivienda | ••••• · 48.7%');
      expect(text(element, 'categories')).not.toContain('1,150,000');
      const ticks = [...element.querySelectorAll('app-cash-flow-chart svg text')].map((tick) => tick.textContent!.trim());
      expect(ticks.some((label) => /\d/.test(label) && !/^[A-Za-z]/.test(label))).toBe(false);
      expect(toggle.textContent).toContain('Show amounts');
    });

    it('translates the view into Spanish', () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(element.querySelector('h1')?.textContent).toContain('Resumen');
      expect(text(element, 'hero')).toContain(
        `Disponible para gastar hasta el ${formatDate(`${MONTH_END}T00:00:00`, "d 'de' MMMM", 'es-CO')}`,
      );
      expect(text(element, 'hero-summary')).toContain('comprometido en tus topes del presupuesto');
      expect(element.textContent).toContain('Flujo de caja');
      expect(element.textContent).toContain('Vivienda');
      expect(text(element, 'chart-average')).toBe('Promedio $5,2 M');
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
        } as MonthSummaryRepository,
      });
      const { fixture, element } = render();

      expect(requested).toEqual([CURRENT]);
      expect(element.querySelector('[data-testid="hero-loading"]')?.getAttribute('role')).toBe('status');
      expect(text(element, 'hero-loading')).toBe("Working out what's available this month…");
      // El esqueleto es visual; el texto queda solo para lectores de pantalla.
      expect(element.querySelector('[data-testid="hero-loading"] .sr-only')?.textContent?.trim()).toBe(
        "Working out what's available this month…",
      );
      expect(element.querySelector('[data-testid="available"]')).toBeNull();
      expectNoMonthSections(element);

      pending.next(summaryWith(cop()));
      fixture.detectChanges();

      expect(element.querySelector('[data-testid="hero-loading"]')).toBeNull();
      expect(text(element, 'available')).toBe('$2,840,000');
    });
  });

  describe('without anything committed', () => {
    beforeEach(() => setupWith(summaryWith(cop({ income: 5_000_000, incomePayments: 2, spent: 1_000_000, committed: 0 }))));

    it('leaves the committed part out of the sentence and the split', () => {
      const { element } = render();
      const { bar, segments, legend } = split(element);

      expect(text(element, 'available')).toBe('$4,000,000');
      expect(text(element, 'hero-summary')).toBe("You received $5,000,000 in 2 payments this month and you've spent $1,000,000.");
      expect(segments).toBe(2);
      expect(bar.getAttribute('aria-label')).toBe("This month's income: 20% spent and 80% available");
      expect(legend).toEqual(['Spent 20%', 'Available 80%']);
    });
  });

  describe('with a single income payment', () => {
    it('says it came in one payment', async () => {
      await setupWith(summaryWith(cop({ incomePayments: 1 })));
      const { element } = render();

      expect(text(element, 'hero-summary')).toContain('You received $6,200,000 in one payment this month.');
      expect(text(element, 'hero-summary')).toContain('committed to your budget limits');
    });

    it('says it came in one payment without anything committed', async () => {
      await setupWith(summaryWith(cop({ incomePayments: 1, committed: 0 })));
      const { element } = render();

      expect(text(element, 'hero-summary')).toBe("You received $6,200,000 in one payment this month and you've spent $2,360,000.");
    });
  });

  describe('when the month is overspent', () => {
    it('says so calmly and drops the daily amount', async () => {
      // Lo gastado ya supera lo recibido.
      await setupWith(summaryWith(cop({ income: 3_000_000, incomePayments: 1, spent: 3_200_000, committed: 400_000 })));
      const { element } = render();

      expect(text(element, 'hero')).toContain("This month you've used more than you received");
      expect(text(element, 'hero')).not.toContain('Available to spend until');
      expect(text(element, 'hero')).not.toContain("This month's limits add up to more than you received");
      expect(text(element, 'hero-summary')).toContain("What you've spent plus what's committed to your limits is $600,000 more");
      expect(element.querySelector('[data-testid="per-day"]')).toBeNull();
    });

    it('shows the big negative amount with a typographic minus sign', async () => {
      await setupWith(summaryWith(cop({ income: 3_000_000, incomePayments: 1, spent: 3_200_000, committed: 400_000 })));
      const { element } = render();

      expect(text(element, 'available')).toBe('−$600,000');
      expect(text(element, 'available')).not.toContain('-');
    });

    it('leaves the empty available part out of the split', async () => {
      await setupWith(summaryWith(cop({ income: 3_000_000, incomePayments: 1, spent: 3_200_000, committed: 400_000 })));
      const { element } = render();
      const { segments, legend } = split(element);

      expect(segments).toBe(2);
      expect(legend.map((item) => item.split(' ')[0])).toEqual(['Spent', 'Committed']);
      expect(legend.join(' ')).not.toContain('Available');
    });

    it('treats spending without income as overspent', async () => {
      await setupWith(summaryWith(cop({ income: 0, incomePayments: 0, spent: 50_000, committed: 0 })));
      const { element } = render();

      expect(element.querySelector('[data-testid="hero-empty"]')).toBeNull();
      expect(text(element, 'hero')).toContain("This month you've used more than you received");
      expect(text(element, 'hero-summary')).toContain('$50,000 more than what came in');
      expect(element.querySelector('[data-testid="per-day"]')).toBeNull();
    });
  });

  describe('when the limits add up to more than the income', () => {
    it('warns about the limits while spending is still within the income', async () => {
      await setupWith(summaryWith(cop({ income: 1_000_000, incomePayments: 1, spent: 800_000, committed: 500_000 })));
      const { element } = render();

      expect(text(element, 'hero')).toContain("This month's limits add up to more than you received");
      expect(text(element, 'hero')).not.toContain("This month you've used more than you received");
      expect(text(element, 'hero')).not.toContain('Available to spend until');
      expect(text(element, 'hero-summary')).toBe(
        "If you spend what's left of your limits, you'd go over by $300,000. Check which budget limits you can adjust.",
      );
      expect(element.querySelector('[data-testid="per-day"]')).toBeNull();
    });

    it('treats limits without income or spending as overplanned', async () => {
      await setupWith(summaryWith(usd({ income: 0, incomePayments: 0, spent: 0, committed: 20 })));
      const { element } = render();

      expect(element.querySelector('[data-testid="hero-empty"]')).toBeNull();
      expect(text(element, 'available-currency')).toBe('USD');
      expect(text(element, 'hero')).toContain("This month's limits add up to more than you received");
      expect(text(element, 'hero-summary')).toContain("you'd go over by $20.");
      expect(element.querySelector('[data-testid="per-day"]')).toBeNull();
      // Sin ingreso no hay nada que repartir.
      expect(element.querySelector('[data-testid="hero-split"]')).toBeNull();
    });

    it('treats spending equal to the income as overplanned', async () => {
      await setupWith(summaryWith(cop({ income: 1_000_000, incomePayments: 1, spent: 1_000_000, committed: 100_000 })));
      const { element } = render();

      expect(text(element, 'hero')).toContain("This month's limits add up to more than you received");
      expect(text(element, 'hero-summary')).toContain("you'd go over by $100,000.");
    });

    it('translates the warning into Spanish', async () => {
      await setupWith(summaryWith(cop({ income: 1_000_000, incomePayments: 1, spent: 800_000, committed: 500_000 })));
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(text(element, 'hero')).toContain('Tus topes del mes superan lo que recibiste');
      expect(text(element, 'hero-summary')).toMatch(
        /^Si gastas lo que falta de tus topes, te pasarías por .*300\.000\. Revisa qué topes del presupuesto puedes ajustar\.$/,
      );
    });
  });

  describe('with an empty month', () => {
    it('invites to record the first income when there are no currencies', async () => {
      await setupWith(summaryWith());
      const { element } = render();

      expect(text(element, 'hero-empty')).toContain('You have no income, spending or limits this month yet.');
      expect(element.querySelector('[data-testid="hero-add-income"]')?.getAttribute('href')).toBe('/transactions/new/income');
      expect(element.querySelector('[data-testid="available"]')).toBeNull();
      expect(element.querySelector('[data-testid="summary-currency"]')).toBeNull();
      expectNoMonthSections(element);
    });

    it('treats a currency with every figure in zero as empty', async () => {
      await setupWith(summaryWith(cop({ income: 0, incomePayments: 0, spent: 0, committed: 0 })));
      const { element } = render();

      expect(element.querySelector('[data-testid="hero-empty"]')).toBeTruthy();
      expect(element.querySelector('[data-testid="hero-split"]')).toBeNull();
    });
  });

  describe('when the month fails to load', () => {
    it('shows the error and retries on demand', async () => {
      const fake = new FakeMonthSummaryRepository();
      fake.failWith = new DashboardError('That month is not valid.', DashboardErrorCode.PeriodInvalid);
      await setup({ summaries: fake });
      const { fixture, element } = render();

      const error = element.querySelector('[data-testid="hero-error"]');
      expect(error?.getAttribute('role')).toBe('alert');
      expect(text(element, 'hero-error')).toContain("We couldn't work out what's available this month.");
      expect(text(element, 'hero-error')).toContain('That month is not valid.');
      expect(element.querySelector('[data-testid="available"]')).toBeNull();
      expectNoMonthSections(element);

      element.querySelector<HTMLButtonElement>('[data-testid="hero-retry"]')!.click();
      fixture.detectChanges();

      expect(fake.requested).toEqual([CURRENT, CURRENT]);
      expect(element.querySelector('[data-testid="hero-error"]')).toBeNull();
      expect(text(element, 'available')).toBe('$2,840,000');
    });
  });

  describe('with several currencies', () => {
    const dollars = usd({ income: 1_200.5 });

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
      expect(element.querySelector('#summary-currency')).toBeTruthy();
      expect(options(element, harness).map((option) => option.textContent!.trim())).toEqual([
        'Colombian pesos · COP',
        'US dollars · USD',
      ]);
      expect(text(element, 'available-currency')).toBe('COP');
    });

    it('switches the amounts through ?currency= and back', async () => {
      const { harness, element } = await open();
      const router = TestBed.inject(Router);

      await choose(element, harness, 'USD');

      expect(router.url).toBe('/?currency=USD');
      expect(text(element, 'available-currency')).toBe('USD');
      expect(text(element, 'available')).toBe('$900.50');
      expect(text(element, 'stat-income')).toContain('$1,200.50');
      expect(element.querySelectorAll('app-cash-flow-chart svg rect').length).toBe(2);
      expect(categoryRows(element)).toEqual(['Software | $300 · 100%']);
      expect(text(element, 'hero-summary')).toBe("You received $1,200.50 in one payment this month and you've spent $300.");

      await choose(element, harness, 'COP');

      expect(router.url).toBe('/');
      expect(text(element, 'available')).toBe('$2,840,000');
    });

    it('opens in the currency of the URL', async () => {
      const { element } = await open('/?currency=USD');

      expect(text(element, 'available-currency')).toBe('USD');
      expect(text(element, 'available')).toBe('$900.50');
    });

    it('falls back to pesos for a currency the month does not have', async () => {
      const { element } = await open('/?currency=EUR');

      expect(text(element, 'available-currency')).toBe('COP');
      expect(text(element, 'available')).toBe('$2,840,000');
    });
  });

  describe('with dollars in whole amounts', () => {
    it('shows no decimals when the amounts are whole', async () => {
      await setupWith(summaryWith(usd()));
      const { element } = render();

      expect(text(element, 'available')).toBe('$900');
      expect(text(element, 'hero-summary')).toBe("You received $1,200 in one payment this month and you've spent $300.");
    });
  });

  describe('at the start of the month without spending', () => {
    it('leaves the empty spent part out of the split', async () => {
      await setupWith(summaryWith(cop({ spent: 0 })));
      const { element } = render();
      const { segments, legend } = split(element);

      expect(segments).toBe(2);
      expect(legend.map((item) => item.split(' ')[0])).toEqual(['Committed', 'Available']);
      expect(legend.join(' ')).not.toContain('Spent');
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
      expect(text(element, 'cushion')).not.toContain('0.0 months');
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

      expect(text(element, 'stat-income')).toContain('$6,200,000');
      expect(text(element, 'stat-income')).toContain('No earlier months with activity to compare yet');
      expect(text(element, 'stat-expenses')).toContain('No earlier months with activity to compare yet');
    });

    it('says so in Spanish', () => {
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(text(element, 'stat-income')).toContain('Aún no hay meses anteriores con movimientos para comparar');
    });

    it('draws only this month without the average', () => {
      const { element } = render();

      expect(element.querySelectorAll('app-cash-flow-chart svg rect').length).toBe(2);
      expect(text(element, 'cash-flow')).toContain('· this month');
      expect(element.querySelector('[data-testid="chart-average"]')).toBeNull();
      expect(element.querySelector('app-cash-flow-chart line[stroke-dasharray]')).toBeNull();
    });
  });

  describe('with dollars and a previous month', () => {
    it('shows the compact average with the dollar sign', async () => {
      const [current] = usd().history;
      const previous =
        current.month === 1 ? { year: current.year - 1, month: 12 } : { year: current.year, month: current.month - 1 };
      await setupWith(summaryWith(usd({ history: [{ ...previous, income: 1_000, spent: 200 }, current] })));
      const { element } = render();

      expect(text(element, 'chart-average')).toBe('Average $1K');
      expect(text(element, 'stat-income')).toContain('20% above your 1-month average');
    });
  });

  describe('when the previous months are all zero', () => {
    it('treats an average of zero as nothing to compare', async () => {
      const history = cop().history.map((point, index, all) =>
        index < all.length - 1 ? { ...point, income: 0, spent: 0 } : point,
      );
      await setupWith(summaryWith(cop({ history })));
      const { element } = render();

      expect(text(element, 'stat-income')).toContain('No earlier months with activity to compare yet');
      expect(text(element, 'stat-expenses')).toContain('No earlier months with activity to compare yet');
      expect(element.querySelector('[data-testid="chart-average"]')).toBeNull();
      expect(element.querySelectorAll('app-cash-flow-chart svg rect').length).toBe(12);
    });
  });

  describe('when the income is below the average', () => {
    it('says by how much', async () => {
      // Promedio de los 5 meses anteriores: 5.240.000; este mes 4.192.000 = 20% menos.
      await setupWith(summaryWith(cop({ income: 4_192_000 })));
      const { element } = render();

      expect(text(element, 'stat-income')).toContain('20% below your 5-month average');
    });
  });

  describe('with the dollars of the sample month', () => {
    beforeEach(() => setupWith(summaryWith(usd())));

    it('shows the indicators, one bar pair and one category in dollars', () => {
      const { element } = render();

      expect(text(element, 'stat-income')).toContain('$1,200');
      expect(text(element, 'stat-income')).toContain('No earlier months with activity to compare yet');
      expect(text(element, 'stat-expenses')).toContain('$300');
      expect(element.querySelectorAll('app-cash-flow-chart svg rect').length).toBe(2);
      expect(element.querySelector('[data-testid="chart-average"]')).toBeNull();

      expect(categoryRows(element)).toEqual(['Software | $300 · 100%']);
    });
  });

  describe('with the categories of the month', () => {
    it('says when nothing was spent by category', async () => {
      await setupWith(summaryWith(cop({ categories: [] })));
      const { element } = render();

      expect(element.querySelector('[data-testid="category-row"]')).toBeNull();
      expect(element.querySelector('[data-testid="categories-scroll"]')).toBeNull();
      expect(text(element, 'categories')).toContain('No spending this month yet.');
    });

    it('labels the spending without category as uncategorized in the active language', async () => {
      const uncategorized: CategorySpent = { categoryId: null, name: 'Sin categorizar', type: 'expense', spent: 200_000 };
      await setupWith(summaryWith(cop({ categories: [...categories(1), uncategorized] })));
      const { element } = render();

      const rows = Array.from(element.querySelectorAll('[data-testid="category-row"]'));
      expect(rows.length).toBe(2);
      expect(rows[1].textContent).toContain('Uncategorized');
      expect(rows[1].textContent).not.toContain('Sin categorizar');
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
      expect(list.hasAttribute('role')).toBe(false);
      expect(list.hasAttribute('aria-label')).toBe(false);
      expect(element.querySelector('[data-testid="categories-more"]')).toBeNull();
    });

    it('scrolls the sixth category and says one more is hidden', async () => {
      await setupWith(summaryWith(cop()));
      const { element } = render();
      const list = element.querySelector('[data-testid="categories-scroll"]')!;

      expect(list.classList.contains('categories-scroll')).toBe(true);
      expect(list.getAttribute('tabindex')).toBe('0');
      expect(list.getAttribute('role')).toBe('region');
      expect(list.getAttribute('aria-label')).toBe('Spending by category, 6 categories');
      expect(text(element, 'categories-more')).toBe('1 more category: scroll to see it');
    });

    it('counts several hidden categories', async () => {
      await setupWith(summaryWith(cop({ categories: categories(8) })));
      const { element } = render();

      expect(element.querySelectorAll('[data-testid="category-row"]').length).toBe(8);
      expect(element.querySelector('[data-testid="categories-scroll"]')!.getAttribute('aria-label')).toBe(
        'Spending by category, 8 categories',
      );
      expect(text(element, 'categories-more')).toBe('3 more categories: scroll to see them');
    });

    it('translates the scroll hint into Spanish', async () => {
      await setupWith(summaryWith(cop({ categories: categories(7) })));
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(text(element, 'categories-more')).toBe('2 categorías más: desliza para verlas');
    });

    it('translates a single hidden category into Spanish', async () => {
      await setupWith(summaryWith(cop()));
      TestBed.inject(LanguageService).setLanguage('es-CO');
      const { element } = render();

      expect(text(element, 'categories-more')).toBe('1 categoría más: desliza para verla');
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
      expect(text(element, 'available')).toBe('$2,840,000');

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
