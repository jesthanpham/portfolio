// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Registry } from '../src/terminal/registry';
import { mountTerminal } from '../src/terminal/ui';

let ran: string[];
const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const button = (n: number) => document.querySelectorAll<HTMLButtonElement>('button[data-cmd]')[n];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  Element.prototype.scrollIntoView = () => {};
  ran = [];
  document.body.innerHTML = `<div id="term"><div id="log"></div><form id="prompt"><span>%</span><input id="inp"><div id="mirror"></div></form></div>
    <button data-cmd="say one"></button><button data-cmd="say two"></button>`;
  mountTerminal(new Registry()
    .register({ name: 'say', run: (a, ctx) => { ran.push(a[0]); void ctx.print(a[0]); } })
    .register({ name: 'flood', run: (_a, ctx) => { for (let i = 0; i < 900; i++) void ctx.print(String(i), '', 1); } }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('terminal buttons and keys', () => {
  it('two different buttons pressed quickly both run, in order', async () => {
    button(0).click();
    await vi.advanceTimersByTimeAsync(100);
    button(1).click();
    await vi.advanceTimersByTimeAsync(3000);
    expect(ran).toEqual(['one', 'two']);
  });

  it('a double click runs once, and mashing both buttons stays bounded', async () => {
    button(0).click(); button(0).click();
    await vi.advanceTimersByTimeAsync(3000);
    expect(ran).toEqual(['one']);
    for (let i = 0; i < 500; i++) button(i % 2).click();
    await vi.advanceTimersByTimeAsync(5000);
    expect(ran.length).toBeLessThan(10);
  });

  it('a button gives back what the visitor was typing', async () => {
    $('inp').value = 'bank pa';
    button(0).click();
    await vi.advanceTimersByTimeAsync(3000);
    expect($('inp').value).toBe('bank pa');
  });

  it('Enter while a button is typing runs the whole command', async () => {
    button(0).click();
    await vi.advanceTimersByTimeAsync(60);
    $('prompt').dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.advanceTimersByTimeAsync(3000);
    expect(ran).toEqual(['one']);
  });

  it('Ctrl+C stops long output, and old lines are dropped', async () => {
    const enter = (c: string) => { $('inp').value = c; $('prompt').dispatchEvent(new Event('submit', { cancelable: true })); };
    enter('flood');
    await vi.advanceTimersByTimeAsync(50);
    $('inp').dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true }));
    const n = $('log').childElementCount;
    await vi.advanceTimersByTimeAsync(2000);
    expect($('log').childElementCount).toBe(n);
    expect($('log').textContent).toContain('^C');
    for (let i = 0; i < 700; i++) $('inp').dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true }));
    expect($('log').childElementCount).toBe(600);
    enter('flood');
    await vi.advanceTimersByTimeAsync(3000);
    expect($('log').childElementCount).toBe(600);
  });

  it('Ctrl+C on a button gives back what the visitor was typing, and the button never runs', async () => {
    $('inp').value = 'bank pa';
    button(0).click();
    await vi.advanceTimersByTimeAsync(100);
    $('inp').dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(3000);
    expect($('inp').value).toBe('bank pa');
    expect(ran).toEqual([]);
  });
});
