import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { (globalThis as any).matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} }); });
import { initHevy, render, ROUTINE } from '../src/mac/hevy';

describe('Hevy: my current routine', () => {
  it('shows the routine name, who made it, and every exercise in order', () => {
    const pane = document.createElement('div');
    render(pane, { user: 'me', name: 'Full Body', note: 'Every other day', sets: 2, exercises: ['Squat (Barbell)', 'Plank'] });
    expect(pane.querySelector('.hv-kicker')!.textContent).toBe('What I’m running right now');
    expect(pane.querySelector('h1')!.textContent).toBe('Full Body');
    expect(pane.querySelector('.hv-by')!.textContent).toBe('Created by me · Every other day');
    expect(pane.querySelector<HTMLAnchorElement>('.hv-start')!.href).toBe('https://hevy.com/user/me');
    expect([...pane.querySelectorAll('.hv-name')].map((n) => n.textContent)).toEqual(['Squat (Barbell)', 'Plank']);
    expect(pane.querySelector('.hv-sets')!.textContent).toBe('2 sets');
    expect(pane.querySelector('.hv-sec span')!.textContent).toBe('2 exercises');
  });
  it('fills the window with the real routine', () => {
    document.body.innerHTML = '<section id="w-hevy"><div class="c hv"></div></section>';
    initHevy();
    expect(document.querySelectorAll('.hv-list li').length).toBe(ROUTINE.exercises.length);
    expect(document.querySelector('.hv-sets')!.textContent).toBe('1 set');
    expect(document.querySelector('.hv-list svg, .hv-list img')).toBeNull(); // names only, no pictures
  });
});
