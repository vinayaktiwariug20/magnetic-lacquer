// Time-resolved flake dynamics: what the pile does WHILE the polish dries.
//
// The static finish model in finish.js answers "where does the pile end up if
// it has all the time in the world". That is the right model for a magnet held
// still until the polish sets, and it is wrong for every technique that
// involves MOVING the tool - spinning a horseshoe, walking a wand from one
// corner to the other - because those depend on the pile lagging behind the
// field. This module adds the missing time axis.
//
// ---------------------------------------------------------------------------
// THE ONE EQUATION
// ---------------------------------------------------------------------------
//
// A flake in polish is overdamped to an absurd degree. A 12 um platelet in a
// 0.3 Pa.s fluid has a Reynolds number around 1e-8 and its inertia decays in
// well under a nanosecond, so there is no oscillation, no overshoot and no
// ringing: viscous torque balances magnetic torque at every instant.
//
// The pigment is magnetically soft and platelet shaped, so its moment is
// INDUCED along the applied field and its easy axis lies in the plane of the
// flake. The energy is therefore
//
//     U = -(1/2) (chi V / mu0) B^2 cos^2(theta)
//
// with theta the angle between the flake's easy axis and B. Note cos^2, not
// cos: the flake has no head and no tail, so theta and theta+pi are the same
// state. That is what makes the pile NEMATIC, and it is why the sheen never
// depends on which way round you hold the magnet.
//
// Balancing -dU/dtheta against a rotational drag zeta_r = 8 pi eta a^3 gives
//
//     dtheta/dt = -k sin(theta) cos(theta),      k = chi B^2 / (6 mu0 eta)
//
// and this has an EXACT solution:
//
//     tan(theta(t)) = tan(theta_0) * exp(-k t)
//
// Two consequences worth stating plainly.
//
//   The flake radius cancels out of k. Orientation does not care how big the
//   flakes are - only chi, B and the viscosity. (Transport does care: see
//   driftSpeed below, where a^2 survives. That asymmetry is the whole reason
//   orientation dominates in practice.)
//
//   Because the solution is exact, the integrator is unconditionally stable
//   for ANY timestep. You can swing a magnet as fast as you like and the worst
//   that happens is that the answer gets less accurate as B changes within a
//   step; it never blows up and never needs a CFL condition. That is what makes
//   a real-time, hand-driven sim viable at all.
//
// The alignment time constant is 1/k. At 100 mT in fresh polish that is about
// 90 microseconds - instantaneous, which is why the static model works so well
// for a magnet held still. The interesting regime is the drying tail, where eta
// has climbed by four or five orders of magnitude and 1/k reaches human
// timescales. That is the working window every technique lives in.
//
// ---------------------------------------------------------------------------
// ORDER IS MEASURED HERE, NOT ASSUMED
// ---------------------------------------------------------------------------
//
// The static model needs an `orderThreshold` slider to say "below this field
// the flakes stay random". Here that is not a parameter: each texel carries an
// ENSEMBLE of flakes started from a spread of directions, and each one relaxes
// at its own rate. In a weak field they simply have not finished turning when
// the polish sets, so the ensemble stays spread out and the order parameter
// comes out low on its own. The threshold is an emergent consequence of the
// drying time, which is the honest way round.
//
// The ensemble is reduced with the nematic order tensor
//
//     Q = <n n^T>,   S = (3 lambda_max - 1) / 2
//
// S = 1 is a perfectly aligned pile, S = 0 is randomly oriented, and the
// eigenvector belonging to lambda_max is the director the shader uses.

import { MU0 } from './field.js';

export const DEFAULT_POLISH = {
  // 'regular' dries by evaporation; 'gel' holds its viscosity until it is
  // cured, then freezes instantly.
  kind: 'regular',

  // Viscosity of the fresh polish, Pa.s. Nail lacquer straight from the bottle
  // is around 0.2 - 1; a thick, heavily pigmented one is higher. This is the
  // "how runny is it" knob.
  eta0: 0.35,

  // e-folding time of the viscosity rise, seconds. Viscosity climbs as
  // eta(t) = eta0 exp(t / dryTime), which is the standard picture for a
  // solvent-loss thickening: the solvent leaves at a roughly constant rate and
  // viscosity depends exponentially on what is left.
  dryTime: 26,

  // Above this the pile is frozen and no longer responds at all, Pa.s.
  setViscosity: 4000,

  // Effective susceptibility of the pigment along its easy axis.
  chi: 3,

  // The pigment saturates: past this field the induced moment stops growing,
  // so the alignment rate goes from B^2 to B. Tesla.
  Bsat: 0.05,

  // Hydrodynamic radius of a flake, metres. Only transport uses it.
  flakeRadius: 6e-6,

  // Spread of the alignment rate across the pigment, as the sigma of a
  // log-normal multiplier on k. This is not a fudge factor - it is the single
  // most important thing in the whole module, and leaving it out gives visibly
  // wrong answers for every moving technique.
  //
  // Real pigment is polydisperse: flakes differ in size, thickness, aspect
  // ratio and iron loading, so chi and the shape anisotropy differ, so k
  // differs. That matters because the alignment ODE is CONTRACTING - with a
  // single k, every flake in a texel converges onto the same trajectory and
  // stays there. Spin a magnet over a monodisperse pile and the whole ensemble
  // tracks it in lockstep with one common phase lag, staying perfectly ordered;
  // stop the magnet and you get an ordinary cat eye. No scatter, no bead.
  //
  // Give the flakes a spread of k and they fan out in phase instead. Fast ones
  // keep up with the rotating field, slow ones lag, and the ensemble smears
  // around the cone the field is sweeping - the order parameter collapses and
  // the texel scatters light in every direction rather than mirroring it in
  // one. That is the glass-bead finish, and polydispersity is what produces it.
  kSpread: 0.55,

  // Transport is off by default. It is the more speculative half of the model
  // and, as the numbers below show, it stops mattering long before orientation
  // does.
  transport: false,
  mobility: 1,

  // --- CHAINING -----------------------------------------------------------
  //
  // Everything above treats each flake as an independent rod in a Newtonian
  // bath, so one viscosity does two jobs at once: it says how runny the polish
  // is AND how long the pattern stays workable. Those are not the same thing in
  // a real bottle. The observation that prompted this - a lacquer that brushes
  // thin but whose magnetic pattern locks almost on contact - cannot be
  // expressed by any (eta0, dryTime) pair, because both knobs move the two
  // together.
  //
  // Real magnetic pigment does not turn as isolated particles. Induced dipoles
  // attract head to tail, so flakes that already roughly agree link into
  // chains along the field. Two consequences, both absent above:
  //
  //   FORMATION IS AUTOCATALYTIC. A chain needs neighbours that already point
  //   the same way, so the rate goes with the local order S as well as with the
  //   field. Texels that get going run away; texels that do not, never start.
  //   That turns a graded response into a THRESHOLD one, and a threshold in
  //   |B| is a threshold in space - a sharp-edged mark instead of a soft one.
  //
  //   A FORMED CHAIN RESISTS RE-COMBING. Re-orienting a chain means dragging a
  //   rod many flakes long, or breaking it. So the pattern locks while the
  //   lacquer is still liquid, which is exactly the decoupling above.
  //
  // Off by default: it is a model of a mechanism, not a measured law, and every
  // number in the README was taken without it.
  chaining: false,
  chainRate: 0.6,      // 1/s, at saturating field and full local order
  chainStiffness: 40,  // rotational drag multiplier of a fully chained texel

  // --- PARTICLE SHAPE -----------------------------------------------------
  //
  // 'rod': each flake is one axis that turns PARALLEL to B. Every README
  // number was taken with this.
  //
  // 'flake': each flake is a platelet with an easy PLANE, tracked by its
  // normal n, which turns PERPENDICULAR to B (ported from the CSCI 596
  // platelet model, spike/platelet_spike.py and c/soft.c):
  //
  //     U = (V dchi / 2 mu0) (B.n)^2,   dn/dt = -k (B.n)(B - (B.n) n)
  //
  // That is the rod equation with the sign flipped, so it keeps the same
  // exact solution, now tan(theta) = tan(theta0) exp(+k t) with theta the
  // angle from B, and the same k so that shape is the only difference.
  //
  // Under one held field the two are indistinguishable: a plate only has to
  // put B somewhere in its face, so the normals spread round the ring
  // perpendicular to B and the pile reflects like a fibre along B. The
  // second axis shows up when the field DIRECTION changes and the face has to
  // contain both directions in turn. Alternate a bar at 0 and 90 degrees and
  // the normals converge on B0 x B90, flat and mirror-like where the two seams
  // cross: a compact bead where rods can only print the last line.
  particle: 'rod',

  // --- HOW THE COAT STARTS ------------------------------------------------
  //
  // Off, the ensemble starts isotropic: no field, no sheen. A BRUSHED coat
  // starts with the pigment lying in the plane of the nail instead, as flake
  // pigment does in any brushed or levelled film - the brush drags it flat and
  // the film thinning presses it flatter. In-plane direction is spread evenly
  // (a shimmer, not a sheen with a grain) and each flake is tipped out of the
  // plane by up to about brushTilt degrees. Applied on the first step, so it
  // costs every caller nothing and a reset brings it back.
  brushed: false,
  brushTilt: 10,

  // A YIELD STRESS was tried alongside this and taken out. The hope was that a
  // thixotropic gel rebuilding after brushing would stop flakes part-way at
  // one shared tilt, and so explain a velvet flash a user sees beside the line
  // when the tool is brought in at ten seconds rather than at once. It does
  // not: flakes arrive from every side of the field and stop on every side of
  // it, a cone rather than a tilt, and any yield strong enough to change the
  // result kills the measured working window first.
};

/**
 * Named polishes.
 *
 * PROVENANCE, because it matters for how much weight these carry. `stock` is
 * the module's own estimate and every number in the README was taken with it.
 * `gel` is a definition rather than a measurement - gel does not dry, so there
 * is nothing to fit. `fastLacquer` is the only one calibrated against a real
 * bottle, and it was fitted to a USER'S DESCRIPTION of how the coat feels, not
 * to instrument data: quick for the first five seconds, noticeably slower by
 * ten or fifteen, barely moving by thirty, dead by sixty. Treat it as a shape
 * that reproduces a remembered feel, not as a measurement.
 *
 * The fit is worth recording for one reason beyond the numbers. That described
 * behaviour - a coat that stiffens GRADUALLY while still visibly wet - cannot
 * be produced by any (eta0, dryTime) pair. Measured over the parameter sweep,
 * a non-chaining lacquer re-combs 100% at 5 s, 101% at 12 s, 103% at 30 s and
 * then 0%: a cliff, not a slope. Only chaining gives the graded middle, which
 * is exactly what the CHAINING section above predicted and is the first
 * outside evidence for it.
 *
 * REFIT, and why the first fit was wrong. The window used to be measured by
 * turning the field through exactly 90 degrees. A combed rod at exactly 90
 * degrees to the field feels no torque, and only escapes through whatever
 * misalignment it has left - which after a few seconds of combing is
 * exponentially small. So that test was timing the escape from a knife edge,
 * not the polish. Turned through 80 degrees, as a hand actually turns a tool,
 * the old fast lacquer was still fully responsive at thirty seconds.
 *
 * The refit raised eta0 from 0.35 to 30 Pa.s and changed nothing else in the
 * drying or the chaining. 0.35 is what lacquer measures while being BRUSHED; a
 * flake turning in place barely shears the coat, and lacquer is shear-
 * thinning, so what the flake feels is far thicker. That one change does two
 * things the user's bottle does and the old fit did not: it gives the
 * described window (response 0.99 at 5 s, 0.43 at 12, 0.01 at 30, turning
 * 80 degrees in a 100 mT field for 2 s), and it makes a weak field act
 * PARTIALLY in a second or two instead of completely in milliseconds. A
 * strong field is still effectively instant. That second property is what
 * makes the round end a local tool right after painting, and the S-curve
 * depends on it. Reported by the user: a quick pass of the round end over a
 * finished corner disturbs it but does not erase it.
 */
export const POLISH_PRESETS = {
  stock: {
    label: 'Generic lacquer (the model\'s own estimate)',
    note: 'The defaults every README number was taken with. A long, forgiving '
        + 'window: still fully re-combable at a minute, set around four. If a '
        + 'real bottle behaved like this you could reposition the tool all day.',
    values: {},
  },
  fastLacquer: {
    label: 'Fast lacquer, chains early (fitted to a real bottle)',
    note: 'Calibrated to a described feel rather than to instruments: full '
        + 'response for about five seconds, roughly half by twelve, gone by '
        + 'thirty, set near seventy-five. The chaining is load-bearing - '
        + 'without it the same window is a cliff instead of a slope, and the '
        + '"it fights back more and more" stage does not exist at all. '
        + 'Thick to a turning flake (30 Pa.s at the start), so a strong field '
        + 'acts at once but a weak one only part-way: the far edge of a small '
        + 'tool disturbs what is already there instead of re-combing it.',
    values: {
      kind: 'regular',
      eta0: 30,
      dryTime: 8,
      // Reached at dryTime * ln(setViscosity / eta0) = 75 s.
      setViscosity: 350000,
      chaining: true,
      chainRate: 0.04,
      chainStiffness: 45,
      brushed: true,
    },
  },
  slowLacquer: {
    label: 'Slow, thick lacquer (forgiving)',
    note: 'The opposite end: heavily bodied and slow to flash off, so the '
        + 'working window is minutes rather than seconds. This is the one to '
        + 'pick when a multi-step technique has to be practised.',
    values: { kind: 'regular', eta0: 1.2, dryTime: 40, setViscosity: 6000 },
  },
  gel: {
    label: 'Gel (no clock until the lamp)',
    note: 'Gel does not dry, so viscosity sits where it started until it cures. '
        + 'The window is however long you want, which cuts both ways: nothing '
        + 'punishes you for being slow, and nothing that depends on the pile '
        + 'LAGGING the tool will work at all.',
    values: { kind: 'gel', eta0: 0.6 },
  },
};

export const POLISH_PRESET_KEYS = Object.keys(POLISH_PRESETS);

/** Viscosity in Pa.s at elapsed time t (seconds). */
export function viscosityAt(polish, t) {
  const P = { ...DEFAULT_POLISH, ...polish };
  if (P.kind === 'gel') {
    // Gel does not dry. It stays workable indefinitely and then sets the
    // instant it goes under the lamp, which is exactly why gel is the forgiving
    // one to practise on: the working window is however long you want.
    return P.cured ? Infinity : P.eta0;
  }
  return P.eta0 * Math.exp(t / Math.max(1e-6, P.dryTime));
}

/**
 * Alignment rate k = chi Beff B / (6 mu0 eta), in 1/s. The time constant is
 * 1/k. Beff = Bsat tanh(B / Bsat) rolls the induced moment off smoothly at
 * saturation, so k goes as B^2 in weak fields and as B in strong ones.
 */
export function alignRate(polish, eta, B) {
  const P = { ...DEFAULT_POLISH, ...polish };
  if (!(eta > 0) || !Number.isFinite(eta) || B <= 0) return 0;
  const beff = P.Bsat * Math.tanh(B / Math.max(1e-12, P.Bsat));
  return (P.chi * beff * B) / (6 * MU0 * eta);
}

/** Alignment time constant in seconds; Infinity when nothing can turn. */
export function alignTime(polish, eta, B) {
  const k = alignRate(polish, eta, B);
  return k > 0 ? 1 / k : Infinity;
}

/**
 * Drift speed of a flake up the field gradient, mm/s, given |grad(B^2)| in
 * T^2/mm.
 *
 *     F = grad(m.B) = (chi V / 2 mu0) grad(B^2),   v = F / (6 pi eta a)
 *
 * so v = chi a^2 |grad(B^2)| / (9 mu0 eta). The a^2 is the point: unlike
 * rotation, translation scales with the square of the particle size, so
 * transport is feeble for pigment-sized flakes while orientation is not.
 */
export function driftSpeed(polish, eta, gradB2PerMm) {
  const P = { ...DEFAULT_POLISH, ...polish };
  if (!(eta > 0) || !Number.isFinite(eta)) return 0;
  const a = P.flakeRadius;
  // 1e6 converts T^2/mm -> T^2/m and then m/s -> mm/s.
  return (P.mobility * 1e6 * P.chi * a * a * gradB2PerMm) / (9 * MU0 * eta);
}

// ---------------------------------------------------------------------------
// Flake ensemble state
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rnd() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * N directions spread evenly over a hemisphere by the Fibonacci construction.
 *
 * Starting the ensemble from a low-discrepancy set rather than from N random
 * draws matters: N random directions have a large-eigenvalue bias of order
 * 1/sqrt(N), so a small random ensemble reports S ~ 0.3 when it is in fact
 * completely disordered. A Fibonacci set starts within a few per cent of
 * S = 0, so "no field means no sheen" comes out right without a fudge.
 */
function fibonacciHemisphere(n) {
  const out = new Float64Array(n * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    // z over (0,1]: a hemisphere, since the pile is nematic and n = -n.
    const z = (i + 0.5) / n;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    const th = golden * i;
    out[i * 3] = r * Math.cos(th);
    out[i * 3 + 1] = r * Math.sin(th);
    out[i * 3 + 2] = z;
  }
  return out;
}

/**
 * Inverse of the standard normal CDF (Acklam's rational approximation,
 * relative error below 1.2e-9), for stratified log-normal flake sizes.
 */
function normalQuantile(p) {
  const q0 = Math.min(1 - 1e-12, Math.max(1e-12, p));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687,
    138.3577518672690, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866,
    66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996,
    3.754408661907416];
  const lo = 0.02425;
  if (q0 < lo) {
    const q = Math.sqrt(-2 * Math.log(q0));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
      / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (q0 > 1 - lo) {
    const q = Math.sqrt(-2 * Math.log(1 - q0));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
      / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = q0 - 0.5;
  const r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q
    / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** A uniformly random rotation matrix (3x3, row major) from three uniforms. */
function randomRotation(rnd, m) {
  // Arvo's method: a random rotation about z composed with a Householder
  // reflection. Uniform on SO(3), and cheap.
  //
  // |v|^2 must be 2, not 1: the matrix below is (v v^T - I) R, which is the
  // reflection (2 u u^T - I) R only when v = sqrt(2) u. With a unit v it is a
  // rank-2 PROJECTION, and every texel's ensemble started flattened into one
  // plane at about half length. Rods hid it (the first step renormalises, and
  // the short vectors read as S = 0 at rest); plate normals cannot, because a
  // plane of normals that contains B projects onto a single line.
  const th = 2 * Math.PI * rnd();
  const ph = 2 * Math.PI * rnd();
  const zz = 2 * rnd();
  const r = Math.sqrt(zz);
  const vx = Math.cos(ph) * r;
  const vy = Math.sin(ph) * r;
  const vz = Math.sqrt(2 - zz);
  const st = Math.sin(th);
  const ct = Math.cos(th);
  const sx = vx * ct - vy * st;
  const sy = vx * st + vy * ct;

  m[0] = vx * sx - ct; m[1] = vx * sy - st; m[2] = vx * vz;
  m[3] = vy * sx + st; m[4] = vy * sy - ct; m[5] = vy * vz;
  m[6] = vz * sx;      m[7] = vz * sy;      m[8] = vz * vz - 1;
}

/**
 * Create the per-texel flake ensembles for a grid.
 *
 * @param {object} grid            from buildNailGrid
 * @param {object} opts.perTexel   flakes per texel (default 12)
 * @param {number} opts.seed       deterministic, so runs are reproducible
 */
export function createFlakes(grid, opts = {}) {
  const perTexel = Math.max(3, Math.round(opts.perTexel ?? 16));
  const seed = opts.seed ?? 12345;
  const n = grid.count;

  const dirs = new Float32Array(n * perTexel * 3);
  const base = fibonacciHemisphere(perTexel);
  const rnd = mulberry32(seed);
  const m = new Float64Array(9);

  // Per-flake alignment-rate multipliers, log-normal with unit median. Fixed
  // per flake for the life of the coat: a given particle keeps its size.
  //
  // EVERY TEXEL DRAWS ITS OWN. They used to be one list of perTexel values
  // shared by every texel, so neighbouring texels were the same experiment
  // at slightly different field strengths and stayed in lockstep. Under a
  // spun tool that drew crisp concentric rings - each ring a radius where the
  // lagging pile slips one more half turn - where real swatches show a soft
  // patch, because each spot of real pigment is its own random mix of sizes.
  // Drawn from a separate stream so the starting orientations below are
  // exactly what they were.
  //
  // STRATIFIED, not independent. Sixteen independent draws are a noisy
  // sample: one texel gets two unusually slow flakes and its neighbour none,
  // and under a spun tool that shows as dark blotches - which real pigment,
  // with thousands of flakes in every visible spot, cannot do. So each texel
  // takes one flake from each 1/perTexel slice of the distribution, at a
  // random point inside the slice, in a random order over its slots: the
  // same mix of sizes everywhere, but no two texels with the same values.
  const sigma = Math.max(0, opts.kSpread ?? DEFAULT_POLISH.kSpread);
  const rndGain = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const gain = new Float32Array(n * perTexel);
  const slots = new Int32Array(perTexel);
  for (let i = 0; i < n; i++) {
    for (let f = 0; f < perTexel; f++) slots[f] = f;
    for (let f = perTexel - 1; f > 0; f--) {
      const j = Math.floor(rndGain() * (f + 1));
      const tmp = slots[f]; slots[f] = slots[j]; slots[j] = tmp;
    }
    for (let f = 0; f < perTexel; f++) {
      const q = (f + rndGain()) / perTexel;
      gain[i * perTexel + slots[f]] = Math.exp(sigma * normalQuantile(q));
    }
  }
  // The shared list used to come from the main stream; keep consuming it so
  // every texel's starting rotation is unchanged.
  for (let f = 0; f < perTexel; f++) { rnd(); rnd(); }

  for (let i = 0; i < n; i++) {
    // Each texel gets the same well-spread set under a different random
    // rotation, so neighbouring texels are not correlated but every one starts
    // equally disordered.
    randomRotation(rnd, m);
    for (let f = 0; f < perTexel; f++) {
      const x = base[f * 3];
      const y = base[f * 3 + 1];
      const z = base[f * 3 + 2];
      const o = (i * perTexel + f) * 3;
      dirs[o] = m[0] * x + m[1] * y + m[2] * z;
      dirs[o + 1] = m[3] * x + m[4] * y + m[5] * z;
      dirs[o + 2] = m[6] * x + m[7] * y + m[8] * z;
    }
  }

  return {
    perTexel,
    count: n,
    seed,
    kSpread: sigma,
    dirs,
    gain,
    director: new Float32Array(n * 3),
    order: new Float32Array(n),
    // Flake mode only (zero for rods): the dominant plate normal, and how far
    // the ensemble has gone from a ring of normals (0, reflects like a fibre)
    // to one shared normal (1, reflects like a mirror).
    plate: new Float32Array(n * 3),
    biax: new Float32Array(n),
    conc: new Float32Array(n).fill(1),
    // Fraction of each texel's pigment bound into chains, 0..1. Stays zero
    // unless polish.chaining is on.
    chain: new Float32Array(n),
    t: 0,
    frozen: false,
    // Whether a brushed polish has laid this coat flat yet (see layFlat).
    laid: false,
    // Diagnostics filled in by stepFlakes.
    eta: 0,
    meanAlignTime: 0,
    meanDrift: 0,
  };
}

/** Reset to a fresh, disordered coat without reallocating. */
export function resetFlakes(flakes, grid) {
  const fresh = createFlakes(grid, {
    perTexel: flakes.perTexel, seed: flakes.seed, kSpread: flakes.kSpread,
  });
  flakes.dirs.set(fresh.dirs);
  flakes.gain.set(fresh.gain);
  flakes.director.fill(0);
  flakes.plate.fill(0);
  flakes.biax.fill(0);
  flakes.conc.fill(1);
  flakes.chain.fill(0);
  flakes.t = 0;
  flakes.frozen = false;
  flakes.laid = false;
  return flakes;
}

/**
 * Lay a coat flat, as the brush leaves it: every flake's easy axis (rods) in
 * the plane of the nail, or every plate normal along the nail normal, each
 * tipped by a deterministic spread up to about `tilt` degrees. In-plane
 * directions are spread EVENLY round the circle under a random rotation per
 * texel, for the same reason the isotropic start uses a Fibonacci set: a few
 * random draws would fake a grain that is not there.
 */
function layFlat(flakes, grid, plates, tiltDeg) {
  const N = flakes.perTexel;
  const dirs = flakes.dirs;
  const rnd = mulberry32((flakes.seed ^ 0x9e3779b9) >>> 0);
  const tilt = (Math.max(0, tiltDeg) * Math.PI) / 180;
  const { nu, nv, position, normal } = grid;
  for (let i = 0; i < grid.count; i++) {
    const nx = normal[i * 3];
    const ny = normal[i * 3 + 1];
    const nz = normal[i * 3 + 2];
    // A tangent along the nail from the neighbouring row, made orthogonal to
    // the normal; the second tangent completes the frame.
    const iu = Math.floor(i / nv);
    const a = iu < nu - 1 ? i : i - nv;
    const b = a + nv;
    let tx = position[b * 3] - position[a * 3];
    let ty = position[b * 3 + 1] - position[a * 3 + 1];
    let tz = position[b * 3 + 2] - position[a * 3 + 2];
    const tn = tx * nx + ty * ny + tz * nz;
    tx -= tn * nx; ty -= tn * ny; tz -= tn * nz;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    const sx = ny * tz - nz * ty;
    const sy = nz * tx - nx * tz;
    const sz = nx * ty - ny * tx;

    const phase = rnd() * Math.PI;
    for (let f = 0; f < N; f++) {
      // Rods are nematic, so half a circle covers every direction; plate
      // normals tip toward an azimuth anywhere round the full circle.
      const phi = plates ? phase * 2 + (2 * Math.PI * f) / N : phase + (Math.PI * f) / N;
      // Tilt magnitudes spread evenly over (0, tilt) in a shuffled order.
      const el = tilt * (((f * 7 + 3) % N) + 0.5) / N;
      const c = Math.cos(phi);
      const s = Math.sin(phi);
      const q = (i * N + f) * 3;
      if (plates) {
        const se = Math.sin(el);
        const ce = Math.cos(el);
        dirs[q] = nx * ce + (tx * c + sx * s) * se;
        dirs[q + 1] = ny * ce + (ty * c + sy * s) * se;
        dirs[q + 2] = nz * ce + (tz * c + sz * s) * se;
      } else {
        const sign = f % 2 ? 1 : -1;
        const se = Math.sin(el) * sign;
        const ce = Math.cos(el);
        dirs[q] = (tx * c + sx * s) * ce + nx * se;
        dirs[q + 1] = (ty * c + sy * s) * ce + ny * se;
        dirs[q + 2] = (tz * c + sz * s) * ce + nz * se;
      }
    }
  }
  flakes.laid = true;
}

// ---------------------------------------------------------------------------
// The step
// ---------------------------------------------------------------------------

/**
 * Advance every flake by dt seconds in the sampled field, then reduce each
 * ensemble to a director and an order parameter.
 *
 * @param {object} flakes  from createFlakes
 * @param {object} grid    from buildNailGrid
 * @param {Float32Array} B per-texel field, 3 per texel, tesla (from computeFinish)
 * @param {Float32Array} bmag per-texel |B|
 * @param {object} polish  see DEFAULT_POLISH
 * @param {number} dt      seconds
 */
export function stepFlakes(flakes, grid, B, bmag, polish, dt) {
  const P = { ...DEFAULT_POLISH, ...polish };
  const n = flakes.count;
  const N = flakes.perTexel;
  const dirs = flakes.dirs;
  const plates = P.particle === 'flake';

  const eta = viscosityAt(P, flakes.t);
  flakes.eta = eta;
  flakes.frozen = !(eta < P.setViscosity);

  // A set coat still gets its director and order reported - it just stops
  // changing. Rotating with dt = 0 is exactly that, so we fall through to the
  // reduction below instead of returning early.
  const step = flakes.frozen ? 0 : Math.max(0, dt);

  if (P.brushed && !flakes.laid) layFlat(flakes, grid, plates, P.brushTilt);

  let alignSum = 0;
  let alignCount = 0;

  for (let i = 0; i < n; i++) {
    const bm = bmag[i];
    const o3 = i * 3;

    // Chains build where the field is strong and the neighbours already agree,
    // then stiffen the texel against any further turning. Integrated exactly
    // over the step, like the alignment itself, so no timestep is illegal:
    // dphi/dt = r (1 - phi)  =>  phi <- 1 - (1 - phi) exp(-r dt).
    let chainDrag = 1;
    if (P.chaining) {
      if (step > 0) {
        // tanh rolls the driving off at saturation, matching alignRate: past
        // Bsat a stronger magnet buys no more chaining, only more order.
        const u = Math.tanh(bm / Math.max(1e-12, P.Bsat));
        const r = Math.max(0, P.chainRate) * u * u * flakes.order[i];
        flakes.chain[i] = 1 - (1 - flakes.chain[i]) * Math.exp(-r * step);
      }
      chainDrag = 1 + Math.max(0, P.chainStiffness) * flakes.chain[i];
    }

    if (step > 0 && bm > 1e-9) {
      const k = alignRate(P, eta, bm) / chainDrag;
      if (k > 0) {
        alignSum += 1 / k;
        alignCount++;

        const bx = B[o3] / bm;
        const by = B[o3 + 1] / bm;
        const bz = B[o3 + 2] / bm;

        const fbase = i * N * 3;
        for (let f = 0; f < N; f++) {
          // Each flake turns at its own rate. exp() can legitimately overflow
          // to Infinity, which atan2 handles as "fully aligned" - the correct
          // limit, not an error.
          const E = Math.exp(k * flakes.gain[i * N + f] * step);
          const q = fbase + f * 3;
          let nx = dirs[q];
          let ny = dirs[q + 1];
          let nz = dirs[q + 2];

          // Nematic: flip into the hemisphere around B so the flake always
          // takes the short way round. Without this a flake at 179 degrees
          // would crawl the long way to 180 instead of snapping to 0. (For a
          // plate normal it only fixes which side of 90 degrees we measure
          // from; the plate heads for 90 either way.)
          let c = nx * bx + ny * by + nz * bz;
          if (c < 0) { nx = -nx; ny = -ny; nz = -nz; c = -c; }

          // Rotation axis n x b, whose length is sin(theta).
          let ax = ny * bz - nz * by;
          let ay = nz * bx - nx * bz;
          let az = nx * by - ny * bx;
          const s = Math.hypot(ax, ay, az);
          if (s < 1e-12) {
            // Already aligned (c > 0 here, so this is not the unstable
            // anti-aligned case). Nothing to do.
            dirs[q] = nx; dirs[q + 1] = ny; dirs[q + 2] = nz;
            continue;
          }
          ax /= s; ay /= s; az /= s;

          // theta1 = atan2(sin, cos * exp(k dt)) is tan(theta1) =
          // tan(theta0) exp(-k dt) written so it stays accurate at both ends.
          // A plate normal runs the same law backwards, away from B toward
          // 90 degrees: tan(theta1) = tan(theta0) exp(+k dt). d then comes
          // out negative and the same rotation below turns it the other way.
          // c is >= 0 after the flip above. Exactly 0 is the perpendicular
          // equilibrium, where c * E would be 0 * Infinity = NaN once a strong
          // field overflows E; the flake must stay put there instead.
          const th0 = Math.atan2(s, c);
          const th1 = plates
            ? Math.atan2(s * E, c)
            : Math.atan2(s, c > 0 ? c * E : 0);
          const d = th0 - th1;
          const cd = Math.cos(d);
          const sd = Math.sin(d);

          // Rodrigues, with the axis perpendicular to n so the third term
          // drops out entirely.
          const cx = ay * nz - az * ny;
          const cy = az * nx - ax * nz;
          const cz = ax * ny - ay * nx;
          let rx = nx * cd + cx * sd;
          let ry = ny * cd + cy * sd;
          let rz = nz * cd + cz * sd;
          const l = Math.hypot(rx, ry, rz) || 1;
          dirs[q] = rx / l; dirs[q + 1] = ry / l; dirs[q + 2] = rz / l;
        }
      }
    }

    // --- reduce the ensemble to a director and an order parameter ----------
    if (plates) reducePlates(flakes, i, N);
    else reduceEnsemble(flakes, i, N);
  }

  flakes.meanAlignTime = alignCount ? alignSum / alignCount : Infinity;
  if (!flakes.frozen) flakes.t += Math.max(0, dt);
  return flakes;
}

/**
 * Nematic order tensor of one texel's ensemble, reduced by power iteration
 * seeded from last frame's director (so it converges in two or three
 * iterations and does not flicker between frames).
 */
function reduceEnsemble(flakes, i, N) {
  const dirs = flakes.dirs;
  const fbase = i * N * 3;

  let qxx = 0, qyy = 0, qzz = 0, qxy = 0, qxz = 0, qyz = 0;
  for (let f = 0; f < N; f++) {
    const q = fbase + f * 3;
    const x = dirs[q];
    const y = dirs[q + 1];
    const z = dirs[q + 2];
    qxx += x * x; qyy += y * y; qzz += z * z;
    qxy += x * y; qxz += x * z; qyz += y * z;
  }
  const inv = 1 / N;
  qxx *= inv; qyy *= inv; qzz *= inv; qxy *= inv; qxz *= inv; qyz *= inv;

  const o3 = i * 3;
  let vx = flakes.director[o3];
  let vy = flakes.director[o3 + 1];
  let vz = flakes.director[o3 + 2];
  if (!(vx * vx + vy * vy + vz * vz > 1e-6)) {
    // First call, or a texel that has never been reduced: seed from the first
    // flake, which is guaranteed to have a non-zero overlap with the dominant
    // eigenvector unless the ensemble is exactly isotropic.
    vx = dirs[fbase]; vy = dirs[fbase + 1]; vz = dirs[fbase + 2];
  }

  let lambda = 0;
  for (let it = 0; it < 8; it++) {
    const wx = qxx * vx + qxy * vy + qxz * vz;
    const wy = qxy * vx + qyy * vy + qyz * vz;
    const wz = qxz * vx + qyz * vy + qzz * vz;
    const l = Math.hypot(wx, wy, wz);
    if (l < 1e-20) break;
    vx = wx / l; vy = wy / l; vz = wz / l;
    lambda = l;
  }

  flakes.director[o3] = vx;
  flakes.director[o3 + 1] = vy;
  flakes.director[o3 + 2] = vz;
  // S = (3 lambda_max - 1) / 2, clamped: lambda is in [1/3, 1] for a trace-1
  // PSD tensor, so S lands in [0, 1].
  flakes.order[i] = Math.min(1, Math.max(0, (3 * lambda - 1) / 2));
}

/** Second moment <n n^T> of one texel's ensemble, as [xx, yy, zz, xy, xz, yz]. */
function secondMoment(dirs, fbase, N, out) {
  let qxx = 0, qyy = 0, qzz = 0, qxy = 0, qxz = 0, qyz = 0;
  for (let f = 0; f < N; f++) {
    const q = fbase + f * 3;
    const x = dirs[q];
    const y = dirs[q + 1];
    const z = dirs[q + 2];
    qxx += x * x; qyy += y * y; qzz += z * z;
    qxy += x * y; qxz += x * z; qyz += y * z;
  }
  const inv = 1 / N;
  out[0] = qxx * inv; out[1] = qyy * inv; out[2] = qzz * inv;
  out[3] = qxy * inv; out[4] = qxz * inv; out[5] = qyz * inv;
  return out;
}

const PLATE_ITERS = 32;
const qScratch = new Float64Array(6);

/**
 * Reduce an ensemble of plate NORMALS. Q = <n n^T> has eigenvalues
 * l1 >= l2 >= l3 summing to 1, and the two eigenvectors at the ends mean
 * different things:
 *
 *   smallest (l3)  the direction every face contains, i.e. the fibre axis the
 *                  pile reflects like. Reported as `director`, so tilt, lean,
 *                  the fan readouts and chaining all keep their rod meaning.
 *                  order = 1 - 3 l3: 0 for random (l3 = 1/3), 1 once every
 *                  face contains it (l3 = 0).
 *   largest (l1)   the shared face normal, reported as `plate`.
 *                  biax = l1 - l2: 0 for a ring of normals around the fibre
 *                  axis (one held field), 1 when every flake has the same
 *                  normal (switched fields), 0 again for random.
 *
 * Both by power iteration seeded from last frame, which matters beyond speed:
 * the ends go degenerate (the fibre axis is any in-face direction once the
 * pile is a mirror; the normal is anywhere on the ring before it is), and a
 * seeded iteration just stays put in the degenerate plane instead of
 * flickering. A ring converges at ratio 1/2 per iteration on the fibre axis,
 * hence more iterations than the rod reduction needs.
 */
function reducePlates(flakes, i, N) {
  const dirs = flakes.dirs;
  const fbase = i * N * 3;
  const [qxx, qyy, qzz, qxy, qxz, qyz] = secondMoment(dirs, fbase, N, qScratch);
  const tr = qxx + qyy + qzz;
  const o3 = i * 3;

  // --- fibre axis: dominant eigenvector of tr*I - Q -----------------------
  let tx = flakes.director[o3];
  let ty = flakes.director[o3 + 1];
  let tz = flakes.director[o3 + 2];
  if (!(tx * tx + ty * ty + tz * tz > 1e-6)) {
    // Perpendicular to the first two normals is a good first guess, and is
    // only degenerate if they are parallel.
    const a = fbase;
    const b = fbase + (N > 1 ? 3 : 0);
    tx = dirs[a + 1] * dirs[b + 2] - dirs[a + 2] * dirs[b + 1];
    ty = dirs[a + 2] * dirs[b] - dirs[a] * dirs[b + 2];
    tz = dirs[a] * dirs[b + 1] - dirs[a + 1] * dirs[b];
    if (!(tx * tx + ty * ty + tz * tz > 1e-6)) { tx = 0.48; ty = 0.6; tz = 0.64; }
  }
  for (let it = 0; it < PLATE_ITERS; it++) {
    const wx = tr * tx - (qxx * tx + qxy * ty + qxz * tz);
    const wy = tr * ty - (qxy * tx + qyy * ty + qyz * tz);
    const wz = tr * tz - (qxz * tx + qyz * ty + qzz * tz);
    const l = Math.hypot(wx, wy, wz);
    if (l < 1e-20) break;
    tx = wx / l; ty = wy / l; tz = wz / l;
  }
  const l3 = qxx * tx * tx + qyy * ty * ty + qzz * tz * tz
    + 2 * (qxy * tx * ty + qxz * tx * tz + qyz * ty * tz);

  // --- face normal: dominant eigenvector of Q -----------------------------
  let px = flakes.plate[o3];
  let py = flakes.plate[o3 + 1];
  let pz = flakes.plate[o3 + 2];
  if (!(px * px + py * py + pz * pz > 1e-6)) {
    px = dirs[fbase]; py = dirs[fbase + 1]; pz = dirs[fbase + 2];
  }
  let l1 = 0;
  for (let it = 0; it < PLATE_ITERS; it++) {
    const wx = qxx * px + qxy * py + qxz * pz;
    const wy = qxy * px + qyy * py + qyz * pz;
    const wz = qxz * px + qyz * py + qzz * pz;
    const l = Math.hypot(wx, wy, wz);
    if (l < 1e-20) break;
    px = wx / l; py = wy / l; pz = wz / l;
    l1 = l;
  }
  const l2 = tr - l1 - l3;

  flakes.director[o3] = tx; flakes.director[o3 + 1] = ty; flakes.director[o3 + 2] = tz;
  flakes.plate[o3] = px; flakes.plate[o3 + 1] = py; flakes.plate[o3 + 2] = pz;
  flakes.order[i] = Math.min(1, Math.max(0, 1 - 3 * l3 / (tr || 1)));
  flakes.biax[i] = Math.min(1, Math.max(0, (l1 - l2) / (tr || 1)));
}

// ---------------------------------------------------------------------------
// What the eye sees: the pile averaged over a little patch of nail
// ---------------------------------------------------------------------------

/**
 * Reduce the ensembles for DISPLAY, after averaging each texel's second
 * moment <n n^T> with its eight neighbours.
 *
 * Why: the highlight is sharp, so a texel whose flakes sit a degree or two
 * differently from its neighbour's comes out much brighter or dimmer, and
 * each texel is its own independent sample. A real nail cannot do that - every
 * point the eye resolves averages thousands of flakes over a patch of surface
 * - but texels here stand alone, and the render speckled. Measured on the
 * opposite-corners technique at the live grid: highlight speckle 0.173 raw,
 * 0.062 averaged, while the face-up map itself moves by under 3%. So this
 * takes out speckle without blurring real structure away.
 *
 * Display only: the dynamics, chaining and every measured number keep using
 * the raw per-texel state in `flakes`. Averaging the second moment rather than
 * directions is what makes it legitimate - it is sign-free and is exactly what
 * pooling the flakes of nine texels would give.
 *
 * @returns {{director, order, plate, biax}} shaped like the fields in flakes
 */
export function displayReduce(flakes, grid, particle = 'rod') {
  const n = flakes.count;
  const N = flakes.perTexel;
  const dirs = flakes.dirs;
  const { nu, nv } = grid;

  const Q = new Float64Array(n * 6);
  for (let i = 0; i < n; i++) {
    const o = i * 6;
    const base = i * N * 3;
    for (let f = 0; f < N; f++) {
      const q = base + f * 3;
      const x = dirs[q]; const y = dirs[q + 1]; const z = dirs[q + 2];
      Q[o] += x * x; Q[o + 1] += y * y; Q[o + 2] += z * z;
      Q[o + 3] += x * y; Q[o + 4] += x * z; Q[o + 5] += y * z;
    }
  }

  const director = new Float32Array(n * 3);
  const plate = new Float32Array(n * 3);
  const order = new Float32Array(n);
  const biax = new Float32Array(n);
  const plates = particle === 'flake';
  const S = new Float64Array(6);
  const eg = new Float64Array(12);

  for (let iu = 0; iu < nu; iu++) {
    for (let iv = 0; iv < nv; iv++) {
      const i = iu * nv + iv;
      S.fill(0);
      for (let du = -1; du <= 1; du++) {
        const ju = iu + du;
        if (ju < 0 || ju >= nu) continue;
        for (let dv = -1; dv <= 1; dv++) {
          const jv = iv + dv;
          if (jv < 0 || jv >= nv) continue;
          const o = (ju * nv + jv) * 6;
          for (let k = 0; k < 6; k++) S[k] += Q[o + k];
        }
      }
      const tr = S[0] + S[1] + S[2] || 1;
      for (let k = 0; k < 6; k++) S[k] /= tr;
      eig3(S, eg);
      const [l1, l2, l3] = [eg[0], eg[1], eg[2]];
      const o3 = i * 3;
      if (plates) {
        // As reducePlates: the fibre axis is the direction every face holds
        // (smallest), the plate normal the one they share (largest).
        director[o3] = eg[9]; director[o3 + 1] = eg[10]; director[o3 + 2] = eg[11];
        plate[o3] = eg[3]; plate[o3 + 1] = eg[4]; plate[o3 + 2] = eg[5];
        order[i] = Math.min(1, Math.max(0, 1 - 3 * l3));
        biax[i] = Math.min(1, Math.max(0, l1 - l2));
      } else {
        director[o3] = eg[3]; director[o3 + 1] = eg[4]; director[o3 + 2] = eg[5];
        order[i] = Math.min(1, Math.max(0, (3 * l1 - 1) / 2));
      }
    }
  }
  return { director, order, plate, biax };
}

/**
 * Eigen-decomposition of a symmetric 3x3 [xx, yy, zz, xy, xz, yz] by cyclic
 * Jacobi. No starting guess, so the result cannot depend on last frame.
 * out = [l1, l2, l3, v1(3), v2(3), v3(3)], l1 >= l2 >= l3.
 */
function eig3(s, out) {
  let a00 = s[0]; let a11 = s[1]; let a22 = s[2];
  let a01 = s[3]; let a02 = s[4]; let a12 = s[5];
  // V columns are the eigenvectors.
  let v00 = 1, v01 = 0, v02 = 0, v10 = 0, v11 = 1, v12 = 0, v20 = 0, v21 = 0, v22 = 1;
  for (let sweep = 0; sweep < 10; sweep++) {
    if (Math.abs(a01) + Math.abs(a02) + Math.abs(a12) < 1e-15) break;
    // (0,1)
    if (Math.abs(a01) > 1e-18) {
      const th = 0.5 * Math.atan2(2 * a01, a11 - a00);
      const c = Math.cos(th); const sn = Math.sin(th);
      const n00 = c * c * a00 - 2 * sn * c * a01 + sn * sn * a11;
      const n11 = sn * sn * a00 + 2 * sn * c * a01 + c * c * a11;
      const n02 = c * a02 - sn * a12;
      const n12 = sn * a02 + c * a12;
      a00 = n00; a11 = n11; a01 = 0; a02 = n02; a12 = n12;
      let x; let y;
      x = v00; y = v01; v00 = c * x - sn * y; v01 = sn * x + c * y;
      x = v10; y = v11; v10 = c * x - sn * y; v11 = sn * x + c * y;
      x = v20; y = v21; v20 = c * x - sn * y; v21 = sn * x + c * y;
    }
    // (0,2)
    if (Math.abs(a02) > 1e-18) {
      const th = 0.5 * Math.atan2(2 * a02, a22 - a00);
      const c = Math.cos(th); const sn = Math.sin(th);
      const n00 = c * c * a00 - 2 * sn * c * a02 + sn * sn * a22;
      const n22 = sn * sn * a00 + 2 * sn * c * a02 + c * c * a22;
      const n01 = c * a01 - sn * a12;
      const n12 = sn * a01 + c * a12;
      a00 = n00; a22 = n22; a02 = 0; a01 = n01; a12 = n12;
      let x; let y;
      x = v00; y = v02; v00 = c * x - sn * y; v02 = sn * x + c * y;
      x = v10; y = v12; v10 = c * x - sn * y; v12 = sn * x + c * y;
      x = v20; y = v22; v20 = c * x - sn * y; v22 = sn * x + c * y;
    }
    // (1,2)
    if (Math.abs(a12) > 1e-18) {
      const th = 0.5 * Math.atan2(2 * a12, a22 - a11);
      const c = Math.cos(th); const sn = Math.sin(th);
      const n11 = c * c * a11 - 2 * sn * c * a12 + sn * sn * a22;
      const n22 = sn * sn * a11 + 2 * sn * c * a12 + c * c * a22;
      const n01 = c * a01 - sn * a02;
      const n02 = sn * a01 + c * a02;
      a11 = n11; a22 = n22; a12 = 0; a01 = n01; a02 = n02;
      let x; let y;
      x = v01; y = v02; v01 = c * x - sn * y; v02 = sn * x + c * y;
      x = v11; y = v12; v11 = c * x - sn * y; v12 = sn * x + c * y;
      x = v21; y = v22; v21 = c * x - sn * y; v22 = sn * x + c * y;
    }
  }
  const cols = [
    [a00, v00, v10, v20], [a11, v01, v11, v21], [a22, v02, v12, v22],
  ].sort((p, q) => q[0] - p[0]);
  for (let k = 0; k < 3; k++) {
    out[k] = cols[k][0];
    out[3 + k * 3] = cols[k][1]; out[4 + k * 3] = cols[k][2]; out[5 + k * 3] = cols[k][3];
  }
  return out;
}

// ---------------------------------------------------------------------------
// Transport (optional)
// ---------------------------------------------------------------------------

/**
 * Advect the flake concentration up the field gradient across the nail
 * surface, conservatively.
 *
 * This is the "pulling the glitter" half of the story, and it is off by
 * default because the numbers say it stops mattering almost immediately.
 * Rotation and translation share the same viscosity but scale differently with
 * particle size - k has no a in it, v has a^2 - so at pigment sizes the two
 * timescales are separated by about four orders of magnitude. Flakes finish
 * turning in microseconds and have barely moved a micron in that time; by the
 * time they could have travelled a visible distance, the polish has thickened
 * enough to stop them. Turn it on to see how little it changes.
 *
 * Donor-cell upwind on the (u, v) index lattice with CFL-limited substeps, so
 * total pigment is conserved exactly and nothing leaves the nail.
 */
export function transportFlakes(flakes, grid, gradB2, tangent, polish, dt) {
  const P = { ...DEFAULT_POLISH, ...polish };
  const eta = viscosityAt(P, flakes.t);
  if (!(eta > 0) || !Number.isFinite(eta) || eta >= P.setViscosity) return flakes;

  const { nu, nv } = grid;
  const conc = flakes.conc;

  // Index-space velocities, cells per second.
  const cu = new Float32Array(grid.count);
  const cv = new Float32Array(grid.count);
  let cflMax = 0;
  let driftSum = 0;

  for (let iu = 0; iu < nu; iu++) {
    for (let iv = 0; iv < nv; iv++) {
      const i = iu * nv + iv;
      const g = gradB2[i];
      const speed = driftSpeed(P, eta, g); // mm/s
      driftSum += speed;
      // tangent holds the unit up-gradient direction resolved onto the surface,
      // already expressed in (du, dv) per mm; see surfaceGradient below.
      const a = speed * tangent[i * 2];
      const b = speed * tangent[i * 2 + 1];
      cu[i] = a;
      cv[i] = b;
      const c = Math.abs(a) + Math.abs(b);
      if (c > cflMax) cflMax = c;
    }
  }
  flakes.meanDrift = driftSum / grid.count;

  if (cflMax <= 0) return flakes;
  const sub = Math.min(64, Math.max(1, Math.ceil((cflMax * dt) / 0.4)));
  const h = dt / sub;

  const next = new Float32Array(grid.count);
  for (let s = 0; s < sub; s++) {
    next.set(conc);
    // u-direction fluxes between (iu, iv) and (iu+1, iv)
    for (let iu = 0; iu < nu - 1; iu++) {
      for (let iv = 0; iv < nv; iv++) {
        const i = iu * nv + iv;
        const j = i + nv;
        const vel = 0.5 * (cu[i] + cu[j]);
        const f = h * (vel > 0 ? vel * conc[i] : vel * conc[j]);
        next[i] -= f;
        next[j] += f;
      }
    }
    for (let iu = 0; iu < nu; iu++) {
      for (let iv = 0; iv < nv - 1; iv++) {
        const i = iu * nv + iv;
        const j = i + 1;
        const vel = 0.5 * (cv[i] + cv[j]);
        const f = h * (vel > 0 ? vel * conc[i] : vel * conc[j]);
        next[i] -= f;
        next[j] += f;
      }
    }
    for (let i = 0; i < grid.count; i++) conc[i] = Math.max(0, next[i]);
  }
  return flakes;
}
