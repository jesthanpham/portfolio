import { beforeEach, describe, expect, it, vi } from 'vitest';

const open = vi.hoisted(() => vi.fn());
vi.mock('../src/mac/wm', () => ({ open }));
vi.mock('../src/mac/dom', () => ({
  calm: true,
  phone: { matches: false },
  $: (s: string) => document.querySelector(s),
  el: (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; },
}));

import { PROJECTS } from '../src/projects/content';
import { initQuickLook, closeQuickLook } from '../src/mac/quicklook';

const panel = () => document.querySelector<HTMLElement>('.ql')!;
const shown = () => !!document.querySelector('.ql') && !panel().hidden;
const ql = (detail: unknown) => document.dispatchEvent(new CustomEvent('quicklook', { detail }));
const key = (k: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

let inited = false;
beforeEach(() => {
  closeQuickLook();
  document.body.innerHTML = '<button id="opener">x</button>';
  document.querySelector('.ql')?.remove();
  open.mockClear();
  if (!inited) { initQuickLook(); inited = true; }
});

describe('quick look', () => {
  it('opens a project from the event', () => {
    ql({ kind: 'project', id: PROJECTS[0].id });
    expect(shown()).toBe(true);
    expect(panel().getAttribute('role')).toBe('dialog');
    expect(panel().textContent).toContain(PROJECTS[0].name);
    expect(panel().textContent).toContain(PROJECTS[0].built[0].name);
  });

  it('opens the resume with a lazy iframe', () => {
    ql({ kind: 'resume', id: 'resume' });
    expect(panel().querySelector('iframe')!.getAttribute('src')).toContain('/Benz_Pham_Resume.pdf');
    expect(panel().textContent).toContain('Benz_Pham_Resume.pdf');
    closeQuickLook();
    expect(panel().querySelector('iframe')).toBeNull();
  });

  it('opens the folder with the item count', () => {
    ql({ kind: 'folder', id: 'projects' });
    expect(panel().textContent).toContain(`${PROJECTS.length} items`);
    expect(panel().textContent).toContain(PROJECTS[1].name);
  });

  it('Escape and Space close it', () => {
    ql({ kind: 'folder', id: 'projects' });
    key('Escape');
    expect(shown()).toBe(false);
    ql({ kind: 'folder', id: 'projects' });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    key(' ');
    expect(shown()).toBe(false);
    vi.restoreAllMocks();
  });

  it('moves focus in and returns it on close', () => {
    const opener = document.getElementById('opener')!;
    opener.focus();
    ql({ kind: 'folder', id: 'projects' });
    expect(document.activeElement).toBe(panel().querySelector('.ql-open'));
    key('Escape');
    expect(document.activeElement).toBe(opener);
  });

  it('Open calls wm.open with the right id and closes', () => {
    const click = () => panel().querySelector<HTMLElement>('.ql-open')!.click();
    ql({ kind: 'project', id: PROJECTS[1].id });
    click();
    expect(open).toHaveBeenLastCalledWith(PROJECTS[1].id);
    expect(shown()).toBe(false);
    ql({ kind: 'resume', id: 'resume' });
    click();
    expect(open).toHaveBeenLastCalledWith('resume');
    ql({ kind: 'folder', id: 'projects' });
    click();
    expect(open).toHaveBeenLastCalledWith('finder');
  });

  it('arrow keys step through projects and wrap', () => {
    ql({ kind: 'project', id: PROJECTS[0].id });
    key('ArrowRight');
    expect(panel().textContent).toContain(PROJECTS[1].what);
    key('ArrowLeft');
    key('ArrowLeft');
    expect(panel().textContent).toContain(PROJECTS[PROJECTS.length - 1].what);
  });

  it('clicking outside closes it', () => {
    ql({ kind: 'folder', id: 'projects' });
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(shown()).toBe(false);
  });

  it('closes when another overlay opens and announces itself', () => {
    const heard = vi.fn();
    document.addEventListener('overlay', heard);
    ql({ kind: 'project', id: PROJECTS[0].id });
    expect((heard.mock.calls[0][0] as CustomEvent).detail).toBe('quicklook');
    expect(shown()).toBe(true);
    document.dispatchEvent(new CustomEvent('overlay', { detail: 'spotlight' }));
    expect(shown()).toBe(false);
    document.removeEventListener('overlay', heard);
  });
});
