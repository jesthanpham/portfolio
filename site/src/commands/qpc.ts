import { runQpc, SAMPLE_FILES } from '../adapters/qpc';
import type { Command } from '../terminal/types';

/** Shopify rejects any single query that costs more than this. */
const SHOPIFY_MAX = 1000;

export const qpc: Command = {
  name: 'qpc',
  run(args, ctx) {
    const res = runQpc(args, SAMPLE_FILES);
    for (const l of res.lines) {
      // `qpc estimate` prints only the price, so the site adds the limit under any total that breaks it.
      const total = l.stream === 'out' ? Number(/: (\d+) points?\b/.exec(l.text)?.[1] ?? 0) : 0;
      const over = total > SHOPIFY_MAX;
      void ctx.print(l.text, l.stream === 'err' || over ? 'bad' : '');
      if (over) {
        const n = (x: number) => x.toLocaleString('en-US');
        void ctx.print(`Too expensive! Shopify\u2019s max is ${n(SHOPIFY_MAX)} points. This query is ${n(total - SHOPIFY_MAX)} over, so Shopify will reject it.`, 'bad');
      } else if (total > 0) {
        void ctx.print(`That is fine. Shopify\u2019s max is ${SHOPIFY_MAX.toLocaleString('en-US')} points.`, 'good');
      }
    }
  },
};
