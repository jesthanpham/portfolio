import { Terminal } from './terminal';
import type { Registry } from './registry';

const el = (t: string, c?: string, x?: string) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x != null) e.textContent = x;
  return e;
};

const HINTS = ['type help', 'type about me', 'type contact me', 'type mocha me'];
const HINT_MS = 2500;
/** Older lines are dropped, so a long visit doesn't slow the page down. */
const MAX_LINES = 600;
/** Button presses past this many waiting commands are ignored. */
const MAX_WAITING = 4;

/** Wires the terminal markup (#term, #log, #prompt, #inp, #mirror) to a Terminal. */
export function mountTerminal(registry: Registry) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const term = $('term'), log = $('log'), inp = $<HTMLInputElement>('inp'), pr = $<HTMLFormElement>('prompt'), mirror = $('mirror');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ps = () => (pr.firstElementChild?.textContent ?? '') + ' ';

  function addLine(cls: string, text: string) {
    const line = el('div', 'out ' + cls, text);
    // A "link" line is a padded label, then an address: the address becomes a real link (an email opens the mail app).
    const m = cls === 'link' ? /^(.*? {2,})(\S+)$/.exec(text) : null;
    if (m) {
      const a = el('a', undefined, m[2]) as HTMLAnchorElement;
      a.href = m[2].includes('@') ? `mailto:${m[2]}` : `https://${m[2]}`;
      if (!m[2].includes('@')) { a.target = '_blank'; a.rel = 'noopener'; }
      line.replaceChildren(m[1], a);
    }
    log.append(line);
    while (log.childElementCount > MAX_LINES) log.firstElementChild!.remove();
    log.scrollTop = log.scrollHeight;
  }

  const t = new Terminal({
    registry,
    prompt: ps,
    wait: (ms) => new Promise((r) => setTimeout(r, calm ? 0 : ms)),
    sink: {
      add: addLine,
      clear: () => log.replaceChildren(),
    },
  });

  let hint = 0;
  // Draws the text, a block cursor and the placeholder hint.
  function draw() {
    const v = inp.value, i = Math.min(inp.selectionStart ?? v.length, v.length);
    mirror.replaceChildren(v.slice(0, i), el('span', 'cur', v[i] || '\u00a0'), v.slice(i + 1));
    if (!v) mirror.append(el('span', 'hint', HINTS[hint]));
  }
  for (const e of ['input', 'keyup', 'click', 'select', 'focus']) inp.addEventListener(e, draw);

  let typing = 0, busy = false;
  let pressed = 0;
  let current = '', draft = ''; // the command being typed out by a button, and what the visitor had typed before it
  inp.addEventListener('focus', () => pr.classList.add('on'));
  inp.addEventListener('blur', () => { if (!busy) pr.classList.remove('on'); });

  /** Types the command into the prompt character by character, then runs it. */
  function type(cmd: string) {
    if (busy && cmd === current) return; // a double click
    if (t.pending >= MAX_WAITING) return;
    if (calm) {
      if (cmd === current && Date.now() - pressed < 400) return; // a double click
      current = cmd;
      pressed = Date.now();
      return void t.run(cmd);
    }
    if (busy) void t.run(current); // a second button: run the first one now instead of losing it
    else draft = inp.value;
    current = cmd;
    const me = ++typing;
    busy = true;
    pr.classList.add('on');
    inp.value = '';
    let i = 0;
    const end = () => { busy = false; if (document.activeElement !== inp) pr.classList.remove('on'); };
    (function step() {
      if (me !== typing) return;
      if (i < cmd.length) {
        inp.value = cmd.slice(0, ++i);
        draw();
        setTimeout(step, 28);
      } else {
        setTimeout(() => {
          if (me !== typing) return;
          inp.value = draft;
          draw();
          void t.run(cmd);
          end();
        }, 220);
      }
    })();
  }

  pr.addEventListener('submit', (e) => {
    e.preventDefault();
    const line = busy ? current : inp.value; // Enter while a button is typing runs the whole command, not half of it
    inp.value = busy ? draft : '';
    typing++;
    busy = false;
    void t.run(line);
    draw();
  });
  inp.addEventListener('keydown', (e) => {
    if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c' && inp.selectionStart === inp.selectionEnd && !getSelection()?.toString()) {
      e.preventDefault();
      const running = t.pending > 0;
      t.cancel();
      addLine('ps', ps() + inp.value + '^C');
      if (running) addLine('dim', 'Stopped showing that command. Anything it already sent to the database still counts.');
      inp.value = busy ? draft : ''; // stopping a button gives back what the visitor had typed
      typing++;
      busy = false;
      draw();
      return;
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const v = e.key === 'ArrowUp' ? t.history.prev(inp.value) : t.history.next();
    if (v === null) return;
    e.preventDefault();
    inp.value = v;
    draw();
  });
  term.addEventListener('click', () => {
    if (!getSelection()?.toString()) inp.focus({ preventScroll: true });
  });

  document.querySelectorAll<HTMLButtonElement>('button[data-cmd]').forEach((b) =>
    b.addEventListener('click', () => {
      type(b.dataset.cmd!);
      const r = pr.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) pr.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    }),
  );

  // The hint takes turns between the commands worth trying. It stays still for visitors who prefer reduced motion.
  if (!calm) {
    setInterval(() => {
      hint = (hint + 1) % HINTS.length;
      if (!inp.value) draw();
    }, HINT_MS);
  }

  draw();
  return { type, run: (c: string) => t.run(c), terminal: t };
}
