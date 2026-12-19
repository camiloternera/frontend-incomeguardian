import { TestBed } from '@angular/core/testing';
import { InfoTooltipComponent } from './info-tooltip.component';

function render(text = 'Dinero recibido durante el período.', label = 'Qué significa Ingresos') {
  const fixture = TestBed.createComponent(InfoTooltipComponent);
  fixture.componentRef.setInput('text', text);
  fixture.componentRef.setInput('label', label);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const trigger = host.querySelector<HTMLButtonElement>('[data-testid="info-tooltip-trigger"]')!;
  const panel = host.querySelector<HTMLElement>('[data-testid="info-tooltip-panel"]')!;

  return { fixture, host, trigger, panel };
}

describe('InfoTooltipComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [InfoTooltipComponent] }).compileComponents();
  });

  it('starts closed but keeps the text linked for screen readers', () => {
    const { trigger, panel } = render();

    expect(panel.hidden).toBe(true);
    expect(panel.getAttribute('role')).toBe('tooltip');
    expect(trigger.getAttribute('aria-describedby')).toBe(panel.id);
    expect(trigger.getAttribute('aria-label')).toBe('Qué significa Ingresos');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(panel.textContent?.trim()).toBe('Dinero recibido durante el período.');
  });

  it('opens on hover and closes when the pointer leaves', () => {
    const { fixture, host, panel } = render();

    host.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);

    host.dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(panel.hidden).toBe(true);
  });

  it('opens with keyboard focus and closes with Escape', () => {
    const { fixture, trigger, panel } = render();

    trigger.dispatchEvent(new FocusEvent('focus'));
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(panel.hidden).toBe(true);
  });

  it('closes when focus leaves', () => {
    const { fixture, trigger, panel } = render();

    trigger.dispatchEvent(new FocusEvent('focus'));
    trigger.dispatchEvent(new FocusEvent('blur'));
    fixture.detectChanges();

    expect(panel.hidden).toBe(true);
  });

  it('a tap pins it open (focus then click) and a second tap closes it', () => {
    const { fixture, host, trigger, panel } = render();

    // En un toque llegan el foco y el clic; la burbuja queda fija aunque el mouse "salga".
    trigger.dispatchEvent(new FocusEvent('focus'));
    trigger.click();
    host.dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);

    trigger.click();
    fixture.detectChanges();
    expect(panel.hidden).toBe(true);
  });

  it('closes on a tap outside and on Escape anywhere', () => {
    const { fixture, trigger, panel } = render();

    trigger.click();
    fixture.detectChanges();
    expect(panel.hidden).toBe(false);

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(panel.hidden).toBe(true);

    trigger.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(panel.hidden).toBe(true);
  });

  it('stays inside a narrow screen', () => {
    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });

    try {
      const { fixture, trigger, panel } = render();
      vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 100, 16, 16));

      trigger.click();
      fixture.detectChanges();

      const left = parseFloat(panel.style.left);
      const panelWidth = parseFloat(panel.style.width);
      expect(left).toBeGreaterThanOrEqual(16);
      expect(left + panelWidth).toBeLessThanOrEqual(320 - 16);
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    }
  });
});
