import './style.css';
import { createRegistry } from './commands';
import { getLab } from './adapters/lab';
import { mountLab } from './lab/lab';
import { mountTabs } from './tabs';
import { mountTerminal } from './terminal/ui';

const database = mountLab(document.getElementById('lab')!, getLab);
// Before the terminal, so a button's click shows the Terminal tab before its command starts typing.
// The log forgets its scroll position while its tab is hidden, so remember it: the bottom, or where the visitor had scrolled to.
const log = document.getElementById('log')!;
let readingAt: number | null = null;
log.addEventListener('scroll', () => {
  if (!log.clientHeight) return; // hidden
  readingAt = log.scrollTop + log.clientHeight < log.scrollHeight - 4 ? log.scrollTop : null;
});
const tabs = mountTabs((panel) => {
  if (panel === 'lab') return database.opened();
  database.pause();
  log.scrollTop = readingAt ?? log.scrollHeight;
});
mountTerminal(createRegistry(() => tabs.open('lab')));
