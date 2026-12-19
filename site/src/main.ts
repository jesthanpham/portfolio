import './style.css';
import { createRegistry } from './commands';
import { mountTerminal } from './terminal/ui';

mountTerminal(createRegistry());
