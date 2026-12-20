// The one menu primitive: menu bar dropdowns and right-click menus are both built here.
// No dependency on the rest of the desktop, so it can be used (and tested) on its own.
export type Item =
  | 'sep'
  | { label: string; shortcut?: string; disabled?: boolean; checked?: boolean; radio?: boolean; run?: () => void; submenu?: Item[] };
type Entry = Exclude<Item, 'sep'>;

const CHECK = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.2 6.3 4.8 9 9.9 3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEVRON = '<svg viewBox="0 0 8 12" width="7" height="10" aria-hidden="true"><path d="M1.8 1.5 6.2 6l-4.4 4.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const span = (cls: string, text = '') => {
  const s = document.createElement('span');
  s.className = cls;
  if (text) s.textContent = text;
  return s;
};

const rows = (menu: HTMLElement) => [...menu.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('mi'));
const live = (menu: HTMLElement) => rows(menu).filter((r) => r.getAttribute('aria-disabled') !== 'true');
const parentRow = (menu: HTMLElement) => (menu.classList.contains('sub') ? (menu.parentElement as HTMLElement) : null);

function closeSub(row: HTMLElement) {
  const sub = row.querySelector<HTMLElement>(':scope > .mm.sub');
  if (!sub) return;
  sub.hidden = true;
  row.classList.remove('open');
  row.setAttribute('aria-expanded', 'false');
}

function openSub(row: HTMLElement, focus: boolean) {
  const sub = row.querySelector<HTMLElement>(':scope > .mm.sub');
  if (!sub || !sub.hidden) { if (focus && sub) focusFirst(sub); return; }
  // One level only: close any sibling submenu first.
  for (const o of rows(row.parentElement!)) if (o !== row) closeSub(o);
  sub.hidden = false;
  sub.classList.remove('flip');
  row.classList.add('open');
  row.setAttribute('aria-expanded', 'true');
  const r = sub.getBoundingClientRect();
  if (r.right > innerWidth - 4) sub.classList.add('flip');
  if (focus) focusFirst(sub);
}

/** Moves keyboard focus to the first enabled row of a menu built by buildMenu. */
export function focusFirst(menu: HTMLElement, last = false) {
  const r = live(menu);
  (last ? r[r.length - 1] : r[0])?.focus({ preventScroll: true });
}

export function buildMenu(items: Item[], onDone?: () => void): HTMLElement {
  return make(items, onDone, false);
}

function make(items: Item[], onDone: (() => void) | undefined, sub: boolean): HTMLElement {
  const menu = document.createElement('div');
  menu.className = sub ? 'mm sub' : 'mm';
  menu.setAttribute('role', 'menu');
  menu.tabIndex = -1;
  if (sub) menu.hidden = true;
  const checkable = items.some((i) => i !== 'sep' && i.checked !== undefined);
  if (checkable) menu.classList.add('ck');

  for (const it of items) {
    if (it === 'sep') {
      const s = document.createElement('div');
      s.className = 'ms';
      s.setAttribute('role', 'separator');
      menu.append(s);
      continue;
    }
    const row = document.createElement('div');
    row.className = 'mi';
    row.tabIndex = -1;
    row.setAttribute('role', it.checked === undefined ? 'menuitem' : it.radio ? 'menuitemradio' : 'menuitemcheckbox');
    if (it.checked !== undefined) row.setAttribute('aria-checked', String(!!it.checked));
    if (it.disabled) { row.setAttribute('aria-disabled', 'true'); row.classList.add('off'); }
    const mark = span('mk');
    if (it.checked) mark.innerHTML = CHECK;
    mark.setAttribute('aria-hidden', 'true');
    row.append(mark, span('lb', it.label));
    if (it.shortcut) { const s = span('sc', it.shortcut); s.setAttribute('aria-hidden', 'true'); row.append(s); }
    if (it.submenu) {
      row.setAttribute('aria-haspopup', 'menu');
      row.setAttribute('aria-expanded', 'false');
      const ch = span('ch');
      ch.innerHTML = CHEVRON;
      row.append(ch, make(it.submenu, onDone, true));
      row.classList.add('has-sub');
    }
    menu.append(row);
  }

  const choose = (row: HTMLElement) => {
    const entry = items.filter((i): i is Entry => i !== 'sep')[rows(menu).indexOf(row)];
    if (!entry || entry.disabled) return;
    if (entry.submenu) { openSub(row, false); return; }
    onDone?.();
    entry.run?.();
  };

  menu.addEventListener('pointerover', (e) => {
    const row = (e.target as Element).closest<HTMLElement>('.mi');
    if (!row || row.parentElement !== menu) return;
    if (row.getAttribute('aria-disabled') === 'true') { for (const o of rows(menu)) closeSub(o); return; }
    if (document.activeElement !== row) row.focus({ preventScroll: true });
    if (row.classList.contains('has-sub')) openSub(row, false);
    else for (const o of rows(menu)) closeSub(o);
  });

  menu.addEventListener('click', (e) => {
    const row = (e.target as Element).closest<HTMLElement>('.mi');
    if (!row || row.parentElement !== menu) return;
    e.stopPropagation();
    if (row.classList.contains('has-sub')) { if (row.getAttribute('aria-disabled') !== 'true') openSub(row, false); return; }
    choose(row);
  });

  let buffer = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  menu.addEventListener('keydown', (e) => {
    // A nested menu handles its own keys; the target here is always inside this menu.
    const inside = (e.target as Element).closest('.mm');
    if (inside !== menu) return;
    const list = live(menu);
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => { list[(i + list.length) % list.length]?.focus({ preventScroll: true }); };
    const eat = () => { e.preventDefault(); e.stopPropagation(); };
    switch (e.key) {
      case 'ArrowDown': eat(); go(at < 0 ? 0 : at + 1); return;
      case 'ArrowUp': eat(); go(at < 0 ? list.length - 1 : at - 1); return;
      case 'Home': eat(); go(0); return;
      case 'End': eat(); go(list.length - 1); return;
      case 'Enter': case ' ': {
        const row = list[at];
        if (!row) return;
        eat();
        if (row.classList.contains('has-sub')) openSub(row, true);
        else choose(row);
        return;
      }
      case 'ArrowRight': {
        const row = list[at];
        if (row?.classList.contains('has-sub')) { eat(); openSub(row, true); }
        return; // otherwise the menu bar moves to the next menu
      }
      case 'ArrowLeft': {
        const owner = parentRow(menu);
        if (owner) { eat(); closeSub(owner); owner.focus({ preventScroll: true }); }
        return;
      }
      case 'Escape': {
        const owner = parentRow(menu);
        if (owner) { eat(); closeSub(owner); owner.focus({ preventScroll: true }); }
        return;
      }
    }
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      eat();
      buffer += e.key.toLowerCase();
      clearTimeout(timer);
      timer = setTimeout(() => { buffer = ''; }, 700);
      const names = (r: HTMLElement) => r.querySelector('.lb')!.textContent!.toLowerCase();
      // Same letter pressed again cycles; a longer word narrows.
      const repeat = buffer.length > 1 && [...buffer].every((c) => c === buffer[0]);
      const key = repeat ? buffer[0] : buffer;
      const start = repeat || buffer.length === 1 ? at + 1 : Math.max(at, 0);
      for (let n = 0; n < list.length; n++) {
        const r = list[(start + n + list.length) % list.length];
        if (names(r).startsWith(key)) { r.focus({ preventScroll: true }); return; }
      }
    }
  });
  return menu;
}

// ---- popups (right-click menus) ----

let current: { menu: HTMLElement; opener: HTMLElement | null; stop: () => void } | undefined;

export function closePopups() {
  const c = current;
  if (!c) return;
  current = undefined;
  c.stop();
  c.menu.remove();
  if (c.opener?.isConnected) c.opener.focus({ preventScroll: true });
}

export function popup(items: Item[], x: number, y: number, opener?: HTMLElement | null) {
  closePopups();
  document.dispatchEvent(new CustomEvent('overlay', { detail: 'popup' }));
  const menu = buildMenu(items, closePopups);
  menu.classList.add('pop');
  menu.style.left = '0px';
  menu.style.top = '0px';
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  const M = 6;
  let px = x, py = y;
  if (px + r.width > innerWidth - M) px = x - r.width; // flip to the left of the pointer
  if (py + r.height > innerHeight - M) py = y - r.height; // flip above it
  px = Math.max(M, Math.min(px, innerWidth - r.width - M));
  py = Math.max(M, Math.min(py, innerHeight - r.height - M));
  menu.style.left = `${px}px`;
  menu.style.top = `${py}px`;

  const away = (e: Event) => { if (!menu.contains(e.target as Node)) closePopups(); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); closePopups(); } };
  const quick = () => closePopups();
  const other = (e: Event) => { if ((e as CustomEvent).detail !== 'popup') closePopups(); };
  document.addEventListener('overlay', other);
  document.addEventListener('pointerdown', away, true);
  document.addEventListener('keydown', key);
  addEventListener('blur', quick);
  addEventListener('resize', quick);
  document.addEventListener('scroll', quick, true);
  current = {
    menu,
    opener: opener ?? null,
    stop: () => {
      document.removeEventListener('overlay', other);
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key);
      removeEventListener('blur', quick);
      removeEventListener('resize', quick);
      document.removeEventListener('scroll', quick, true);
    },
  };
  menu.focus({ preventScroll: true });
}
