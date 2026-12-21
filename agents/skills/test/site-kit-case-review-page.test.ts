// @vitest-environment happy-dom
// The review page's browser files (#1884 phase 3). What happy-dom cannot show
// -- requests, layout, a closing tab -- is left to test/e2e/.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileControl, openFile } from '../lib/site-kit/case-review-file.js';

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const bytes = (...b: number[]) => new Uint8Array(b);

describe('openFile', () => {
  it('reads UTF-8, with or without a byte order mark', async () => {
    const utf8 = new TextEncoder().encode('Title\ncafé');
    const withBom = new File([bytes(0xef, 0xbb, 0xbf), utf8], 'a.csv');
    expect(await openFile(withBom)).toEqual({
      name: 'a.csv',
      source: 'Title\ncafé',
      fallback: false,
    });
    expect((await openFile(new File([utf8], 'b.csv'))).fallback).toBe(false);
  });

  it('falls back to Windows-1252 for bytes that are not UTF-8', async () => {
    const file = new File([bytes(0x63, 0x61, 0x66, 0xe9)], 'old.csv');
    expect(await openFile(file)).toEqual({
      name: 'old.csv',
      source: 'café',
      fallback: true,
    });
  });

  it('refuses a file over 20 MB without reading it', async () => {
    const file = new File([new Uint8Array(20_000_001)], 'big.csv');
    const read = vi.spyOn(file, 'arrayBuffer');
    expect(await openFile(file)).toEqual({
      problem: 'big.csv is over 20 MB. Split it and open each part.',
    });
    expect(read).not.toHaveBeenCalled();
    const limit = new File([new Uint8Array(20_000_000)], 'limit.csv');
    expect((await openFile(limit)).problem).toBeUndefined();
  });
});

describe('fileControl', () => {
  it('is a labelled file input that hands over the chosen file once', () => {
    const onFile = vi.fn();
    const node = fileControl(onFile);
    document.body.append(node);
    const input = node.querySelector('input')!;
    expect(input.type).toBe('file');
    expect(node.querySelector(`label[for="${input.id}"]`)!.textContent).toBe(
      'Open a CSV file ',
    );
    const file = new File(['x'], 'cases.csv');
    Object.defineProperty(input, 'files', {
      value: [file],
      configurable: true,
    });
    input.value = '';
    input.dispatchEvent(new Event('change'));
    expect(onFile).toHaveBeenCalledTimes(1);
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it('empties the input, so the same file can be chosen again', () => {
    const node = fileControl(vi.fn());
    const input = node.querySelector('input')!;
    const set = vi.fn();
    Object.defineProperty(input, 'value', { set, get: () => '' });
    Object.defineProperty(input, 'files', { value: [] });
    input.dispatchEvent(new Event('change'));
    expect(set).toHaveBeenCalledWith('');
  });

  it('does nothing when no file was chosen', () => {
    const onFile = vi.fn();
    const input = fileControl(onFile).querySelector('input')!;
    Object.defineProperty(input, 'files', { value: [] });
    input.dispatchEvent(new Event('change'));
    expect(onFile).not.toHaveBeenCalled();
  });
});
