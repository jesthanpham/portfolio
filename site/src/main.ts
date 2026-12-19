import './style.css';
import { createRegistry } from './commands';
import { mountTerminal } from './terminal/ui';

const term = mountTerminal(createRegistry());
// The intro types `help` by itself; it costs no server call.
if (matchMedia('(prefers-reduced-motion: reduce)').matches) void term.run('help');
else setTimeout(() => term.type('help'), 900);
