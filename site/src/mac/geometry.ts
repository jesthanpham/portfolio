// Pure window maths: no DOM access. Sizes come in as arguments so it can be unit-tested.
import { PROJECTS } from '../projects/content';

export const MENU = 30, DOCK = 84;

export interface Box { x: number; y: number; w: number; h: number }

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** True when two boxes share any area (touching edges do not count). */
export const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Starting positions, worked out from the size of the browser window. */
export function home(id: string, vw: number, vh: number): Box {
  const W = vw, floor = vh - DOCK - 12;
  const index = PROJECTS.findIndex((p) => p.id === id);
  // A phone shows one window at a time between the menu bar and the dock (the CSS does the same with insets).
  if (W <= 760) {
    const y = MENU + 4;
    return { x: 8, y, w: Math.max(1, W - 16), h: Math.max(1, vh - 86 - y) };
  }
  const x = Math.round(W * 0.0375), y = MENU + 28;
  const k = clamp(W / 1440, 1, 1.3); // bigger windows on big screens
  const stacked = W < 1000 && vh > 900; // a tablet held upright: Projects goes under the terminal
  const w = stacked ? W - x - 130 : Math.round(Math.min(760 * k, Math.max(400, W * (W < 1250 ? 0.43 : 0.486))));
  let aboutH = 246; // just the photo and name; the rest of the note scrolls // tall enough for the photo and most of the note
  // On a short screen About gives up height so the terminal still gets a usable one below it.
  let ty = Math.max(MENU + 8, Math.min(y + aboutH + 24, floor - 270));
  if (!stacked && floor - (y + aboutH + 24) < 270) {
    const TERM_MIN = 200;
    if (floor - (y + aboutH + 24) < TERM_MIN) aboutH = Math.max(200, floor - y - 24 - TERM_MIN);
    ty = Math.min(y + aboutH + 24, floor - 120);
  }
  const rx = x + w + 32;
  const rw = Math.max(240, Math.round(Math.min(520 * k, W - rx - (W >= 1000 ? 130 : 20))));
  // Right-hand column: Projects on top, Music under it, ending level with the terminal. Needs room for both.
  const GAP = 16, MUSIC_MIN = 250, FINDER_MIN = 300;
  const bottom = ty + Math.round(Math.min(440 * k, floor - ty)); // the terminal's bottom edge
  const side = !stacked && rw >= 440 && bottom - y >= FINDER_MIN + GAP + MUSIC_MIN;
  const finderH = Math.round(Math.min(430 * k, bottom - y - GAP - Math.min(290 * k, Math.max(MUSIC_MIN, (bottom - y - GAP) * 0.4))));
  if (index >= 0 && stacked) return { x: 60 + index * 14, y: y + 60 + index * 14, w: W - 190, h: 600 };
  if (index >= 0) return { x: rx - 12 + index * 14, y: y + index * 14, w: Math.max(240, Math.min(rw, W - rx - 60)), h: Math.max(200, Math.min(600, floor - y - index * 14)) };
  switch (id) {
    case 'about': return { x, y, w, h: aboutH };
    case 'terminal': return { x, y: ty, w, h: Math.round(Math.min(stacked ? 290 : 440 * k, floor - ty)) };
    case 'finder': if (stacked) return { x, y: y + aboutH + 338, w, h: floor - y - aboutH - 338 };
      if (side) return { x: rx, y, w: rw, h: finderH };
      return { x: rx, y: y + 60, w: rw, h: Math.round(Math.min(430 * k, floor - y - 60)) };
    case 'resume': return { x: Math.round((W - Math.min(760, W - 80)) / 2), y: MENU + 12, w: Math.min(760, W - 80), h: floor - MENU - 12 };
    case 'safari': { // a browser-sized window, cascaded below and right of the default three
      const sx = Math.round(W * 0.1), sy = MENU + 60;
      const sw = Math.min(clamp(Math.round(W * 0.62), 520, 1100), W - sx - 20);
      return { x: sx, y: sy, w: Math.max(320, sw), h: Math.max(240, Math.min(Math.round(640 * k), floor - sy)) };
    }
    case 'music': { // under Projects, bottom edge level with the terminal; in the middle when there is no room for that
      if (side) return { x: rx, y: y + finderH + GAP, w: rw, h: bottom - y - finderH - GAP };
      const mw = Math.min(640, W - 80), mh = Math.min(330, floor - MENU - 12);
      return { x: Math.round((W - mw) / 2), y: Math.max(MENU + 12, Math.round(vh * 0.3)), w: mw, h: mh };
    }
    case 'hevy': { // a tall, phone-like column in the middle
      const hw = Math.min(440, W - 80), hy = MENU + 40;
      return { x: Math.round((W - hw) / 2), y: hy, w: hw, h: Math.max(200, Math.min(600, floor - hy)) };
    }
    case 'trash': return { x: Math.round(W / 2 - 170), y: Math.round(vh * 0.28) + 40, w: 420, h: 190 };
    default: return { x: Math.round(W / 2 - 210), y: Math.round(vh * 0.28), w: 420, h: 190 };
  }
}

/** Height of the visible dock plate from the bottom of the screen (the DOCK constant also counts its margin). */
export const DOCK_TOP = 80;

/** The box a zoomed window fills, like macOS "Fill": edge to edge, from under the menu bar to just above the dock. Same for every window. */
export const zoomBox = (vw: number, vh: number): Box => ({ x: 0, y: MENU, w: vw, h: Math.max(1, vh - MENU - DOCK_TOP) });

/**
 * Where a window opened for the first time goes: `box`, nudged +26,+26 for as long as another window's top-left corner is within
 * under `near` (26, one step) px of it, so windows read as a cascade. It stops early rather than push the title bar off the desk.
 */
export function cascade(box: Box, others: Box[], vw: number, vh: number, step = 26, near = 26): Box {
  let { x, y } = box;
  for (let i = 0; i < 30; i++) {
    if (!others.some((o) => Math.abs(o.x - x) < near && Math.abs(o.y - y) < near)) break;
    if (x + step > vw - 160 || y + step > vh - DOCK - 100) break;
    x += step; y += step;
  }
  return { ...box, x, y };
}

/** Keeps a dragged window's title bar reachable. */
export const clampToDesk = (x: number, y: number, width: number, vw: number, vh: number) => ({
  x: clamp(x, 90 - width, vw - 90),
  y: clamp(y, MENU, vh - DOCK - 24),
});

export type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/** The box after dragging one edge or corner by (dx, dy) from `start`. Never below `min`, never above the menu bar, never past the screen edge. */
export function resizeBox(edge: Edge, start: Box, dx: number, dy: number, min: { w: number; h: number }, vw: number, vh: number): Box {
  const right = start.x + start.w, bottom = start.y + start.h;
  let { x, y, w, h } = start;
  if (edge.includes('e')) w = clamp(start.w + dx, min.w, Math.max(min.w, vw - start.x));
  if (edge.includes('w')) {
    x = clamp(start.x + dx, Math.min(0, start.x), right - min.w);
    w = right - x;
  }
  if (edge.includes('s')) h = clamp(start.h + dy, min.h, Math.max(min.h, vh - start.y));
  if (edge.includes('n')) {
    y = clamp(start.y + dy, Math.min(MENU, start.y), bottom - min.h);
    h = bottom - y;
  }
  return { x, y, w, h };
}
