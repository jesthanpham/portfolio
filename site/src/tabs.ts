/** The Terminal and Database tabs in the Mac window. Arrow keys move between them, as in any tab list. */
export function mountTabs(onChange: (panelId: string) => void = () => {}): void {
  const tabs = [...document.querySelectorAll<HTMLButtonElement>('.tabs [role=tab]')];

  function show(tab: HTMLButtonElement) {
    if (tab.getAttribute('aria-selected') === 'true') return;
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')!)!.hidden = !on;
    }
    onChange(tab.getAttribute('aria-controls')!);
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => show(tab));
    tab.addEventListener('keydown', (e) => {
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      const next = tabs[(to + tabs.length) % tabs.length];
      next.focus();
      show(next);
    });
  });

  // The buttons under the window type into the terminal, so bring it to the front first.
  const terminal = tabs.find((t) => t.getAttribute('aria-controls') === 'term');
  document.querySelectorAll('button[data-cmd]').forEach((b) => b.addEventListener('click', () => terminal && show(terminal)));
}
