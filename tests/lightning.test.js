// The lightning wand: two short bars, staggered. The bright cat-eye line sits
// where the field lies flat against the nail (Bz = 0).
//
// The default, and what real tools do: each bar magnetised ACROSS its width,
// both the same way round, so each draws its own straight line down its
// middle and the field carries the line across between them where the tips
// overlap - segment, step, segment. Magnetised through the thickness instead
// (opposite poles up), the pair draws one soft S-curve.

import { describe, it, expect } from 'vitest';
import { createMagnet, magnetParts } from '../src/core/magnet.js';
import { sampleB } from '../src/core/field.js';

const wand = (size = {}, z = 4) => [createMagnet({
  type: 'lightning', position: [0, 0, z], size,
})];
const thick = (size = {}, z = 4) => wand({ magnetised: 'thickness', samePoles: false, ...size }, z);

/** Degrees the field is tilted off the nail normal at (x, y, 0). 90 = flat. */
function tilt(m, x, y) {
  const B = sampleB(m, [x, y, 0]);
  return Math.acos(Math.abs(B[2]) / Math.hypot(...B)) * 180 / Math.PI;
}

/** x in [a, b] where Bz changes sign at height 0, by bisection. */
function zeroX(m, y, a, b) {
  const bz = (x) => sampleB(m, [x, y, 0])[2];
  const fa = bz(a);
  expect(Math.sign(fa)).not.toBe(Math.sign(bz(b)));
  for (let i = 0; i < 50; i++) {
    const c = (a + b) * 0.5;
    if (Math.sign(bz(c)) === Math.sign(fa)) a = c; else b = c;
  }
  return (a + b) * 0.5;
}

describe('lightning wand, bars magnetised across their width (default)', () => {
  it('is two bars magnetised side to side, the same way round', () => {
    const [p, q] = magnetParts(wand()[0]);
    expect(p.mdir).toEqual([1, 0, 0]);
    expect(q.mdir).toEqual([1, 0, 0]);
    expect(p.offset[1] - q.offset[1]).toBeCloseTo(7);
  });

  it('draws a bolt: a straight segment over each bar, a step between', () => {
    const m = wand({}, 2.5 + 1.5);
    // Upper segment over the -x bar, lower over the +x bar, each straight.
    const up = [3, 5, 7].map((y) => zeroX(m, y, -5.5, -0.5));
    const down = [-3, -5, -7].map((y) => zeroX(m, y, 0.5, 5.5));
    for (const x of up) expect(x).toBeLessThan(-1.5);
    for (const x of down) expect(x).toBeGreaterThan(1.5);
    expect(Math.max(...up) - Math.min(...up)).toBeLessThan(1);
    expect(Math.max(...down) - Math.min(...down)).toBeLessThan(1);
    // And the step: flat field straight across the middle.
    for (const x of [-1.5, 0, 1.5]) expect(tilt(m, x, 0)).toBeGreaterThan(75);
  });

  it('turned the opposite way round, the two segments never join', () => {
    const m = wand({ samePoles: false }, 2.5 + 1.5);
    expect(tilt(m, 0, 0)).toBeLessThan(60);
  });

  it('the step is sharp held close and melts into a diagonal further off', () => {
    // Where the flat line is 1.5 mm either side of the middle. Held close the
    // step runs straight across, so just past it the line is already back on
    // each bar's own segment and the two rows sit far apart. Far off, the
    // step slants and both rows are still partway across.
    const lean = (gap) => {
      const m = wand({}, gap + 1.5);
      return Math.abs(zeroX(m, 1.5, -5, 5) - zeroX(m, -1.5, -5, 5));
    };
    expect(lean(1)).toBeGreaterThan(lean(4.5));
  });
});

describe('lightning wand, bars magnetised through their thickness', () => {
  /** x where Bz changes sign at height 0, outward from the near bar. */
  function seamX(m, y) {
    const s = m[0].size;
    const c = (s.barX + s.gap) * 0.5;
    return y > 0 ? zeroX(m, y, -c, 6) : zeroX(m, y, -6, c);
  }

  it('is two bars of opposite polarity', () => {
    const [p, q] = magnetParts(thick()[0]);
    expect(p.sign).toBe(-q.sign);
  });

  it('with no stagger the line runs straight down the middle', () => {
    const m = thick({ stagger: 0 });
    expect(Math.abs(seamX(m, 5))).toBeLessThan(0.05);
    expect(Math.abs(seamX(m, -5))).toBeLessThan(0.05);
  });

  it('staggered, the line jogs opposite ways at the two ends', () => {
    const m = thick({ stagger: 5 });
    const top = seamX(m, 5);
    expect(Math.abs(top)).toBeGreaterThan(0.5);
    expect(top).toBeCloseTo(-seamX(m, -5), 3);
  });

  it('with the same pole on both bars the field stands up in the middle', () => {
    expect(tilt(thick(), 0, 0)).toBeGreaterThan(85);
    expect(tilt(thick({ samePoles: true }), 0, 0)).toBeLessThan(5);
  });
});
