import { describe, expect, it } from 'vitest';
import { PROJECTS } from '../src/projects/content';
import { DOCK, DOCK_TOP, MENU, cascade, clampToDesk, home, overlaps, resizeBox, zoomBox } from '../src/mac/geometry';

const VIEWPORTS: [number, number][] = [[375, 812], [768, 1024], [1280, 720], [1440, 900], [1920, 1080], [1280, 640]];

/** Pixels each edge of the box sticks out of the desk area (positive = overflow), empty if it fits. */
function overflow(b: { x: number; y: number; w: number; h: number }, vw: number, vh: number) {
  const out: Record<string, number> = {};
  if (b.x < 0) out.left = -b.x;
  if (b.y < MENU) out.top = MENU - b.y;
  if (b.x + b.w > vw) out.right = b.x + b.w - vw;
  if (b.y + b.h > vh - DOCK) out.bottom = b.y + b.h - (vh - DOCK);
  return out;
}

function fits(id: string, vw: number, vh: number) {
  const b = home(id, vw, vh);
  expect(b.w).toBeGreaterThan(0);
  expect(b.h).toBeGreaterThan(0);
  expect(overflow(b, vw, vh), `${id} at ${vw}x${vh}: ${JSON.stringify(b)}`).toEqual({});
}

describe('home() puts each window on the desk', () => {
  for (const [vw, vh] of VIEWPORTS) {
    for (const id of ['about', 'terminal', 'finder', 'resume', 'contact', 'trash', 'safari', 'music', 'hevy', PROJECTS[0].id, PROJECTS[PROJECTS.length - 1].id]) {
      it(`${id} at ${vw}x${vh}`, () => fits(id, vw, vh));
    }
  }
});

describe('overlaps', () => {
  const a = { x: 0, y: 0, w: 100, h: 100 };
  it('is true for shared area and false for touching or apart', () => {
    expect(overlaps(a, { x: 50, y: 50, w: 100, h: 100 })).toBe(true);
    expect(overlaps(a, { x: 100, y: 0, w: 50, h: 50 })).toBe(false);
    expect(overlaps(a, { x: 0, y: 100, w: 50, h: 50 })).toBe(false);
    expect(overlaps(a, { x: 200, y: 200, w: 5, h: 5 })).toBe(false);
  });
});

describe('the starting windows do not overlap', () => {
  for (const [vw, vh] of [[1280, 640], [1280, 720], [1440, 900], [1920, 1080], [768, 1024]]) {
    it(`about, terminal and finder at ${vw}x${vh}`, () => {
      const [a, t, f] = ['about', 'terminal', 'finder'].map((id) => home(id, vw, vh));
      expect(overlaps(a, t), 'about/terminal').toBe(false);
      expect(overlaps(a, f), 'about/finder').toBe(false);
      expect(overlaps(t, f), 'terminal/finder').toBe(false);
    });
  }
  it('keeps the terminal big enough to use on a short screen', () => {
    expect(home('terminal', 1280, 640).h).toBeGreaterThanOrEqual(200);
  });
  it('pins the 1440x900 layout', () => {
    expect(home('about', 1440, 900)).toEqual({ x: 54, y: 58, w: 619, h: 246 });
    expect(home('terminal', 1440, 900)).toEqual({ x: 54, y: 328, w: 619, h: 440 });
    expect(home('finder', 1440, 900)).toEqual({ x: 705, y: 58, w: 605, h: 560 });
  });
  it('makes Projects the biggest window on the desk', () => {
    for (const [vw, vh] of [[1280, 720], [1440, 900], [1920, 1080]]) {
      const area = (id: string) => { const b = home(id, vw, vh); return b.w * b.h; };
      expect(area('finder'), `${vw}x${vh}`).toBeGreaterThan(area('terminal'));
      expect(area('finder'), `${vw}x${vh}`).toBeGreaterThan(area('about'));
    }
  });
  it('opens a project beside the Projects list, not on top of it', () => {
    for (const [vw, vh] of [[1280, 720], [1440, 900], [1920, 1080]]) {
      for (const p of PROJECTS) expect(overlaps(home(p.id, vw, vh), home('finder', vw, vh)), `${p.id} at ${vw}x${vh}`).toBe(false);
    }
  });
});

describe('resizeBox', () => {
  const start = { x: 200, y: 100, w: 500, h: 400 };
  const min = { w: 320, h: 170 };
  it('moves the east and south edges', () => {
    expect(resizeBox('e', start, 50, 99, min, 1440, 900)).toEqual({ ...start, w: 550 });
    expect(resizeBox('s', start, 99, 50, min, 1440, 900)).toEqual({ ...start, h: 450 });
  });
  it('moves the west and north edges and keeps the opposite one still', () => {
    expect(resizeBox('w', start, -40, 0, min, 1440, 900)).toEqual({ x: 160, y: 100, w: 540, h: 400 });
    expect(resizeBox('n', start, 0, 30, min, 1440, 900)).toEqual({ x: 200, y: 130, w: 500, h: 370 });
  });
  it('never goes below the minimum size', () => {
    expect(resizeBox('w', start, 999, 0, min, 1440, 900)).toEqual({ x: 380, y: 100, w: 320, h: 400 });
    expect(resizeBox('n', start, 0, 999, min, 1440, 900)).toEqual({ x: 200, y: 330, w: 500, h: 170 });
    expect(resizeBox('se', start, -999, -999, min, 1440, 900)).toEqual({ x: 200, y: 100, w: 320, h: 170 });
  });
  it('never lifts the top above the menu bar', () => {
    expect(resizeBox('n', start, 0, -999, min, 1440, 900).y).toBe(MENU);
    expect(resizeBox('nw', start, -999, -999, min, 1440, 900)).toEqual({ x: 0, y: MENU, w: 700, h: 470 - MENU + 30 });
  });
  it('stops at the screen edge on the right and bottom', () => {
    expect(resizeBox('se', start, 9999, 9999, min, 1440, 900)).toEqual({ x: 200, y: 100, w: 1240, h: 800 });
  });
});

describe('zoomBox', () => {
  it('fills the desk edge to edge, from the menu bar to just above the dock', () => {
    expect(zoomBox(1440, 900)).toEqual({ x: 0, y: MENU, w: 1440, h: 900 - MENU - DOCK_TOP });
  });
  it('fits inside the desk area', () => {
    for (const [vw, vh] of VIEWPORTS) {
      const b = zoomBox(vw, vh);
      expect(b).toEqual({ x: 0, y: MENU, w: vw, h: vh - MENU - DOCK_TOP }); // identical rule for every window and size
      expect(b.y + b.h).toBeLessThanOrEqual(vh - DOCK_TOP); // above the dock plate
    }
  });
});

describe('clampToDesk', () => {
  it('leaves a window already on the desk alone', () => {
    expect(clampToDesk(100, 200, 500, 1440, 900)).toEqual({ x: 100, y: 200 });
  });
  it('keeps 90px of the title bar reachable on either side', () => {
    expect(clampToDesk(-9999, 200, 500, 1440, 900).x).toBe(90 - 500);
    expect(clampToDesk(9999, 200, 500, 1440, 900).x).toBe(1440 - 90);
  });
  it('keeps the title bar below the menu bar and above the dock', () => {
    expect(clampToDesk(0, -50, 500, 1440, 900).y).toBe(MENU);
    expect(clampToDesk(0, 9999, 500, 1440, 900).y).toBe(900 - DOCK - 24);
  });
});

describe('safari', () => {
  for (const [vw, vh] of VIEWPORTS) it(`fits the desk at ${vw}x${vh}`, () => fits('safari', vw, vh));
  it('is a browser-sized window on a desktop, cascaded away from the default three', () => {
    const b = home('safari', 1440, 900);
    expect(b.w).toBeGreaterThanOrEqual(Math.round(1440 * 0.6));
    expect(b.h).toBeGreaterThanOrEqual(500);
    expect(b.x).toBeGreaterThan(home('about', 1440, 900).x);
    expect(b.y).toBeGreaterThan(home('about', 1440, 900).y);
  });
  it('is at least its minimum size where it fits (420x300)', () => {
    for (const [vw, vh] of [[768, 1024], [1280, 720], [1440, 900], [1920, 1080]]) {
      const b = home('safari', vw, vh);
      expect(b.w, `${vw}x${vh}`).toBeGreaterThanOrEqual(420);
      expect(b.h, `${vw}x${vh}`).toBeGreaterThanOrEqual(300);
    }
  });
});

describe('cascade', () => {
  const box = { x: 100, y: 60, w: 400, h: 300 };
  it('leaves a free spot alone', () => {
    expect(cascade(box, [{ x: 400, y: 300, w: 100, h: 100 }], 1440, 900)).toEqual(box);
    expect(cascade(box, [], 1440, 900)).toEqual(box);
  });
  it('offsets +26,+26 from a window at the same corner, but not from one a full step (26px) or more away', () => {
    expect(cascade(box, [{ x: 100, y: 60, w: 300, h: 300 }], 1440, 900)).toEqual({ ...box, x: 126, y: 86 });
    expect(cascade(box, [{ x: 126, y: 86, w: 300, h: 300 }], 1440, 900)).toEqual(box);
  });
  it('repeats until the corner is free', () => {
    const others = [{ x: 100, y: 60, w: 1, h: 1 }, { x: 126, y: 86, w: 1, h: 1 }, { x: 152, y: 112, w: 1, h: 1 }];
    expect(cascade(box, others, 1440, 900)).toEqual({ ...box, x: 178, y: 138 });
  });
  it('stays on the desk', () => {
    const c = cascade({ x: 1200, y: 700, w: 300, h: 200 }, [{ x: 1200, y: 700, w: 1, h: 1 }, { x: 1226, y: 726, w: 1, h: 1 }], 1440, 900);
    expect(c.x).toBeLessThanOrEqual(1440 - 160);
    expect(c.y).toBeLessThanOrEqual(900 - DOCK - 100);
  });
});
