// Music: clicking an album cover plays a short preview of one song from it, streamed from Apple Music. One plays at a time;
// clicking the same cover again stops it. The album name under the cover is a normal link to the album.
import { onChange, win } from './wm';

const VOLUME = 0.7;

export function initMusic() {
  const pane = document.querySelector<HTMLElement>('#w-music .mu');
  if (!pane) return;
  let audio: HTMLAudioElement | undefined;
  let current: HTMLButtonElement | undefined;

  const mark = (b: HTMLButtonElement, on: boolean) => {
    b.classList.toggle('mu-on', on);
    b.setAttribute('aria-pressed', String(on));
  };
  const stop = () => {
    audio?.pause();
    if (current) mark(current, false);
    current = undefined;
  };

  pane.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('.mu-cover');
    if (!b) return;
    const again = b === current;
    stop();
    if (again || !b.dataset.preview) return;
    audio ??= new Audio();
    audio.onended = stop;
    audio.onerror = stop; // the preview moved or the network is down: just show it as not playing
    audio.src = b.dataset.preview;
    audio.volume = VOLUME;
    current = b;
    mark(b, true);
    void audio.play()?.catch(() => { if (current === b) stop(); });
  });

  // Closing the window stops the music.
  onChange(() => { if (current && win('music')?.hidden) stop(); });
}
