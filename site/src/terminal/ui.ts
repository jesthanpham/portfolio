import { Terminal } from './terminal';
import type { Registry } from './registry';

const el = (t: string, c?: string, x?: string) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x != null) e.textContent = x;
  return e;
};

const HINTS = ['type help', 'type about me', 'type mocha me'];
const HINT_MS = 2500;

/** Wires the terminal markup (#term, #log, #prompt, #inp, #mirror) to a Terminal. */
export function mountTerminal(registry: Registry) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const term = $('term'), log = $('log'), inp = $<HTMLInputElement>('inp'), pr = $<HTMLFormElement>('prompt'), mirror = $('mirror');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ps = () => (pr.firstElementChild?.textContent ?? '') + ' ';

  const t = new Terminal({
    registry,
    prompt: ps,
    wait: (ms) => new Promise((r) => setTimeout(r, calm ? 0 : ms)),
    sink: {
      add(cls, text) {
        log.append(el('div', 'out ' + cls, text));
        log.scrollTop = log.scrollHeight;
      },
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
  inp.addEventListener('focus', () => pr.classList.add('on'));
  inp.addEventListener('blur', () => { if (!busy) pr.classList.remove('on'); });

  /** Types the command into the prompt character by character, then runs it. */
  function type(cmd: string) {
    if (calm) return void t.run(cmd);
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
          inp.value = '';
          draw();
          void t.run(cmd);
          end();
        }, 220);
      }
    })();
  }

  pr.addEventListener('submit', (e) => {
    e.preventDefault();
    typing++;
    busy = false;
    void t.run(inp.value);
    inp.value = '';
    draw();
  });
  inp.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const v = e.key === 'ArrowUp' ? t.history.prev() : t.history.next();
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
