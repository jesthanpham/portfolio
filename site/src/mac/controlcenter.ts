// Control Center: the glass panel under the status button. Dark Mode, Put Windows Back, Full Screen, a brightness slider and a sound slider.
import './controlcenter.css';
import { getTheme, toggleTheme } from './theme';
import { getVolume, setVolume } from './volume';
import { reset } from './wm';

const MIN = 0.35; // never fully black
const ico = (d: string) => `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">${d}</svg>`;
const ICONS = {
  moon: ico('<path d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7z" fill="currentColor"/>'),
  windows: ico('<rect x="2.5" y="4" width="11" height="9" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6.5 16h8a3 3 0 0 0 3-3V8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>'),
  full: ico('<path d="M3.5 8V3.5H8M12 3.5h4.5V8M16.5 12v4.5H12M8 16.5H3.5V12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'),
};

function tile(icon: string, label: string, pressed?: boolean) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'cc-tile';
  if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed));
  b.innerHTML = `<span class="cc-ico">${icon}</span><span>${label}</span>`;
  return b;
}

export function initControlCenter(btn: HTMLElement) {
  document.querySelector('.cc')?.remove();
  document.querySelector('.cc-dim')?.remove();
  const ac = new AbortController();
  const on = { signal: ac.signal };
  const root = document.documentElement;

  const panel = document.createElement('div');
  panel.className = 'cc';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Control Center');
  panel.hidden = true;

  const dark = tile(ICONS.moon, 'Dark Mode', getTheme() === 'dark');
  const back = tile(ICONS.windows, 'Put Windows Back');
  const full = tile(ICONS.full, 'Full Screen', !!document.fullscreenElement);
  full.style.gridColumn = '1 / -1';
  if (document.fullscreenEnabled === false) { full.disabled = true; full.title = 'Full screen is not available in this browser'; }

  const display = document.createElement('div');
  display.className = 'cc-wide';
  const range = document.createElement('input');
  range.type = 'range';
  range.className = 'cc-range';
  range.min = String(MIN);
  range.max = '1';
  range.step = '0.01';
  range.value = '1';
  range.setAttribute('aria-label', 'Display brightness');
  display.append(Object.assign(document.createElement('span'), { textContent: 'Display' }), range);
  // Sound: the level the Music previews play at.
  const sound = document.createElement('div');
  sound.className = 'cc-wide';
  const vol = document.createElement('input');
  vol.type = 'range';
  vol.className = 'cc-range';
  vol.min = '0';
  vol.max = '1';
  vol.step = '0.01';
  vol.value = String(getVolume());
  vol.setAttribute('aria-label', 'Sound volume');
  sound.append(Object.assign(document.createElement('span'), { textContent: 'Sound' }), vol);
  const fillVol = () => vol.style.setProperty('--fill-pct', `${(Number(vol.value) || 0) * 100}%`);
  vol.addEventListener('input', () => { fillVol(); setVolume(Number(vol.value)); });
  fillVol();
  panel.append(dark, back, full, display, sound);
  document.body.append(panel);

  // Brightness: a CSS variable on <html>. #desk, the menu bar, the dock and notifications are filtered by it, and a black layer
  // behind #desk dims the wallpaper the same amount. This panel stays bright so the slider can always be found.
  const dim = document.createElement('div');
  dim.className = 'cc-dim';
  dim.setAttribute('aria-hidden', 'true');
  const desk = document.getElementById('desk');
  if (desk) desk.before(dim); else document.body.prepend(dim);
  const level = () => {
    const v = Math.min(1, Math.max(MIN, Number(range.value) || 1));
    root.style.setProperty('--bright', String(v));
    if (v < 1) root.dataset.dim = ''; else delete root.dataset.dim;
    range.style.setProperty('--fill-pct', `${((v - MIN) / (1 - MIN)) * 100}%`);
  };
  range.addEventListener('input', level);
  level();

  const sync = () => {
    dark.setAttribute('aria-pressed', String(getTheme() === 'dark'));
    full.setAttribute('aria-pressed', String(!!document.fullscreenElement));
  };
  document.addEventListener('themechange', sync, on);
  document.addEventListener('fullscreenchange', sync, on);

  dark.addEventListener('click', () => { toggleTheme(); sync(); });
  back.addEventListener('click', () => { close(false); reset(); });
  full.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { /* the browser said no */ }
    sync();
  });

  function show() {
    document.dispatchEvent(new CustomEvent('overlay', { detail: 'controlcenter' }));
    sync();
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    dark.focus({ preventScroll: true });
  }
  function close(refocus: boolean) {
    if (panel.hidden) return;
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (refocus) btn.focus({ preventScroll: true });
  }

  document.addEventListener('overlay', (e) => { if ((e as CustomEvent).detail !== 'controlcenter') close(false); }, on);
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');
  btn.addEventListener('click', () => (panel.hidden ? show() : close(false)), on);
  document.addEventListener('pointerdown', (e) => {
    const t = e.target as Node;
    if (!panel.hidden && !panel.contains(t) && !btn.contains(t)) close(false);
  }, { ...on, capture: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); close(true); }
  }, on);
  addEventListener('blur', () => close(false), on);
}
