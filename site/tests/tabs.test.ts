import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountTabs, tabTarget } from '../src/tabs';

const html = readFileSync(resolve(__dirname, '../classic.html'), 'utf8');
const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/)![1].replace(/<script[\s\S]*?<\/script>/g, '');

const tab = (id: string) => document.getElementById(id) as HTMLButtonElement;
const key = (el: HTMLElement, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const hidden = (id: string) => document.getElementById(id)!.hidden;

beforeEach(() => { document.body.innerHTML = body; });

describe('tabs', () => {
  it('starts with Terminal selected and the database panel hidden', () => {
    mountTabs();
    expect(tab('tab-term').getAttribute('aria-selected')).toBe('true');
    expect(tab('tab-db').getAttribute('aria-selected')).toBe('false');
    expect(tab('tab-term').tabIndex).toBe(0);
    expect(tab('tab-db').tabIndex).toBe(-1);
    expect(hidden('term')).toBe(false);
    expect(hidden('lab')).toBe(true);
  });

  it('clicking Database swaps the panels, aria-selected and tabindex; clicking Terminal swaps back', () => {
    mountTabs();
    tab('tab-db').click();
    expect(hidden('term')).toBe(true);
    expect(hidden('lab')).toBe(false);
    expect(tab('tab-db').getAttribute('aria-selected')).toBe('true');
    expect(tab('tab-term').getAttribute('aria-selected')).toBe('false');
    expect(tab('tab-db').tabIndex).toBe(0);
    expect(tab('tab-term').tabIndex).toBe(-1);
    tab('tab-term').click();
    expect(hidden('term')).toBe(false);
    expect(hidden('lab')).toBe(true);
    expect(tab('tab-term').getAttribute('aria-selected')).toBe('true');
    expect(tab('tab-term').tabIndex).toBe(0);
  });

  it('arrow keys, Home and End move focus and selection, and wrap', () => {
    mountTabs();
    const sel = () => document.querySelector('[role=tab][aria-selected=true]')!.id;
    tab('tab-term').focus();
    key(tab('tab-term'), 'ArrowRight');
    expect(sel()).toBe('tab-db');
    expect(document.activeElement).toBe(tab('tab-db'));
    expect(hidden('lab')).toBe(false);
    key(tab('tab-db'), 'ArrowRight'); // wraps to the first
    expect(sel()).toBe('tab-term');
    expect(document.activeElement).toBe(tab('tab-term'));
    key(tab('tab-term'), 'ArrowLeft'); // wraps to the last
    expect(sel()).toBe('tab-db');
    expect(document.activeElement).toBe(tab('tab-db'));
    key(tab('tab-db'), 'Home');
    expect(sel()).toBe('tab-term');
    expect(document.activeElement).toBe(tab('tab-term'));
    key(tab('tab-term'), 'End');
    expect(sel()).toBe('tab-db');
    expect(document.activeElement).toBe(tab('tab-db'));
    expect(hidden('term')).toBe(true);
  });

  it('ignores other keys and does not prevent their default', () => {
    mountTabs();
    const ev = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
    tab('tab-term').dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(tab('tab-term').getAttribute('aria-selected')).toBe('true');
  });

  it('a button[data-cmd] click brings Terminal back', () => {
    mountTabs();
    tab('tab-db').click();
    expect(hidden('term')).toBe(true);
    const chip = document.querySelector<HTMLButtonElement>('button[data-cmd]')!;
    expect(chip).not.toBeNull();
    chip.click();
    expect(hidden('term')).toBe(false);
    expect(hidden('lab')).toBe(true);
    expect(tab('tab-term').getAttribute('aria-selected')).toBe('true');
  });

  it('every data-cmd button brings Terminal back', () => {
    mountTabs();
    const chips = [...document.querySelectorAll<HTMLButtonElement>('button[data-cmd]')];
    expect(chips.length).toBeGreaterThan(0);
    for (const c of chips) {
      tab('tab-db').click();
      c.click();
      expect(hidden('term')).toBe(false);
    }
  });

  it('onChange fires only on a real change, with the panel id', () => {
    const onChange = vi.fn();
    mountTabs(onChange);
    tab('tab-term').click();
    key(tab('tab-term'), 'Home');
    document.querySelector<HTMLButtonElement>('button[data-cmd]')!.click(); // already on Terminal
    expect(onChange).not.toHaveBeenCalled();
    tab('tab-db').click();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith('lab');
    tab('tab-db').click();
    expect(onChange).toHaveBeenCalledTimes(1);
    document.querySelector<HTMLButtonElement>('button[data-cmd]')!.click();
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith('term');
  });

  it('wires aria-controls and aria-labelledby to elements that exist', () => {
    const tabs = [...document.querySelectorAll<HTMLElement>('[role=tab]')];
    expect(tabs.length).toBe(2);
    for (const t of tabs) {
      const panel = document.getElementById(t.getAttribute('aria-controls')!);
      expect(panel, `panel for ${t.id}`).not.toBeNull();
      expect(panel!.getAttribute('role')).toBe('tabpanel');
      expect(panel!.getAttribute('aria-labelledby')).toBe(t.id);
    }
    const panels = [...document.querySelectorAll<HTMLElement>('[role=tabpanel]')];
    expect(panels.length).toBe(2);
    for (const p of panels) {
      const owner = document.getElementById(p.getAttribute('aria-labelledby')!);
      expect(owner, `tab for ${p.id}`).not.toBeNull();
      expect(owner!.getAttribute('role')).toBe('tab');
      expect(owner!.getAttribute('aria-controls')).toBe(p.id);
    }
  });
});

describe('tabTarget', () => {
  it('moves and wraps, and ignores other keys', () => {
    expect(tabTarget('ArrowRight', 3, 4)).toBe(0);
    expect(tabTarget('ArrowLeft', 0, 4)).toBe(3);
    expect(tabTarget('Home', 2, 4)).toBe(0);
    expect(tabTarget('End', 0, 4)).toBe(3);
    expect(tabTarget('a', 0, 4)).toBeNull();
  });
});

describe('open(panelId)', () => {
  it('shows the Database tab, focuses it and tells onChange', () => {
    const seen: string[] = [];
    const tabs = mountTabs((p) => seen.push(p));
    tabs.open('lab');
    expect(hidden('lab')).toBe(false);
    expect(hidden('term')).toBe(true);
    expect(document.activeElement).toBe(tab('tab-db'));
    expect(seen).toEqual(['lab']);
    tabs.open('lab'); // already there
    tabs.open('nope');
    expect(seen).toEqual(['lab']);
  });
});
