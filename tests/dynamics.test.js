// Time-resolved flake dynamics.
//
// The gate for this module is the same one the field solver had to pass: the
// closed-form solution the fast path uses must agree with a brute-force
// integration of the underlying differential equation. If that fails, nothing
// downstream means anything.

import { describe, it, expect } from 'vitest';
import {
  createFlakes, resetFlakes, stepFlakes, viscosityAt, alignRate, alignTime, displayReduce,
  driftSpeed, transportFlakes, DEFAULT_POLISH,
  POLISH_PRESETS, POLISH_PRESET_KEYS,
} from '../src/core/dynamics.js';
import { buildNailGrid, createNail } from '../src/core/nail.js';
import { buildFaces, MU0 } from '../src/core/field.js';
import { computeFinish } from '../src/core/finish.js';
import { createMagnet } from '../src/core/magnet.js';
import { PRESETS } from '../src/core/presets.js';

const RES = { resU: 32, resV: 22 };

const gridFor = (nail) => buildNailGrid({ ...nail, ...RES });

/** Uniform field over every texel, for isolating the rotation. */
function uniformField(grid, v) {
  const B = new Float32Array(grid.count * 3);
  const bmag = new Float32Array(grid.count);
  const m = Math.hypot(...v);
  for (let i = 0; i < grid.count; i++) {
    B[i * 3] = v[0]; B[i * 3 + 1] = v[1]; B[i * 3 + 2] = v[2];
    bmag[i] = m;
  }
  return { B, bmag };
}

describe('the rotation integrator is exact', () => {
  // dtheta/dt = -k sin(theta) cos(theta), solved as
  // tan(theta) = tan(theta0) exp(-k t). Everything else rests on this.
  const rk4 = (theta0, k, T, steps) => {
    let th = theta0;
    const h = T / steps;
    const f = (x) => -k * Math.sin(x) * Math.cos(x);
    for (let i = 0; i < steps; i++) {
      const a = f(th);
      const b = f(th + (h / 2) * a);
      const c = f(th + (h / 2) * b);
      const d = f(th + h * c);
      th += (h / 6) * (a + 2 * b + 2 * c + d);
    }
    return th;
  };
  const closed = (theta0, k, T) =>
    Math.atan2(Math.sin(theta0), Math.cos(theta0) * Math.exp(k * T));

  it('matches brute-force RK4 across the whole range, including past 90 deg', () => {
    // Past 90 degrees matters: a flake on the far side of perpendicular has to
    // turn AWAY from B and settle antiparallel, because the pile is nematic.
    for (const th0 of [0.02, 0.4, 1.0, 1.4, 1.71, 1.9, 2.6, 3.1]) {
      for (const kT of [0.01, 0.3, 1, 4, 25]) {
        expect(closed(th0, 1, kT), `theta0=${th0} kT=${kT}`)
          .toBeCloseTo(rk4(th0, 1, kT, 120000), 7);
      }
    }
  });

  it('90 degrees is an equilibrium, and an unstable one', () => {
    // A flake exactly perpendicular to B feels no torque at all - sin(theta)
    // cos(theta) vanishes - so it stays there. It is unstable, so the smallest
    // nudge either side runs away to 0 or to 180. This is not a numerical
    // wart: it is why a field that is too weak to overcome the spread of
    // starting angles leaves part of the pile stranded, which is where the
    // disordered look of a weak-field region comes from.
    const half = Math.PI / 2;
    // Perpendicular stays perpendicular over any timescale the sim will ever
    // use - twenty time constants leaves it put to eight decimal places.
    expect(closed(half, 1, 20)).toBeCloseTo(half, 7);
    // A displacement either side runs away, and the run-away is exponential:
    // the departure from 90 degrees grows by e per time constant, so a nudge
    // of 1e-3 rad needs about seven of them to reach full alignment.
    expect(closed(half - 1e-3, 1, 40)).toBeLessThan(1e-9);
    expect(closed(half + 1e-3, 1, 40)).toBeGreaterThan(Math.PI - 1e-9);
    // Which is why the perpendicular case only holds up as long as it does:
    // double precision puts pi/2 about 6e-17 off the true equilibrium, so it
    // survives roughly 37 time constants and then leaves too. An equilibrium
    // that needs exact arithmetic to sit in is an unstable one.
    expect(closed(half, 1, 100)).toBeLessThan(1e-20);
  });

  it('is unconditionally stable: one huge step equals many small ones', () => {
    // This is what lets the sim be driven by hand at whatever frame rate the
    // browser feels like giving us. There is no CFL condition to violate.
    const nail = createNail();
    const grid = gridFor(nail);
    const f = uniformField(grid, [0.06, 0, 0.02]);

    const oneStep = createFlakes(grid, { perTexel: 12 });
    stepFlakes(oneStep, grid, f.B, f.bmag, {}, 4);

    const many = createFlakes(grid, { perTexel: 12 });
    for (let i = 0; i < 4000; i++) stepFlakes(many, grid, f.B, f.bmag, {}, 0.001);

    for (let i = 0; i < grid.count; i++) {
      const d = Math.abs(
        oneStep.director[i * 3] * many.director[i * 3]
        + oneStep.director[i * 3 + 1] * many.director[i * 3 + 1]
        + oneStep.director[i * 3 + 2] * many.director[i * 3 + 2],
      );
      expect(d).toBeGreaterThan(0.9999);
    }
  });

  it('directors stay unit length after thousands of steps', () => {
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 8 });
    const f = uniformField(grid, [0.03, 0.02, -0.05]);
    for (let i = 0; i < 500; i++) stepFlakes(fl, grid, f.B, f.bmag, {}, 0.01);
    for (let i = 0; i < fl.dirs.length; i += 3) {
      expect(Math.hypot(fl.dirs[i], fl.dirs[i + 1], fl.dirs[i + 2]))
        .toBeCloseTo(1, 5);
    }
  });
});

describe('order parameter', () => {
  it('starts at essentially zero: no field, no sheen', () => {
    // A small ensemble of RANDOM directions would report S ~ 0.3 through
    // sampling bias alone, which would paint sheen onto an unmagnetised nail.
    // The Fibonacci start is what keeps this honest.
    const grid = gridFor(createNail());
    for (const [perTexel, bound] of [[8, 0.09], [16, 0.05], [32, 0.03]]) {
      const fl = createFlakes(grid, { perTexel });
      const zero = uniformField(grid, [0, 0, 0]);
      stepFlakes(fl, grid, zero.B, zero.bmag, {}, 0);
      const mean = fl.order.reduce((a, b) => a + b, 0) / grid.count;
      expect(mean, `perTexel=${perTexel}`).toBeLessThan(bound);
    }
  });

  it('reaches 1 in a strong field and stays low in a weak one', () => {
    const grid = gridFor(createNail());
    const meanS = (B, secs) => {
      const fl = createFlakes(grid, { perTexel: 16 });
      // Start well into the drying curve so the weak case cannot simply
      // finish anyway.
      fl.t = 210;
      const f = uniformField(grid, B);
      for (let i = 0; i < 40; i++) {
        fl.t = 210;
        stepFlakes(fl, grid, f.B, f.bmag, {}, secs / 40);
      }
      return fl.order.reduce((a, b) => a + b, 0) / grid.count;
    };
    expect(meanS([0, 0, 0.2], 4)).toBeGreaterThan(0.98);
    expect(meanS([0, 0, 0.002], 4)).toBeLessThan(0.4);
  });

  it('nothing moves once the coat has set', () => {
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 12 });
    const f = uniformField(grid, [0, 0, 0.2]);
    fl.t = 1e5; // long past setting
    stepFlakes(fl, grid, f.B, f.bmag, {}, 10);
    expect(fl.frozen).toBe(true);
    const mean = fl.order.reduce((a, b) => a + b, 0) / grid.count;
    expect(mean).toBeLessThan(0.06); // still the disordered starting state
  });
});

describe('the static model is the long-time limit', () => {
  it('a tool held still reproduces computeFinish to a hundredth of a degree', () => {
    // The most important test here. Everything already validated about the
    // steady-state finish model has to survive the addition of time, and the
    // way it survives is by being what the dynamics converges to.
    const { nail, magnets } = PRESETS.catEye.build();
    const grid = gridFor(nail);
    const faces = buildFaces(magnets);
    const stat = computeFinish(grid, faces, {});

    const fl = createFlakes(grid, { perTexel: 16 });
    stepFlakes(fl, grid, stat.B, stat.bmag, {}, 2);
    const dyn = computeFinish(grid, faces, {
      director: fl.director, order: fl.order,
    });

    let worst = 0;
    let sum = 0;
    for (let i = 0; i < grid.count; i++) {
      const d = Math.abs(
        dyn.chain[i * 3] * stat.chain[i * 3]
        + dyn.chain[i * 3 + 1] * stat.chain[i * 3 + 1]
        + dyn.chain[i * 3 + 2] * stat.chain[i * 3 + 2],
      );
      const a = Math.acos(Math.min(1, d)) * 180 / Math.PI;
      sum += a;
      worst = Math.max(worst, a);
    }
    expect(sum / grid.count).toBeLessThan(0.01);
    expect(worst).toBeLessThan(1.5); // one texel at the field null may lag
    // ...and every derived readout agrees too.
    expect(dyn.stats.chainSpread).toBeCloseTo(stat.stats.chainSpread, 1);
    expect(dyn.stats.meanTilt).toBeCloseTo(stat.stats.meanTilt, 1);
    expect(dyn.stats.fanKind).toBe(stat.stats.fanKind);
  });
});

describe('rheology', () => {
  it('viscosity climbs exponentially, and gel does not climb at all', () => {
    const p = { ...DEFAULT_POLISH };
    expect(viscosityAt(p, 0)).toBeCloseTo(p.eta0, 9);
    expect(viscosityAt(p, p.dryTime) / viscosityAt(p, 0)).toBeCloseTo(Math.E, 6);
    expect(viscosityAt(p, 2 * p.dryTime) / viscosityAt(p, p.dryTime))
      .toBeCloseTo(Math.E, 6);

    const gel = { ...p, kind: 'gel' };
    expect(viscosityAt(gel, 0)).toBe(gel.eta0);
    expect(viscosityAt(gel, 1e4)).toBe(gel.eta0);
    expect(viscosityAt({ ...gel, cured: true }, 0)).toBe(Infinity);
  });

  it('alignment rate is chi B^2 / (6 mu0 eta) below saturation', () => {
    const p = { ...DEFAULT_POLISH, Bsat: 1e4 }; // far from saturation
    for (const B of [0.001, 0.01, 0.05]) {
      for (const eta of [0.3, 10, 500]) {
        const want = (p.chi * B * B) / (6 * MU0 * eta);
        // Relative, because the rate spans six orders of magnitude here.
        expect(alignRate(p, eta, B) / want, `B=${B} eta=${eta}`)
          .toBeCloseTo(1, 8);
      }
    }
  });

  it('saturation turns the B^2 law into a B law', () => {
    const p = { ...DEFAULT_POLISH, Bsat: 0.05 };
    const r = (B) => alignRate(p, 1, B);
    // Well below saturation, doubling B quadruples the rate.
    expect(r(0.004) / r(0.002)).toBeCloseTo(4, 1);
    // Well above it, doubling B only doubles the rate.
    expect(r(2) / r(1)).toBeCloseTo(2, 2);
  });

  it('orientation outruns transport by four orders of magnitude', () => {
    // The quantitative reason this is a shading model and not a transport
    // model. k has no particle radius in it; the drift velocity goes as a^2.
    // At pigment sizes the two timescales are nowhere near each other.
    const p = { ...DEFAULT_POLISH };
    const eta = viscosityAt(p, 0);
    const tAlign = alignTime(p, eta, 0.1);            // seconds to turn
    const v = driftSpeed(p, eta, 0.01);               // mm/s up-gradient
    const tMove = 1 / v;                              // seconds to travel 1 mm
    expect(tAlign).toBeLessThan(1e-3);
    expect(tMove / tAlign).toBeGreaterThan(1e4);
  });

  it('transport conserves pigment and never goes negative', () => {
    const nail = createNail();
    const grid = gridFor(nail);
    const fl = createFlakes(grid, { perTexel: 6 });
    const gradB2 = new Float32Array(grid.count).fill(0.05);
    const tangent = new Float32Array(grid.count * 2);
    for (let i = 0; i < grid.count; i++) {
      tangent[i * 2] = 0.4;      // steady drift toward the free edge
      tangent[i * 2 + 1] = 0.1;
    }
    const total = (a) => a.reduce((x, y) => x + y, 0);
    const before = total(fl.conc);
    for (let i = 0; i < 60; i++) {
      transportFlakes(fl, grid, gradB2, tangent, { mobility: 400 }, 0.1);
    }
    expect(total(fl.conc)).toBeCloseTo(before, 3);
    expect(Math.min(...fl.conc)).toBeGreaterThanOrEqual(0);
    // ...and it actually moved something.
    expect(Math.max(...fl.conc)).toBeGreaterThan(1.05);
  });
});

describe('determinism', () => {
  it('same seed, same coat', () => {
    const grid = gridFor(createNail());
    const run = () => {
      const fl = createFlakes(grid, { perTexel: 10, seed: 7 });
      const f = uniformField(grid, [0.02, 0.01, 0.03]);
      for (let i = 0; i < 20; i++) stepFlakes(fl, grid, f.B, f.bmag, {}, 0.05);
      return fl.director;
    };
    const a = run();
    const b = run();
    for (let i = 0; i < a.length; i++) expect(a[i]).toBe(b[i]);
  });

  it('resetting gives back the fresh coat exactly', () => {
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 10, seed: 3 });
    const fresh = Float32Array.from(fl.dirs);
    const f = uniformField(grid, [0.1, 0, 0]);
    for (let i = 0; i < 10; i++) stepFlakes(fl, grid, f.B, f.bmag, {}, 0.1);
    expect(fl.t).toBeGreaterThan(0);
    resetFlakes(fl, grid);
    expect(fl.t).toBe(0);
    for (let i = 0; i < fresh.length; i++) expect(fl.dirs[i]).toBe(fresh[i]);
  });
});

describe('chaining', () => {
  // Chaining exists to break an assumption the rest of the module rests on:
  // that one viscosity can describe both how runny the polish is and how long
  // the pattern stays workable. These tests pin the mechanism, not a look.
  const strong = (grid) => uniformField(grid, [0.2, 0, 0]);

  it('is off by default, and off changes nothing', () => {
    expect(DEFAULT_POLISH.chaining).toBe(false);
    const grid = gridFor(createNail());
    const run = (polish) => {
      const fl = createFlakes(grid, { perTexel: 12, seed: 7 });
      const f = strong(grid);
      for (let i = 0; i < 20; i++) stepFlakes(fl, grid, f.B, f.bmag, polish, 0.05);
      return fl;
    };
    const a = run({});
    const b = run({ chaining: false, chainRate: 5, chainStiffness: 1e4 });
    for (let i = 0; i < a.director.length; i++) {
      expect(b.director[i]).toBe(a.director[i]);
    }
    // and the chain fraction never leaves zero when it is off
    expect(Math.max(...a.chain)).toBe(0);
    expect(Math.max(...b.chain)).toBe(0);
  });

  it('chains build only where there is BOTH field and local order', () => {
    const grid = gridFor(createNail());
    const polish = { chaining: true, chainRate: 5, chainStiffness: 1 };

    // No field: nothing to chain along, so nothing forms however long we wait.
    const dark = createFlakes(grid, { perTexel: 12, seed: 7 });
    const none = uniformField(grid, [0, 0, 0]);
    for (let i = 0; i < 40; i++) stepFlakes(dark, grid, none.B, none.bmag, polish, 0.25);
    expect(Math.max(...dark.chain)).toBe(0);

    // Field: order climbs first, and chains follow it up.
    const lit = createFlakes(grid, { perTexel: 12, seed: 7 });
    const f = strong(grid);
    stepFlakes(lit, grid, f.B, f.bmag, polish, 0.05);
    const early = Math.max(...lit.chain);
    for (let i = 0; i < 40; i++) stepFlakes(lit, grid, f.B, f.bmag, polish, 0.25);
    const late = Math.max(...lit.chain);
    expect(late).toBeGreaterThan(early);
    expect(late).toBeGreaterThan(0.5);
    expect(late).toBeLessThanOrEqual(1);
  });

  it('a chained texel resists being re-combed', () => {
    // Comb one way until chains have formed, then present a perpendicular
    // field for a fixed time and see how far the director actually turns.
    const grid = gridFor(createNail());
    const along = uniformField(grid, [0.2, 0, 0]);
    // 70 degrees, not 90. Torque goes as sin(theta)cos(theta), so exactly
    // perpendicular is an equilibrium - unstable, but an exact one, and a
    // perfectly combed pile placed on it does not move at all. Real ensembles
    // are never exactly there; a test must not be either.
    const across = uniformField(grid, [0.2 * Math.cos(1.221), 0.2 * Math.sin(1.221), 0]);

    const swing = (polish) => {
      const fl = createFlakes(grid, { perTexel: 12, seed: 7 });
      for (let i = 0; i < 40; i++) stepFlakes(fl, grid, along.B, along.bmag, polish, 0.25);
      const before = [fl.director[0], fl.director[1], fl.director[2]];
      for (let i = 0; i < 4; i++) stepFlakes(fl, grid, across.B, across.bmag, polish, 0.05);
      const after = [fl.director[0], fl.director[1], fl.director[2]];
      const d = Math.abs(before[0] * after[0] + before[1] * after[1] + before[2] * after[2]);
      return (Math.acos(Math.min(1, d)) * 180) / Math.PI;
    };

    const free = swing({});
    const chained = swing({ chaining: true, chainRate: 5, chainStiffness: 1e4 });
    expect(free).toBeGreaterThan(60);      // unchained: follows the new field
    expect(chained).toBeLessThan(5);       // chained: barely moves
  });

  it('decouples the pattern locking from the polish staying liquid', () => {
    // The whole point. Same viscosity, still far from set, but the pile has
    // stopped responding because the pigment has linked up.
    const grid = gridFor(createNail());
    const polish = { chaining: true, chainRate: 5, chainStiffness: 1e4 };
    const fl = createFlakes(grid, { perTexel: 12, seed: 7 });
    const f = strong(grid);
    for (let i = 0; i < 40; i++) stepFlakes(fl, grid, f.B, f.bmag, polish, 0.25);
    expect(fl.frozen).toBe(false);                       // coat is still liquid
    expect(fl.eta).toBeLessThan(DEFAULT_POLISH.setViscosity);
    expect(Math.min(...fl.chain)).toBeGreaterThan(0.9);  // but the pigment is locked
  });

  it('resetting clears the chains', () => {
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 10, seed: 3 });
    const f = strong(grid);
    for (let i = 0; i < 20; i++) {
      stepFlakes(fl, grid, f.B, f.bmag, { chaining: true, chainRate: 5 }, 0.25);
    }
    expect(Math.max(...fl.chain)).toBeGreaterThan(0);
    resetFlakes(fl, grid);
    expect(Math.max(...fl.chain)).toBe(0);
  });
});

describe('the named polishes behave the way their notes claim', () => {
  const nail = createNail({ position: [0, 0, 0] });
  const grid = buildNailGrid({ ...nail, resU: 6, resV: 4 });
  const n = grid.count;

  const uniform = (axis, B) => {
    const arr = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    for (let i = 0; i < n; i++) { arr[i * 3 + axis] = B; mag[i] = B; }
    return { B: arr, bmag: mag };
  };
  const X = uniform(0, 0.1);

  // The swing is 80 degrees, not 90. At exactly 90 a combed rod feels no
  // torque and only escapes through its leftover misalignment, which after a
  // few seconds of combing is exponentially small - so a 90 degree test times
  // a knife edge, not the polish. A hand never turns a tool exactly 90.
  const SWING = 80;
  const Y80 = (() => {
    const a = (SWING * Math.PI) / 180;
    const arr = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    for (let i = 0; i < n; i++) { arr[i * 3] = 0.1 * Math.cos(a); arr[i * 3 + 1] = 0.1 * Math.sin(a); mag[i] = 0.1; }
    return { B: arr, bmag: mag };
  })();

  /**
   * Comb the pile one way, then at time t swing the tool 80 degrees and hold.
   * Returns the fraction of the full turn that lands - which is exactly the
   * thing a user can report as "can I still change it?".
   */
  function swing(polish, t, hold = 2, dt = 0.02) {
    const f = createFlakes(grid, { perTexel: 16, kSpread: polish.kSpread ?? DEFAULT_POLISH.kSpread });
    for (let u = 0; u < t; u += dt) { f.t = u; stepFlakes(f, grid, X.B, X.bmag, polish, dt); }
    for (let u = 0; u < hold; u += dt) { f.t = t + u; stepFlakes(f, grid, Y80.B, Y80.bmag, polish, dt); }
    // Mean angle still left between the pile and the new field, as a fraction
    // of the turn asked for.
    const a = (SWING * Math.PI) / 180;
    let left = 0;
    for (let i = 0; i < n; i++) {
      const d = f.director;
      const l = Math.hypot(d[i * 3], d[i * 3 + 1], d[i * 3 + 2]) || 1;
      const c = Math.abs(d[i * 3] * Math.cos(a) + d[i * 3 + 1] * Math.sin(a)) / l;
      left += Math.acos(Math.min(1, c));
    }
    return Math.max(0, Math.min(1, 1 - left / n / a));
  }

  const resolve = (key) => ({ ...DEFAULT_POLISH, ...POLISH_PRESETS[key].values });

  it('every named polish is complete and finite', () => {
    for (const key of POLISH_PRESET_KEYS) {
      const p = resolve(key);
      expect(POLISH_PRESETS[key].label, `${key} has no label`).toBeTruthy();
      expect(POLISH_PRESETS[key].note, `${key} has no note`).toBeTruthy();
      for (const f of ['eta0', 'dryTime', 'setViscosity', 'chi', 'Bsat']) {
        expect(Number.isFinite(p[f]), `${key}.${f}`).toBe(true);
        expect(p[f], `${key}.${f}`).toBeGreaterThan(0);
      }
      expect(viscosityAt(p, 0)).toBeCloseTo(p.eta0, 9);
    }
  });

  it('the fast lacquer closes its window in tens of seconds, the stock one does not', () => {
    const fast = resolve('fastLacquer');
    const stock = resolve('stock');
    // Fast: full early, gone by half a minute.
    expect(swing(fast, 5)).toBeGreaterThan(0.7);
    // ...about half by twelve, as described (0.43 when refit)...
    const at12 = swing(fast, 12);
    expect(at12).toBeGreaterThan(0.25);
    expect(at12).toBeLessThan(0.7);
    expect(swing(fast, 30)).toBeLessThan(0.15);
    expect(swing(fast, 60)).toBeLessThan(0.05);
    // Stock: still fully re-combable where the fast one is already dead. This
    // gap is the whole reason the fast bottle exists.
    expect(swing(stock, 30)).toBeGreaterThan(0.7);
    expect(swing(stock, 60)).toBeGreaterThan(0.7);
  });

  it('the graded middle needs chaining - viscosity alone gives a cliff', () => {
    // The claim in the POLISH_PRESETS docstring, and the outside evidence for
    // the chaining model. Strip chaining out but keep the same drying curve:
    // the coat then stays fully responsive right up until it sets.
    const fast = resolve('fastLacquer');
    const noChain = { ...fast, chaining: false };
    expect(fast.chaining).toBe(true);
    // With chaining the response has decayed by twelve seconds...
    const withChain12 = swing(fast, 12);
    const noChain12 = swing(noChain, 12);
    expect(withChain12).toBeLessThan(noChain12 - 0.2);
    // ...while without it, twelve seconds is indistinguishable from five.
    expect(Math.abs(noChain12 - swing(noChain, 5))).toBeLessThan(0.1);
  });

  it('gel does not dry, so its window never closes on its own', () => {
    const gel = resolve('gel');
    expect(viscosityAt(gel, 0)).toBeCloseTo(viscosityAt(gel, 3600), 9);
    expect(swing(gel, 300)).toBeGreaterThan(0.7);
    // ...until it is cured, and then nothing moves at all.
    expect(viscosityAt({ ...gel, cured: true }, 10)).toBe(Infinity);
  });

  it('the slow lacquer is strictly more forgiving than the fast one', () => {
    const slow = resolve('slowLacquer');
    const fast = resolve('fastLacquer');
    for (const t of [12, 30, 60]) {
      expect(swing(slow, t), `slow should outlast fast at ${t}s`)
        .toBeGreaterThan(swing(fast, t));
    }
  });
});

describe('the starting coat', () => {
  it('starts every texel as unit vectors spread through 3D, not flattened into a plane', () => {
    // Regression. randomRotation once built (v v^T - I) R with a UNIT v, which
    // is a rank-2 projection rather than a rotation, so each texel's ensemble
    // began squashed into one plane at about half length. det(<n n^T>) is
    // 1/27 for a perfectly isotropic set and zero for a planar one.
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 16 });
    const N = fl.perTexel;
    let worstDet = Infinity;
    for (let i = 0; i < grid.count; i++) {
      let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
      for (let f = 0; f < N; f++) {
        const q = (i * N + f) * 3;
        const x = fl.dirs[q]; const y = fl.dirs[q + 1]; const z = fl.dirs[q + 2];
        expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
        xx += x * x / N; yy += y * y / N; zz += z * z / N;
        xy += x * y / N; xz += x * z / N; yz += y * z / N;
      }
      const det = xx * (yy * zz - yz * yz) - xy * (xy * zz - yz * xz) + xz * (xy * yz - yy * xz);
      worstDet = Math.min(worstDet, det);
    }
    expect(worstDet).toBeGreaterThan(0.025);
  });
});

describe('flake (platelet) mode', () => {
  const FLAKE = { particle: 'flake' };

  it('is off by default', () => {
    expect(DEFAULT_POLISH.particle).toBe('rod');
  });

  it('turns every plate normal perpendicular to B, exactly, at any step size', () => {
    // The platelet law is the rod law run backwards, so it keeps the closed
    // form and the unconditional stability that comes with it.
    const grid = gridFor(createNail());
    const f = uniformField(grid, [0.06, 0, 0.02]);
    const bl = Math.hypot(0.06, 0.02);
    const b = [0.06 / bl, 0, 0.02 / bl];

    const oneStep = createFlakes(grid, { perTexel: 12 });
    stepFlakes(oneStep, grid, f.B, f.bmag, FLAKE, 4);
    const many = createFlakes(grid, { perTexel: 12 });
    for (let i = 0; i < 4000; i++) stepFlakes(many, grid, f.B, f.bmag, FLAKE, 0.001);

    for (let q = 0; q < oneStep.dirs.length; q += 3) {
      const n1 = [oneStep.dirs[q], oneStep.dirs[q + 1], oneStep.dirs[q + 2]];
      const n2 = [many.dirs[q], many.dirs[q + 1], many.dirs[q + 2]];
      expect(Math.hypot(...n1)).toBeCloseTo(1, 5);
      expect(Math.abs(n1[0] * b[0] + n1[1] * b[1] + n1[2] * b[2])).toBeLessThan(1e-4);
      expect(Math.abs(n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2])).toBeGreaterThan(0.9999);
    }
  });

  it('follows tan(theta) = tan(theta0) exp(+k t) on the way there', () => {
    // One flake in a weak field along z, compared against brute-force RK4 of
    // dtheta/dt = +k sin(theta) cos(theta).
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 3, kSpread: 0 });
    const k = alignRate({}, viscosityAt({}, 0), 0.002);
    const f = uniformField(grid, [0, 0, 0.002]);
    const th0 = Math.acos(Math.abs(fl.dirs[2]));
    const T = 0.7 / k;
    stepFlakes(fl, grid, f.B, f.bmag, FLAKE, T);
    let th = th0;
    const h = T / 20000;
    const g = (x) => k * Math.sin(x) * Math.cos(x);
    for (let s = 0; s < 20000; s++) {
      const a = g(th);
      const bb = g(th + (h / 2) * a);
      const c = g(th + (h / 2) * bb);
      const d = g(th + h * c);
      th += (h / 6) * (a + 2 * bb + 2 * c + d);
    }
    expect(Math.acos(Math.abs(fl.dirs[2]))).toBeCloseTo(th, 5);
  });

  it('a tool held still gives the rod answer: same fibre axis, no mirror', () => {
    // Under one field a plate only has to put B in its face, so the normals
    // spread round a ring and the pile reflects like a fibre along B. The
    // static model must survive the change of shape exactly as it survives
    // the addition of time.
    const { nail, magnets } = PRESETS.catEye.build();
    const grid = gridFor(nail);
    const faces = buildFaces(magnets);
    const stat = computeFinish(grid, faces, {});

    const fl = createFlakes(grid, { perTexel: 16 });
    stepFlakes(fl, grid, stat.B, stat.bmag, FLAKE, 2);
    const dyn = computeFinish(grid, faces, {
      director: fl.director, order: fl.order, plate: fl.plate, biax: fl.biax,
    });

    let sum = 0;
    for (let i = 0; i < grid.count; i++) {
      const d = Math.abs(
        dyn.chain[i * 3] * stat.chain[i * 3]
        + dyn.chain[i * 3 + 1] * stat.chain[i * 3 + 1]
        + dyn.chain[i * 3 + 2] * stat.chain[i * 3 + 2],
      );
      sum += Math.acos(Math.min(1, d)) * 180 / Math.PI;
    }
    expect(sum / grid.count).toBeLessThan(0.01);
    expect(dyn.stats.meanOrder).toBeGreaterThan(0.99);
    // A ring of 16 normals is never perfectly round; this is that floor.
    expect(dyn.stats.meanBiax).toBeLessThan(0.1);
    expect(dyn.stats.meanTilt).toBeCloseTo(stat.stats.meanTilt, 1);
  });

  it('starts disordered: no field, no sheen of either kind', () => {
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 16 });
    const zero = uniformField(grid, [0, 0, 0]);
    stepFlakes(fl, grid, zero.B, zero.bmag, FLAKE, 0);
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(mean(fl.order)).toBeLessThan(0.1);
    expect(mean(fl.biax)).toBeLessThan(0.1);
  });

  it('two perpendicular fields leave one shared normal along B0 x B90', () => {
    const grid = gridFor(createNail());
    const fx = uniformField(grid, [0.05, 0, 0]);
    const fy = uniformField(grid, [0, 0.05, 0]);
    const fl = createFlakes(grid, { perTexel: 16 });
    for (let c = 0; c < 3; c++) {
      stepFlakes(fl, grid, fx.B, fx.bmag, FLAKE, 1);
      stepFlakes(fl, grid, fy.B, fy.bmag, FLAKE, 1);
    }
    for (let i = 0; i < grid.count; i++) {
      expect(fl.biax[i]).toBeGreaterThan(0.99);
      expect(Math.abs(fl.plate[i * 3 + 2])).toBeGreaterThan(0.999);
    }
    // Rods with the same history just end on the last field. Nudged off
    // exactly perpendicular, or every rod would sit on the 90 degree
    // equilibrium the first hold left it on.
    const fy2 = uniformField(grid, [0.002, 0.05, 0]);
    const rods = createFlakes(grid, { perTexel: 16 });
    for (let c = 0; c < 3; c++) {
      stepFlakes(rods, grid, fx.B, fx.bmag, {}, 1);
      stepFlakes(rods, grid, fy2.B, fy2.bmag, {}, 1);
    }
    for (let i = 0; i < grid.count; i++) {
      expect(Math.abs(rods.director[i * 3 + 1])).toBeGreaterThan(0.999);
      expect(rods.biax[i]).toBe(0);
    }
  });

  it('a rod exactly perpendicular to a strong field stays put instead of going NaN', () => {
    // Regression: c * exp(k dt) was 0 * Infinity at the 90 degree equilibrium.
    const grid = gridFor(createNail());
    const fx = uniformField(grid, [0.05, 0, 0]);
    const fy = uniformField(grid, [0, 0.05, 0]);
    const rods = createFlakes(grid, { perTexel: 8 });
    stepFlakes(rods, grid, fx.B, fx.bmag, {}, 1);
    stepFlakes(rods, grid, fy.B, fy.bmag, {}, 1);
    expect(rods.dirs.every(Number.isFinite)).toBe(true);
    expect(rods.director.every(Number.isFinite)).toBe(true);
  });

  it('resetting clears the plate state', () => {
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 8 });
    const f = uniformField(grid, [0.05, 0, 0]);
    stepFlakes(fl, grid, f.B, f.bmag, FLAKE, 1);
    resetFlakes(fl, grid);
    expect(fl.plate.every((v) => v === 0)).toBe(true);
    expect(fl.biax.every((v) => v === 0)).toBe(true);
  });
});

describe('a brushed coat starts flat', () => {
  const BRUSHED = { brushed: true };
  const none = (grid) => uniformField(grid, [0, 0, 0]);
  const maxOutOfPlane = (fl, grid) => {
    let worst = 0;
    for (let i = 0; i < grid.count; i++) {
      for (let f = 0; f < fl.perTexel; f++) {
        const q = (i * fl.perTexel + f) * 3;
        const d = Math.abs(fl.dirs[q] * grid.normal[i * 3] + fl.dirs[q + 1] * grid.normal[i * 3 + 1]
          + fl.dirs[q + 2] * grid.normal[i * 3 + 2]);
        worst = Math.max(worst, d);
      }
    }
    return worst;
  };
  const meanOrder = (fl) => fl.order.reduce((a, b) => a + b, 0) / fl.order.length;

  it('lays every rod in the plane of the nail, within the tilt spread', () => {
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 16 });
    const f = none(grid);
    stepFlakes(fl, grid, f.B, f.bmag, BRUSHED, 0.1);
    expect(maxOutOfPlane(fl, grid)).toBeLessThan(Math.sin((10.5 * Math.PI) / 180));
  });

  it('shimmers rather than sheens: some order, far from a combed pile', () => {
    // Flat with the in-plane direction spread evenly is S = 1/4 exactly;
    // an isotropic start is near 0 and a combed pile near 1.
    const grid = gridFor(createNail());
    const f = none(grid);
    const flat = createFlakes(grid, { perTexel: 16 });
    stepFlakes(flat, grid, f.B, f.bmag, BRUSHED, 0.1);
    const loose = createFlakes(grid, { perTexel: 16 });
    stepFlakes(loose, grid, f.B, f.bmag, {}, 0.1);
    expect(meanOrder(flat)).toBeGreaterThan(0.15);
    expect(meanOrder(flat)).toBeLessThan(0.35);
    expect(meanOrder(loose)).toBeLessThan(0.1);
  });

  it('lays plate normals along the nail normal', () => {
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 16 });
    const f = none(grid);
    stepFlakes(fl, grid, f.B, f.bmag, { ...BRUSHED, particle: 'flake' }, 0.1);
    let worst = 1;
    for (let i = 0; i < grid.count; i++) {
      for (let k = 0; k < fl.perTexel; k++) {
        const q = (i * fl.perTexel + k) * 3;
        worst = Math.min(worst, Math.abs(fl.dirs[q] * grid.normal[i * 3]
          + fl.dirs[q + 1] * grid.normal[i * 3 + 1] + fl.dirs[q + 2] * grid.normal[i * 3 + 2]));
      }
    }
    expect(worst).toBeGreaterThan(Math.cos((10.5 * Math.PI) / 180));
  });

  it('comes back flat after a reset', () => {
    const grid = gridFor(createNail());
    const fl = createFlakes(grid, { perTexel: 16 });
    const z = uniformField(grid, [0, 0, 0.1]);
    stepFlakes(fl, grid, z.B, z.bmag, BRUSHED, 1);
    expect(maxOutOfPlane(fl, grid)).toBeGreaterThan(0.9); // combed upright
    resetFlakes(fl, grid);
    const f = none(grid);
    stepFlakes(fl, grid, f.B, f.bmag, BRUSHED, 0.1);
    expect(maxOutOfPlane(fl, grid)).toBeLessThan(Math.sin((10.5 * Math.PI) / 180));
  });

  it('is how the fast lacquer starts, and nothing else changes by default', () => {
    expect(POLISH_PRESETS.fastLacquer.values.brushed).toBe(true);
    expect(DEFAULT_POLISH.brushed).toBe(false);
  });
});

describe('what the eye sees: the pile averaged over a patch', () => {
  const angle = (a, b, i, j) => {
    const d = Math.abs(a[i * 3] * b[j * 3] + a[i * 3 + 1] * b[j * 3 + 1] + a[i * 3 + 2] * b[j * 3 + 2]);
    return Math.acos(Math.min(1, d)) * 180 / Math.PI;
  };

  it('changes nothing where the pile is already uniform', () => {
    const grid = gridFor(createNail());
    const f = uniformField(grid, [0.05, 0.01, 0.02]);
    for (const particle of ['rod', 'flake']) {
      const fl = createFlakes(grid, { perTexel: 16 });
      stepFlakes(fl, grid, f.B, f.bmag, { particle }, 2);
      const d = displayReduce(fl, grid, particle);
      for (let i = 0; i < grid.count; i++) {
        expect(angle(d.director, fl.director, i, i), `${particle} ${i}`).toBeLessThan(0.5);
        expect(Math.abs(d.order[i] - fl.order[i])).toBeLessThan(0.02);
      }
    }
  });

  it('matches the static model as well as the raw ensemble does', () => {
    const { nail, magnets } = PRESETS.catEye.build();
    const grid = gridFor(nail);
    const faces = buildFaces(magnets);
    const stat = computeFinish(grid, faces, {});
    const fl = createFlakes(grid, { perTexel: 16 });
    stepFlakes(fl, grid, stat.B, stat.bmag, {}, 2);
    const d = displayReduce(fl, grid, 'rod');
    const dyn = computeFinish(grid, faces, { director: d.director, order: d.order });
    // Averaging over neighbours bends the chain only as far as the field
    // itself turns across one texel.
    expect(dyn.stats.meanTilt).toBeCloseTo(stat.stats.meanTilt, 0);
    expect(dyn.stats.fanKind).toBe(stat.stats.fanKind);
  });

  it('is deterministic: the same pile gives the same picture', () => {
    const grid = gridFor(createNail());
    const f = uniformField(grid, [0.02, 0.05, 0.01]);
    const fl = createFlakes(grid, { perTexel: 12 });
    stepFlakes(fl, grid, f.B, f.bmag, { particle: 'flake' }, 0.01);
    const a = displayReduce(fl, grid, 'flake');
    const b = displayReduce(fl, grid, 'flake');
    expect([...a.director]).toEqual([...b.director]);
    expect([...a.biax]).toEqual([...b.biax]);
  });

  it('leaves the simulation state alone', () => {
    const grid = gridFor(createNail());
    const f = uniformField(grid, [0.02, 0.05, 0.01]);
    const fl = createFlakes(grid, { perTexel: 12 });
    stepFlakes(fl, grid, f.B, f.bmag, {}, 0.01);
    const before = [...fl.dirs];
    displayReduce(fl, grid, 'rod');
    expect([...fl.dirs]).toEqual(before);
  });
});
