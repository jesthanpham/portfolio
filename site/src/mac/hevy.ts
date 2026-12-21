// Hevy: the one routine I'm running right now, laid out like the routine screen in the Hevy app.
// To change it, edit ROUTINE below.
import { el } from './dom';

export interface Routine { user: string; name: string; note: string; sets: number; exercises: string[] }

export const ROUTINE: Routine = {
  user: 'jesthanpham',
  name: 'Full Body',
  note: 'Every other day',
  sets: 1, // per exercise
  exercises: [
    'Lateral Raise (Cable)',
    'Single Arm Triceps Pushdown (Cable)',
    'Y Raise (Cable)',
    'Reverse Curl (Cable)',
    'Rear Delt Reverse Fly (Cable)',
    'Supination',
    'JM Press (Barbell)',
    'Unilateral Recline Curl',
    'Shoulder Press (Dumbbell)',
    'Preacher Curl (Barbell)',
    'Chest Fly (Machine)',
    'Kelso Shrug',
    'Incline Chest Press (Machine)',
    'Lat Pulldown (Cable)',
    'Reverse Grip Lat Pulldown (Cable)',
    'Cable Crunch',
    'Back Extension (Machine)',
    'Leg Extension (Machine)',
    'Seated Leg Curl (Machine)',
    'Hip Adduction (Cable)',
    'Standing Calf Raise',
  ],
};

export function render(pane: HTMLElement, r: Routine) {
  pane.textContent = '';
  const link = el('a', 'hv-start', 'Follow me on Hevy') as HTMLAnchorElement;
  link.href = `https://hevy.com/user/${r.user}`;
  link.target = '_blank';
  link.rel = 'noopener';
  const head = el('div', 'hv-sec');
  head.append(el('h2', '', 'Exercises'), el('span', '', `${r.exercises.length} exercises`));
  const list = el('ul', 'hv-list');
  for (const name of r.exercises) {
    const li = el('li');
    li.append(el('span', 'hv-name', name), el('span', 'hv-sets', `${r.sets} ${r.sets === 1 ? 'set' : 'sets'}`));
    list.append(li);
  }
  pane.append(
    el('p', 'hv-kicker', 'What I’m running right now'),
    el('h1', '', r.name),
    el('p', 'hv-by', `Created by ${r.user} · ${r.note}`),
    link, head, list,
  );
}

export function initHevy() {
  const pane = document.querySelector<HTMLElement>('#w-hevy .hv');
  if (pane) render(pane, ROUTINE);
}
