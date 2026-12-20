import './boot.css';
import logo from './local/apple.svg?raw';
import { calm, el } from './dom';

const FILL = 1250; // with the fade, 1.5s in all
const FADE = 250;

const seen = () => { try { return !!sessionStorage.getItem('booted'); } catch { return false; } };
const mark = () => { try { sessionStorage.setItem('booted', '1'); } catch { /* private mode */ } };

/** Short Mac start-up screen. Resolves once the desktop is showing. Any click, tap or key skips it. */
export function initBoot(): Promise<void> {
  const shown = () => document.documentElement.classList.remove('pre-boot'); // index.html hides the page until now so the desktop never flashes first
  if (calm || seen()) { shown(); return Promise.resolve(); }
  return new Promise((resolve) => {
    const layer = el('div', 'boot');
    layer.setAttribute('role', 'status');
    layer.setAttribute('aria-label', 'Starting up');
    const mark_ = el('div', 'boot-logo');
    mark_.setAttribute('aria-hidden', 'true');
    mark_.innerHTML = logo;
    const bar = el('div', 'boot-bar');
    bar.append(el('span', 'boot-fill'));
    layer.append(mark_, bar);
    document.body.append(layer);
    shown();

    let fading = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = () => {
      removeEventListener('keydown', skip, true);
      layer.remove();
      mark();
      resolve();
    };
    const fade = () => {
      if (fading) return;
      fading = true;
      clearTimeout(timer);
      layer.classList.add('boot-out');
      removeEventListener('keydown', skip, true);
      timer = setTimeout(finish, FADE);
    };
    const skip = () => fade();
    layer.addEventListener('pointerdown', skip);
    layer.addEventListener('click', skip);
    addEventListener('keydown', skip, true);
    timer = setTimeout(fade, FILL);
  });
}
