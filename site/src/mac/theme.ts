// Light / dark. The choice is saved; without one the system setting wins. <html data-theme="dark"> is the dark switch.
export type Theme = 'light' | 'dark';
const KEY = 'theme';
const root = document.documentElement;

const saved = (): Theme | null => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'dark' || v === 'light' ? v : null;
  } catch { return null; }
};
const save = (t: Theme) => { try { localStorage.setItem(KEY, t); } catch { /* private mode: lasts for this visit */ } };
const system = (): Theme => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

export const getTheme = (): Theme => (root.dataset.theme === 'dark' ? 'dark' : 'light');

function apply(t: Theme) {
  if (t === 'dark') root.dataset.theme = 'dark';
  else delete root.dataset.theme;
}

export function setTheme(t: Theme) {
  apply(t);
  save(t);
  document.dispatchEvent(new Event('themechange'));
}
export const toggleTheme = () => setTheme(getTheme() === 'dark' ? 'light' : 'dark');

// Applied as soon as this module loads, so the first paint is already the right one.
apply(saved() ?? system());
// Others (Spotlight) flip data-theme themselves and announce it; remember what they did.
// A system flip is announced with detail.system, because it is not a choice and must not be saved.
document.addEventListener('themechange', (e) => { if (!(e as CustomEvent).detail?.system) save(getTheme()); });
// With no saved choice, follow the system as it changes.
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (saved()) return;
  apply(system());
  document.dispatchEvent(new CustomEvent('themechange', { detail: { system: true } })); // lets Control Center and friends refresh
});
