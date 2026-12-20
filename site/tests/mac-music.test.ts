import { beforeEach, describe, expect, it, vi } from 'vitest';

const changed: Array<() => void> = [];
vi.mock('../src/mac/wm', () => ({
  onChange: (fn: () => void) => { changed.push(fn); },
  win: (id: string) => document.getElementById(`w-${id}`),
}));
import { initMusic } from '../src/mac/music';
import { setVolume } from '../src/mac/volume';

class FakeAudio {
  static made: FakeAudio[] = [];
  src = ''; volume = 1; paused = true;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { FakeAudio.made.push(this); }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
}

describe('Music: album previews', () => {
  let a: HTMLButtonElement, b: HTMLButtonElement;
  beforeEach(() => {
    FakeAudio.made = [];
    changed.length = 0;
    vi.stubGlobal('Audio', FakeAudio);
    document.body.innerHTML = `<section id="w-music"><div class="c mu"><ul class="mu-grid">
      <li><button class="mu-cover" data-preview="https://x/a.m4a" aria-pressed="false"><img alt=""></button><a class="mu-name" href="https://music.apple.com/a">A</a></li>
      <li><button class="mu-cover" data-preview="https://x/b.m4a" aria-pressed="false"><img alt=""></button><a class="mu-name" href="https://music.apple.com/b">B</a></li>
    </ul></div></section>`;
    [a, b] = [...document.querySelectorAll<HTMLButtonElement>('.mu-cover')];
    initMusic();
  });
  const audio = () => FakeAudio.made[0];

  it('plays the preview when a cover is clicked, also when the click lands on the image', () => {
    a.querySelector('img')!.click();
    expect(audio().src).toBe('https://x/a.m4a');
    expect(audio().paused).toBe(false);
    expect(a.classList.contains('mu-on')).toBe(true);
    expect(a.getAttribute('aria-pressed')).toBe('true');
  });
  it('stops when the same cover is clicked again', () => {
    a.click();
    a.click();
    expect(audio().paused).toBe(true);
    expect(a.classList.contains('mu-on')).toBe(false);
  });
  it('plays one at a time, on one audio element', () => {
    a.click();
    b.click();
    expect(FakeAudio.made.length).toBe(1);
    expect(audio().src).toBe('https://x/b.m4a');
    expect(a.classList.contains('mu-on')).toBe(false);
    expect(b.classList.contains('mu-on')).toBe(true);
  });
  it('clears the playing state when the preview ends or fails', () => {
    a.click();
    audio().onended!();
    expect(a.classList.contains('mu-on')).toBe(false);
    b.click();
    audio().onerror!();
    expect(b.classList.contains('mu-on')).toBe(false);
  });
  it('stops when the Music window is closed', () => {
    a.click();
    document.getElementById('w-music')!.hidden = true;
    changed.forEach((fn) => fn());
    expect(audio().paused).toBe(true);
    expect(a.classList.contains('mu-on')).toBe(false);
  });
  it('plays at the saved sound level and follows the slider while playing', () => {
    setVolume(0.3);
    a.click();
    expect(audio().volume).toBe(0.3);
    setVolume(0.9);
    expect(audio().volume).toBe(0.9);
    setVolume(0.7);
  });
  it('leaves the album name as a plain link', () => {
    document.querySelector<HTMLElement>('.mu-name')!.addEventListener('click', (e) => e.preventDefault());
    document.querySelector<HTMLElement>('.mu-name')!.click();
    expect(FakeAudio.made.length).toBe(0);
  });
});
