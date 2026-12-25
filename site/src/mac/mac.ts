// The site as a Mac desktop. The terminal, database tab and project text are the same code the normal page uses.
import './theme'; // first, so the saved light/dark choice is applied before anything paints
import '../style.css';
import '../projects/projects.css';
// Fixed order: later files rely on overriding earlier ones at the same specificity (.finder after .c).
import './tokens.css';
import './mac.css';
import './menubar.css';
import './menu.css';
import './windows.css';
import './finder.css';
import './dock.css';
import './music.css';
import './hevy.css';
import './mobile.css';
import mail from './local/mail.png';
import { initAbout } from './about';
import { initBoot } from './boot';
import { initDesktop } from './desktop';
import { initDock } from './dock';
import { small } from './dom';
import { initFinder } from './finder';
import { initHevy } from './hevy';
import { initMenubar } from './menubar';
import { initMusic } from './music';
import { greet, initNotify } from './notify';
import { initProjectLinks, initProjects } from './projects';
import { initQuickLook } from './quicklook';
import { initSafari, mountSafariToolbar } from './safari';
import { initSpotlight } from './spotlight';
import { initWindows, open, reset } from './wm';

small.addEventListener('change', () => location.reload()); // a rotated tablet or a resized window crosses between the two pages
if (small.matches) void import('./mobile').then((m) => m.initMobile());
else desktop();

function desktop() {
const booted = initBoot(); // covers the page while the desktop builds underneath
initProjects();
initSafari(); // adds its window, so it has to come before initWindows
initWindows();
mountSafariToolbar();
initMenubar();
initDock();
initDesktop();
initFinder();
initSpotlight();
initQuickLook();
initNotify();
initAbout();
initMusic();
initHevy();

// Demo buttons type into the terminal, so show it first. Added before main.ts wires the same buttons.
document.querySelectorAll('button[data-cmd]').forEach((b) => b.addEventListener('click', () => open('terminal', false)));
reset();
initProjectLinks();
void import('../main');
void booted.then(() => greet(mail));
}
