import { stickPhoto } from '../terminal/photo';
import type { Command } from '../terminal/types';

/** public/mocha/01.jpg to 22.jpg */
export const MOCHA_PHOTOS = Array.from({ length: 22 }, (_, i) => `${import.meta.env.BASE_URL}mocha/${String(i + 1).padStart(2, '0')}.jpg`);

/** `show` resolves once the photo is on screen, and rejects if it cannot load. */
export function createMochaCommand(show: (src: string) => Promise<void> = stickPhoto, random: () => number = Math.random): Command {
  let last = '';
  return {
    name: 'mocha',
    async run(args, ctx) {
      if (args.length !== 1 || args[0].toLowerCase() !== 'me') return void ctx.print('Try: mocha me', 'bad');
      const choices = MOCHA_PHOTOS.filter((p) => p !== last);
      const src = choices[Math.floor(random() * choices.length)];
      try {
        await show(src);
        last = src;
        void ctx.print('Mocha is stuck to your screen now. Type mocha me for more.', 'good');
      } catch {
        void ctx.print('The photo could not load. Try again: mocha me', 'bad');
      }
    },
  };
}
