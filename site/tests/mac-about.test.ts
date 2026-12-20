import { beforeEach, describe, expect, it } from 'vitest';
import { hasMore, initAbout } from '../src/mac/about';

describe('About: the "More below" hint', () => {
  it('shows only when text is hidden below and nothing has been scrolled', () => {
    expect(hasMore(0, 600, 200)).toBe(true);
    expect(hasMore(0, 210, 200)).toBe(false); // everything fits
    expect(hasMore(40, 600, 200)).toBe(false); // already scrolled
  });

  describe('in the page', () => {
    let pane: HTMLElement, more: HTMLButtonElement;
    const size = (scrollHeight: number, clientHeight: number) => {
      Object.defineProperty(pane, 'scrollHeight', { configurable: true, value: scrollHeight });
      Object.defineProperty(pane, 'clientHeight', { configurable: true, value: clientHeight });
    };
    beforeEach(() => {
      document.body.innerHTML = '<section id="w-about"><div class="c about"><div class="bio"><button class="more" hidden>More below</button></div><p>text</p></div></section>';
      pane = document.querySelector('.about')!;
      more = document.querySelector('.more')!;
    });

    it('appears when the note is cut off and hides after a scroll', () => {
      size(600, 200);
      initAbout();
      expect(more.hidden).toBe(false);
      pane.scrollTop = 80;
      pane.dispatchEvent(new Event('scroll'));
      expect(more.hidden).toBe(true);
    });
    it('stays hidden when the whole note fits', () => {
      size(200, 200);
      initAbout();
      expect(more.hidden).toBe(true);
    });
    it('scrolls the note when clicked', () => {
      size(600, 200);
      let asked: ScrollToOptions | undefined;
      pane.scrollTo = ((o: ScrollToOptions) => { asked = o; }) as typeof pane.scrollTo;
      initAbout();
      more.click();
      expect(asked?.top).toBeGreaterThanOrEqual(-14);
    });
  });
});
