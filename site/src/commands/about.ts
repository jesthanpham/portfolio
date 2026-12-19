import type { Command } from '../terminal/types';

const ABOUT: [string, string?][] = [
  ['I\u2019m Benz Pham. I study computer science at Carleton University.'],
  [' '],
  ['Clubs', 'dim'],
  ['Community Lead, Carleton AI Society'],
  ['VP of Marketing, Asian Canadians Association Carleton (ACAC)'],
  [' '],
  ['Looking for', 'dim'],
  ['Software engineering and data engineering internships, summer 2027'],
  [' '],
  ['Long term', 'dim'],
  ['I want to use AI to create the products of the future, and build things that benefit society.'],
  [' '],
  ['My projects are on this page.', 'dim'],
];

export const about: Command = {
  name: 'about',
  run(_a, ctx) {
    for (const [text, cls] of ABOUT) void ctx.print(text, cls);
  },
};
