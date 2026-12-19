import './style.css';
import { createRegistry } from './commands';
import { mountTerminal } from './terminal/ui';
import { mountLab } from './lab/lab';

mountTerminal(createRegistry());
const lab = document.getElementById('lab');
if (lab) mountLab(lab);
