import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';

describe('App shell', () => {
  it('renders the header, main landmark, skip link and licence footer', async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main');
    expect(root.querySelector('header .brand')?.textContent).toContain('Docs Assistant');
    expect(root.querySelector('main#main')).not.toBeNull();
    expect(root.querySelector('footer')?.textContent).toContain('not affiliated with or endorsed');
    expect(root.querySelector('nav')?.getAttribute('aria-label')).toBe('Main');
  });
});
