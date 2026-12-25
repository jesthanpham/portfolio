import type { Command } from '../terminal/types';

/** The same three as the Contact window in index.html (tests/personal.test.ts checks they match). */
export const CONTACT: [label: string, value: string][] = [
  ['Email', 'benzjpham@gmail.com'],
  ['LinkedIn', 'linkedin.com/in/benzjpham'],
  ['GitHub', 'github.com/jesthanpham'],
];

/** `contact` or `contact me`. Each line is printed as a link (see addLine in terminal/ui.ts). */
export const contact: Command = {
  name: 'contact',
  run(_a, ctx) {
    const w = Math.max(...CONTACT.map(([l]) => l.length)) + 2;
    for (const [label, value] of CONTACT) void ctx.print(label.padEnd(w) + value, 'link');
  },
};
