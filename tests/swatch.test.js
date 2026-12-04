// The swatch tray: one polish, four treatments, compared the way a real tray
// row is read. These are the relations between columns, measured when the
// tray was added (at this grid): flat-lying fraction and its spread across
// the nail -
//
//   unmagnetised  0.99, spread 0.00    evenly covered
//   line          0.33, spread 0.32    mostly dark, one bright stroke
//   velvet        0.81, spread 0.06    evenly covered, soft
//   glass bead    0.48, order 0.59     scattered, soft patch

import { describe, it, expect } from 'vitest';
import { swatchPiles, SWATCH_COLUMNS } from '../src/core/swatch.js';

const piles = swatchPiles({ resU: 36, resV: 24 });
const by = Object.fromEntries(piles.map((p) => [p.key, p]));

/** Lying flat (and ordered), mean and spread across the nail. */
function flat(p) {
  const f = p.finish;
  const n = p.grid.count;
  let s = 0; let s2 = 0;
  for (let i = 0; i < n; i++) {
    const v = Math.sin((f.tilt[i] * Math.PI) / 180) ** 2 * f.order[i];
    s += v; s2 += v * v;
  }
  const mean = s / n;
  return { mean, spread: Math.sqrt(Math.max(0, s2 / n - mean * mean)) };
}

describe('the swatch tray', () => {
  it('has the four columns of a real tray, in order', () => {
    expect(SWATCH_COLUMNS.map((c) => c.key))
      .toEqual(['unmagnetized', 'line', 'velvet', 'glassBead']);
    expect(piles).toHaveLength(4);
  });

  it('every column is finite and ordered within [0, 1]', () => {
    for (const p of piles) {
      for (let i = 0; i < p.grid.count; i++) {
        expect(Number.isFinite(p.finish.tilt[i]), p.key).toBe(true);
        expect(p.finish.order[i]).toBeGreaterThanOrEqual(0);
        expect(p.finish.order[i]).toBeLessThanOrEqual(1);
      }
    }
  });

  it('unmagnetised is brushed flat and even, as a swatch is', () => {
    const u = flat(by.unmagnetized);
    expect(u.mean).toBeGreaterThan(0.9);
    expect(u.spread).toBeLessThan(0.05);
  });

  it('velvet is evenly covered too; the line is mostly dark with one stroke', () => {
    const v = flat(by.velvet);
    const l = flat(by.line);
    expect(v.mean).toBeGreaterThan(0.7);
    expect(v.spread).toBeLessThan(0.1);
    expect(l.mean).toBeLessThan(0.5);
    expect(l.spread).toBeGreaterThan(3 * v.spread);
  });

  it('the glass bead is the scattered one', () => {
    const o = (p) => p.finish.stats.meanOrder;
    expect(o(by.glassBead)).toBeLessThan(o(by.line) - 0.15);
    expect(o(by.glassBead)).toBeLessThan(o(by.velvet) - 0.15);
  });
});
