// A swatch tray: one polish under the four treatments a nail-art swatch row
// shows, left to right - unmagnetised, line, velvet, glass bead.
//
// Real swatch trays are the cleanest reference there is for this simulator:
// one bottle, four nails, the same light. They test whether the RELATIONS
// between treatments hold, not whether one scene happens to match one photo.
// Read off a tray, those relations are:
//
//   unmagnetised  brushed flat, so evenly covered with a soft sheen that
//                 follows the curve of the nail
//   line          mostly dark base, one bright stroke
//   velvet        evenly covered again, the sheen spread wide and soft
//   glass bead    a soft bright patch fading to dark
//
// Each column is that scene as the app already defines it (its own nail and
// tools), so the tray shows the scenes, not a re-staging of them. The colours
// and lights are whatever the view is set to; only the piles come from here.

import { buildNailGrid } from './nail.js';
import { buildFaces } from './field.js';
import { computeFinish, sampleGrid } from './finish.js';
import { createFlakes, stepFlakes, displayReduce } from './dynamics.js';
import { posedMagnets } from './motion.js';
import { PRESETS } from './presets.js';
import { TECHNIQUES } from './techniques.js';

export const SWATCH_COLUMNS = [
  {
    key: 'unmagnetized',
    label: 'Unmagnetised',
    note: 'Brushed and never near a magnet: the brush lays the flakes flat.',
  },
  { key: 'line', label: 'Line', preset: 'catEye' },
  { key: 'velvet', label: 'Velvet', preset: 'velvet' },
  { key: 'glassBead', label: 'Glass bead', technique: 'glassBeadSpin' },
];

/**
 * Compute the pile for every column.
 *
 * @param {object} opts
 * @param {number} opts.resU, opts.resV  grid per nail
 * @param {object} opts.finish           finish params (concentration etc.)
 * @param {number} opts.perTexel         ensemble size for the dynamic columns.
 *   64 by default, not the live view's 16: under a spun tool each flake
 *   slips whole turns and ends at an effectively random angle, so 16 per
 *   texel leave the order noisy and the bead blotchy. Measured blotchiness
 *   (displayed order against its 7x7 mean): 0.0245 at 16, 0.0091 at 64,
 *   0.0053 at 256, with the mean order unchanged (0.575 / 0.570 / 0.569).
 * @returns {{key, label, nail, grid, finish}[]}
 */
export function swatchPiles(opts = {}) {
  const res = { resU: opts.resU ?? 64, resV: opts.resV ?? 44 };
  const perTexel = opts.perTexel ?? 64;
  const finishParams = opts.finish ?? {};

  return SWATCH_COLUMNS.map((col) => {
    if (col.preset) {
      // Held still: the steady state, which the dynamics converges to.
      const { nail, magnets } = PRESETS[col.preset].build();
      const grid = buildNailGrid({ ...nail, ...res });
      const finish = computeFinish(grid, buildFaces(magnets), finishParams);
      return { key: col.key, label: col.label, nail, grid, finish };
    }

    if (col.technique) {
      const T = TECHNIQUES[col.technique];
      const { nail, magnets } = T.build();
      const grid = buildNailGrid({ ...nail, ...res });
      const flakes = createFlakes(grid, { perTexel });
      const polish = T.polish ?? {};
      const dt = 0.05;
      for (let s = 0; s < Math.round(T.duration / dt); s++) {
        const t = s * dt;
        const field = sampleGrid(grid, buildFaces(posedMagnets(magnets, nail, t)));
        flakes.t = (T.startTime ?? 0) + t;
        stepFlakes(flakes, grid, field.B, field.bmag, polish, dt);
      }
      return {
        key: col.key, label: col.label, nail, grid,
        finish: pileFinish(grid, flakes, polish.particle, finishParams),
      };
    }

    // Unmagnetised: the line's own nail, brushed, no field at all.
    const { nail } = PRESETS.catEye.build();
    const grid = buildNailGrid({ ...nail, ...res });
    const flakes = createFlakes(grid, { perTexel });
    const polish = { kind: 'gel', particle: 'flake', brushed: true };
    const zero = new Float32Array(grid.count * 3);
    const zmag = new Float32Array(grid.count);
    stepFlakes(flakes, grid, zero, zmag, polish, 0.05);
    return {
      key: col.key, label: col.label, nail, grid,
      finish: pileFinish(grid, flakes, 'flake', finishParams),
    };
  });
}

/** A live pile, reduced the way the view shades it. */
function pileFinish(grid, flakes, particle = 'rod', finishParams = {}) {
  const d = displayReduce(flakes, grid, particle);
  const params = { ...finishParams, director: d.director, order: d.order };
  if (particle === 'flake') { params.plate = d.plate; params.biax = d.biax; }
  return computeFinish(grid, buildFaces([]), params);
}
