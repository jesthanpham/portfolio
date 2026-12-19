/** Where an arrow, Home or End key moves to in a row of `n` tabs (wrapping), or null for any other key. */
export function tabTarget(key: string, i: number, n: number): number | null {
  const to = ({ ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 } as Record<string, number>)[key];
  return to === undefined ? null : (to + n) % n;
}

/** The Terminal and Database tabs in the Mac window. Arrow keys move between them, as in any tab list. */
export function mountTabs(onChange: (panelId: string) => void = () => {}): { open(panelId: string): void } {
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
      const to = tabTarget(e.key, i, tabs.length);
      if (to === null) return;
      e.preventDefault();
      const next = tabs[to];
      next.focus();
      show(next);
    });
  });

  // The buttons under the window type into the terminal, so bring it to the front first.
  const terminal = tabs.find((t) => t.getAttribute('aria-controls') === 'term');
  document.querySelectorAll('button[data-cmd]').forEach((b) => b.addEventListener('click', () => terminal && show(terminal)));

  return {
    /** Shows a tab by its panel id and moves keyboard focus to it, since the terminal's field is about to be hidden. */
    open(panelId) {
      const tab = tabs.find((t) => t.getAttribute('aria-controls') === panelId);
      if (!tab) return;
      show(tab);
      tab.focus({ preventScroll: true });
    },
  };
}
