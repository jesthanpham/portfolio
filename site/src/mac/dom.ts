export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
export const el = (tag: string, cls = '', text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
};
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const phone = matchMedia('(max-width: 760px)');
/** Under this width the visitor gets the plain scrolling page (mobile.ts), not the desktop. index.html tests the same width before paint. */
export const small = matchMedia('(max-width: 767px)');
