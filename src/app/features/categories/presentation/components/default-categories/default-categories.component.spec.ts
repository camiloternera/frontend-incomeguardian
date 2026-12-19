import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '@core/i18n/i18n.testing';
import { LanguageService } from '@core/i18n/language.service';
import { CategoryError } from '../../../domain/category-error';
import { FakeCategoryRepository, fakeCategoriesRoutes } from '../../category-repository.fake';

/** Fase 03: agregar las categorías predeterminadas desde el listado de categorías. */
describe('DefaultCategoriesComponent', () => {
  let fake: FakeCategoryRepository;

  beforeEach(async () => {
    localStorage.clear();
    fake = new FakeCategoryRepository();
    await TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [provideRouter(fakeCategoriesRoutes(fake))],
    }).compileComponents();
  });

  async function openDefaults() {
    const harness = await RouterTestingHarness.create('/categories');
    const element = harness.routeNativeElement as HTMLElement;
    await settle(harness);
    query(element, 'toggle-default-categories')!.click();
    await settle(harness);

    return { harness, element };
  }

  async function settle(harness: RouterTestingHarness): Promise<void> {
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  function query(element: HTMLElement, testId: string): HTMLElement | null {
    return element.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  }

  function text(element: HTMLElement, testId: string): string {
    return query(element, testId)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  it('shows which defaults are missing, which the user has and which names are taken', async () => {
    const { element } = await openDefaults();

    expect(query(element, 'toggle-default-categories')?.getAttribute('aria-expanded')).toBe('true');
    expect(text(element, 'default-categories-summary')).toBe('You are missing 2 of 5 default categories.');
    expect(query(element, 'default-missing-food')).not.toBeNull();
    expect(query(element, 'default-missing-financial_costs')).not.toBeNull();
    expect(query(element, 'default-present-pets')).not.toBeNull();
    expect(text(element, 'default-taken-sales')).toContain('“Ventas” will not be added');
    expect(text(element, 'default-categories-add')).toBe('Add 2 categories');
  });

  it('adds the missing ones, reloads the list and tells how many arrived (cases 5 and 6)', async () => {
    const { harness, element } = await openDefaults();
    const before = fake.categories.length;

    query(element, 'default-categories-add')!.click();
    await settle(harness);

    expect(fake.addDefaultsCalls).toBe(1);
    expect(fake.categories.length).toBe(before + 2);
    // Las del usuario no se tocan: «Mascotas» sigue con su descripción.
    expect(fake.categories.find((category) => category.name === 'Mascotas')?.description).toBe('Comida y veterinario');
    expect(text(element, 'category-notice')).toContain('You added 2 default categories.');
    expect(text(element, 'default-categories-summary')).toBe('You already have all the default categories.');
    // Ya no hay nada que agregar: el botón desaparece y repetirlo no crea duplicados.
    expect(query(element, 'default-categories-add')).toBeNull();
  });

  it('shows the load error and retries', async () => {
    fake.failWith = new CategoryError('Server down');
    const harness = await RouterTestingHarness.create('/categories');
    const element = harness.routeNativeElement as HTMLElement;
    await settle(harness);
    fake.failWith = new CategoryError('Server down');
    query(element, 'toggle-default-categories')!.click();
    await settle(harness);

    expect(text(element, 'default-categories-error')).toBe('Server down');
  });

  it('closes from its own button', async () => {
    const { harness, element } = await openDefaults();

    query(element, 'default-categories-close')!.click();
    await settle(harness);

    expect(query(element, 'default-categories')).toBeNull();
  });

  it('is translated into Spanish', async () => {
    TestBed.inject(LanguageService).setLanguage('es-CO');
    const { element } = await openDefaults();

    expect(text(element, 'toggle-default-categories')).toBe('Agregar categorías predeterminadas');
    expect(text(element, 'default-categories-summary')).toBe('Te faltan 2 de 5 categorías predeterminadas.');
  });
});
