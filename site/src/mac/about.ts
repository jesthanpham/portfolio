// The About window opens showing only the photo and name. A small "More below" hint sits beside the name
// while there is text out of view, and goes away once the visitor scrolls.

/** True when the note has more than a few pixels hidden below and hasn't been scrolled yet. */
export const hasMore = (scrollTop: number, scrollHeight: number, clientHeight: number) =>
  scrollTop < 12 && scrollHeight - clientHeight > 24;

export function initAbout() {
  const pane = document.querySelector<HTMLElement>('#w-about .about');
  const more = pane?.querySelector<HTMLButtonElement>('.more');
  if (!pane || !more) return;
  const update = () => { more.hidden = !hasMore(pane.scrollTop, pane.scrollHeight, pane.clientHeight); };
  more.addEventListener('click', () => {
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const to = pane.querySelector<HTMLElement>('.bio + *');
    // offsetTop counts from the window, not the pane, so take the title bar back off or the scroll overshoots.
    const top = to ? to.offsetTop - (to.offsetParent === pane ? 0 : pane.offsetTop) - 14 : pane.clientHeight;
    pane.scrollTo({ top, behavior: calm ? 'auto' : 'smooth' });
  });
  pane.addEventListener('scroll', update, { passive: true });
  if (typeof ResizeObserver === 'function') new ResizeObserver(update).observe(pane); // the window being resized or zoomed
  update();
}
