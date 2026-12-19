import { runQpc, SAMPLE_FILES } from '../adapters/qpc';
import type { Command } from '../terminal/types';

export const qpc: Command = {
  name: 'qpc',
  run(args, ctx) {
    const res = runQpc(args, SAMPLE_FILES);
    for (const l of res.lines) void ctx.print(l.text, l.stream === 'err' ? 'bad' : '');
  },
};
