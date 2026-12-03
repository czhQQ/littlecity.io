import { expect, test } from 'vitest';
import { drawTapTriangles, TAP_TRIANGLE_VERTICES } from '../taptap/triangle-draw.js';

test.each([
  [0, 65535, [[0, 65535]]],
  [0, 65536, [[0, 65535], [65535, 1]]],
  [15, 65538, [[15, 65535], [65550, 3]]],
  [70000, 170850, [[70000, 65535], [135535, 65535], [201070, 39780]]],
])('a triangle draw at %i contains the same %i vertices across native calls', (first, count, expected) => {
  const calls: number[][] = [];
  let base = 0;
  drawTapTriangles(first, count, (offset: number, n: number) => {
    // The real fetch combines the full-width attribute base and the native draw offset.
    calls.push([base + (offset & 65535), n & 65535]);
  }, (offset: number) => { base = offset; });
  expect(calls).toEqual(expected);
  expect(base).toBe(0);
  expect(calls.slice(0, -1).every(([, n]) => n! % 3 === 0 && n === TAP_TRIANGLE_VERTICES)).toBe(true);
});

test('a failed draw restores the original bound attributes for the next pass', () => {
  const bases: number[] = [];
  expect(() => drawTapTriangles(70000, 6, () => { throw Error('context lost'); },
    (value: number) => { bases.push(value); })).toThrow('context lost');
  expect(bases).toEqual([70000, 0]);
});
