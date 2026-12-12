// Techniques: scenes with a TIME axis.
//
// A preset in presets.js is a still life - a tool parked somewhere and a pile
// that has settled under it. A technique is a performance: the tool moves, and
// sometimes gets picked up and put down, while the polish thickens underneath.
// Every one of these is something people describe doing, written down as
// geometry and timing so it can be tried before it is tried on a hand.
//
// ---------------------------------------------------------------------------
// WHY TIMING MATTERS AT ALL, AND WHEN IT DOES NOT
// ---------------------------------------------------------------------------
//
// The alignment time constant (dynamics.js) is
//
//     tau = 6 mu0 eta / (chi B^2)
//
// which in fresh polish under a 100 mT tool comes out at about 0.2 ms. That is
// worth sitting with: for the first minute or two, a magnet held anywhere near
// a nail combs the pile INSTANTLY. Nothing you do slowly can possibly matter,
// and only the final position of the tool leaves a mark. This is why the static
// model works so well, and it is why "hold it there for ten seconds" is folklore
// rather than physics.
//
// Two things break that, and they are different from each other.
//
//   THICKENING. eta climbs exponentially as solvent leaves, so tau climbs with
//   it. Around three minutes in, tau reaches human timescales and the pile
//   starts to LAG the tool. That is the window every moving technique lives in,
//   and it is narrow - a minute later the coat is set and nothing moves at all.
//
//   TAKING THE TOOL AWAY. No field at all means no torque at all, so a pile
//   with every magnet removed stays exactly as it was, indefinitely and at any
//   viscosity. Putting the tool down is a move in its own right.
//
// It is tempting to conclude from the second that multi-step techniques work on
// fresh polish - set a line with the bar, lift it, then touch one corner with a
// small tool and everything out of reach stays put. That is wrong, and the
// simulation is what showed it:
//
//   A MAGNET'S FIELD NEVER REACHES ZERO. It only gets small. In fresh polish
//   the alignment time even at 1 mT is under a second, so a few seconds of a
//   "local" tool re-combs the ENTIRE nail from its far-field tail, and the
//   first half of the pattern is destroyed. Measured: with fresh polish the
//   far end of the nail turns through 75 degrees, MORE than the end the tool is
//   sitting over. At 112 Pa.s it turns through 2.4 degrees, and at 767 Pa.s
//   through 0.3.
//
// So locality is not a property of the tool. It is a property of the polish.
// A small magnet only becomes a local instrument once the coat has thickened
// enough that weak-field regions run out of time before they finish turning.
// Both kinds of technique therefore live in the same tacky window, and the
// window is the thing to learn to feel for.

import { createMagnet } from './magnet.js';
import { POLISH_PRESETS } from './dynamics.js';
import { createNail } from './nail.js';
import { quatFromAxisAngle } from './vec.js';

const standardNail = () => createNail({
  position: [0, 0, 0], transverseCurv: 0.085, longitudinalCurv: 0.018,
});

/** The flat bar end of a cat-eye wand: the tool that makes an ordinary line. */
const barEnd = (opts = {}) => createMagnet({
  type: 'array',
  name: 'wand, bar end',
  size: { nx: 2, ny: 1, cellX: 7, cellY: 26, height: 5, pattern: 'stripe' },
  position: [0, 0, 7],
  ...opts,
});

/**
 * The round end of the wand: a cylinder magnetised along its own axis, so with
 * the wand pointed at the nail ONE pole faces the plate. It carries no seam of
 * its own (it used to be modelled as a small two-pole block, which did).
 * Straight under it the field points into the nail, so the pile there stands
 * on end and goes dark; anything it draws, it draws off to the side.
 */
const roundEnd = (opts = {}) => createMagnet({
  type: 'cylinder',
  name: 'wand, round end',
  size: { radius: 4, height: 4 },
  position: [0, 0, 4],
  ...opts,
});

/**
 * Two big bars either side of the fingertip with their poles ALIGNED, so the
 * gap carries a near-uniform field across the nail. This is the velvet step of
 * the halo technique: one nap, pointing left-right.
 */
const velvetClamp = (opts = {}) => [
  createMagnet({
    type: 'box', name: 'velvet clamp, left', size: { sx: 20, sy: 20, sz: 10 },
    position: [-17, 0, 0], quaternion: quatFromAxisAngle([0, 1, 0], Math.PI / 2),
    ...opts,
  }),
  createMagnet({
    type: 'box', name: 'velvet clamp, right', size: { sx: 20, sy: 20, sz: 10 },
    position: [17, 0, 0], quaternion: quatFromAxisAngle([0, 1, 0], Math.PI / 2),
    ...opts,
  }),
];

/**
 * Two bars laid tip-to-base with LIKE POLES FACING, so the fields oppose and
 * there is an exact null on the axis between them. Local +Z is the
 * magnetisation, so a quarter turn about X aims it along -/+Y: both inward.
 *
 * Authored 4 mm off the plate, and that standoff is the whole instrument - the
 * pair is symmetric, so the null sits at the bars' own height and the ring
 * radius follows it. Both bars carry the same motion, because separating them
 * would drag the null along the nail instead of lifting it clear.
 */
const haloPair = (opts = {}) => [
  createMagnet({
    type: 'box', name: 'halo bar, past the tip', size: { sx: 16, sy: 8, sz: 16 },
    position: [0, 12, 4], quaternion: quatFromAxisAngle([1, 0, 0], Math.PI / 2),
    ...opts,
  }),
  createMagnet({
    type: 'box', name: 'halo bar, over the base', size: { sx: 16, sy: 8, sz: 16 },
    position: [0, -12, 4], quaternion: quatFromAxisAngle([1, 0, 0], -Math.PI / 2),
    ...opts,
  }),
];

export const TECHNIQUES = {
  settle: {
    label: 'Control: hold it still and watch it set',
    duration: 40,
    startTime: 0,
    polish: { ...POLISH_PRESETS.fastLacquer.values },
    note: 'The baseline, and the one to look at first. A wand held still while '
        + 'the polish thickens. Scrub the clock and watch the alignment-order '
        + 'channel: the pile combs, and then at some point it stops responding '
        + 'and the pattern is locked. The readout tells you which regime you '
        + 'are in - a response time of a few milliseconds means anything you do '
        + 'happens instantly, and a few seconds means the pile is lagging you. '
        + 'Everything else here depends on knowing where that boundary is. '
        + 'On this lacquer it comes quickly: the pile still follows a turned '
        + 'tool almost completely at five seconds, about half-way at twelve, '
        + 'and hardly at all by thirty, though the coat does not set until '
        + 'seventy-five.',
    build: () => ({ nail: standardNail(), magnets: [barEnd()] }),
  },

  glassBeadSpin: {
    label: 'Glass bead: spin the horseshoe',
    duration: 8,
    startTime: 0,
    polish: { ...POLISH_PRESETS.fastLacquer.values },
    note: 'Turning the tool on the spot instead of holding it. The field '
        + 'STRENGTH at each point barely changes while its DIRECTION sweeps a '
        + 'full turn, so the flakes are asked to chase something that keeps '
        + 'moving. Because real pigment is polydisperse, they cannot all chase '
        + 'it at the same rate: fast flakes keep up, slow ones lag, and the '
        + 'ensemble fans out in phase. Alignment order collapses and the texel '
        + 'scatters light in every direction instead of mirroring it in one - '
        + 'which is the bead. '
        + 'Measured here: order 1.00 held still against 0.62 spinning, '
        + 'straight after painting, and about the same (0.65-0.70) for any '
        + 'start up to 20 s. There is no waiting for this lacquer to thicken, '
        + 'because to a turning flake it is already thick, and the slower '
        + 'flakes cannot keep up with a turning tool. (On a thin polish the pile re-aligns '
        + 'faster than any hand can turn, and spinning does nothing until the '
        + 'coat has dried for minutes.) '
        + 'You must also LIFT THE TOOL at the end, which is why it is taken '
        + 'away here at 8 s. Stop turning but leave the magnet sitting there '
        + 'and the pile simply re-combs: order is back to 0.99 within two '
        + 'seconds. The polish cannot save it - it does not set for over a '
        + 'minute. Taking the tool away leaves no torque at all, so the '
        + 'scatter freezes exactly where it was.',
    build: () => ({
      nail: standardNail(),
      magnets: [createMagnet({
        type: 'horseshoe',
        name: 'horseshoe, spinning',
        size: { legLength: 16, legWidth: 6, depth: 16, gap: 16, yoke: 6 },
        position: [0, 0, 22],
        quaternion: quatFromAxisAngle([0, 1, 0], Math.PI),
        Br: 1.35,
        active: [0, 8],
        motion: { kind: 'spin', rpm: 90, axis: 'normal' },
      })],
    }),
  },

  glassBeadOrbit: {
    label: 'Glass bead: circle the wand round the nail',
    duration: 10,
    startTime: 16,
    polish: { ...POLISH_PRESETS.fastLacquer.values },
    note: 'The other route people describe: walking the round end of the wand '
        + 'in a circle around the nail rather than turning it on the spot. The '
        + 'mechanism is the same - the field direction at any one point of the '
        + 'plate sweeps round - but the field STRENGTH sweeps too, because the '
        + 'tool is moving toward and away from each point in turn. That makes '
        + 'it messier than spinning and more dependent on keeping the radius '
        + 'even, which matches the usual advice that this one takes practice. '
        + 'The circle has to go ROUND the nail, not over it. The round end is '
        + 'a single pole, so what sweeps at each point is the sideways pull '
        + 'toward it, and that only turns all the way round for points inside '
        + 'the circle. Here it circles 12 mm out, just clear of the nail, 6 mm '
        + 'up. '
        + 'Unlike the spin, this one wants the coat to have started to '
        + 'thicken. Circled straight after painting it leaves order at 0.77; '
        + 'started at 16 s, as here, 0.37, against 0.97 for the same tool held '
        + 'still. A smaller circle at 16 s is weaker: 0.45 at 9 mm, 0.71 at '
        + '6 mm. Leave it later and the bead gets stronger still (0.32 at '
        + '20 s), but by then a mistake is close to permanent. '
        + 'As with the spin, the wand is LIFTED at the end of the take. Left '
        + 'where the circle ends, 12 mm out, it re-combs the bead only slowly: '
        + 'order 0.37 -> 0.41 in two seconds, 0.46 in six. Put down over the '
        + 'middle of the nail instead, it re-combs much more of it: 0.56 in '
        + 'two seconds, 0.67 in six.',
    build: () => ({
      nail: standardNail(),
      magnets: [roundEnd({
        position: [0, 0, 6],
        active: [0, 10],
        motion: { kind: 'orbit', rpm: 60, radius: 12, yaw: true },
      })],
    }),
  },

  sCurve: {
    label: 'S-curve: bar first, then one corner and the other',
    duration: 8,
    startTime: 0,
    polish: { ...POLISH_PRESETS.fastLacquer.values },
    note: 'Done straight after painting, on the fast lacquer, and quickly. '
        + 'The bar end lays a line for a second and a half and is lifted. The '
        + 'round end then goes to the corner by the tip, straight down, for '
        + 'two seconds, is lifted, and goes to the opposite corner by the '
        + 'cuticle for two more. '
        + 'The round end does not bend the bar\'s line. It is a single pole, '
        + 'and on its own it draws an arc of its own around wherever it is '
        + 'held, part of a ring about 7 mm out; the bar\'s line is replaced, '
        + 'not reshaped. The S is two of those arcs: the tip corner\'s in the '
        + 'tip half and the cuticle corner\'s in the cuticle half, crossing in '
        + 'the middle. It comes out softer than a bar-end line, because there '
        + 'is no seam to sharpen it. '
        + 'It only works because the second corner does NOT erase the first. '
        + 'To a turning flake this lacquer is thick, so the strong field right '
        + 'under the tool acts at once while the weak field reaching the far '
        + 'half only gets part-way in two seconds. On the thin polish the '
        + 'model used to assume, the second corner re-combed the whole nail '
        + 'and only its own arc survived. Hold the second corner much longer '
        + 'and that starts to happen here too.',
    build: () => ({
      nail: standardNail(),
      magnets: [
        barEnd({ active: [0, 1.5] }),
        roundEnd({
          name: 'wand, round end, tip corner',
          position: [-4, 5, 5],
          active: [1.8, 3.8],
        }),
        roundEnd({
          name: 'wand, round end, cuticle corner',
          position: [4, -5, 5],
          active: [4.1, 6.1],
        }),
      ],
    }),
  },

  dragonEye: {
    label: 'Dragon eye: a floating slit, pointed at both ends',
    duration: 13,
    startTime: 0,
    polish: { ...POLISH_PRESETS.fastLacquer.values },
    note: 'A cat-eye line that stops short of both ends of the nail and tapers '
        + 'to a point, like a reptile\'s pupil. The bar end is used twice over: '
        + 'first to draw, then to erase. Straight after painting it lays an '
        + 'ordinary lengthwise line for two seconds and is taken away. At six '
        + 'seconds it comes back CROSSWISE, past the tip, with the near edge of '
        + 'the magnet level with the free edge, for two seconds; then the same '
        + 'at the cuticle end. Over the ends of the nail that near pole stands '
        + 'the flakes up and they go dark, so the line is cut off at both ends. '
        + 'THE OVERLAP SETS THE LENGTH. Measured on this 16 mm nail: magnet '
        + 'edge 1 mm short of the nail end, a slit 6-7 mm long; level with it, '
        + 'as here, 4-5; 1 mm over the nail, about 3. Much further over and, '
        + 'with rods, a glow spreads sideways into a T. '
        + 'BEING LATE MAKES IT LONGER, because the coat resists the eraser '
        + 'more and more. Started at 18 s instead of 6, rods keep the line '
        + 'almost end to end and flakes a 7 mm slit. It needs a lacquer that '
        + 'stiffens early: on gel or a slow polish, rods leave a band across '
        + 'the nail instead. '
        + 'The two crosswise holds are 0.5 mm off centre and turned 4 degrees, '
        + 'as a hand would. Dead centre and perfectly square, the field meets '
        + 'the middle of the line at exactly 90 degrees, where a rod feels no '
        + 'torque, and a hairline survives that no hand could leave. '
        + 'Both particle shapes give the slit (switch it under Polish '
        + 'properties), but not the same background: near black with rods, a '
        + 'soft glow with a dark almond round the slit with flakes. Designed '
        + 'in this sandbox, then DONE ON REAL NAILS: the slit came out pointed '
        + 'at both ends. The thumb showed something like the almond, the '
        + 'pinky mostly darkness, and the slit spread a little as the coat '
        + 'dried, which this model does not do.',
    build: () => ({
      nail: standardNail(),
      magnets: [
        barEnd({ name: 'wand, bar end, lengthwise', active: [0, 2] }),
        // The nail ends 8 mm from its middle and the wand is 7 mm from seam
        // to edge, so 15 mm puts its near edge level with the nail's end.
        barEnd({
          name: 'wand, crosswise past the tip',
          position: [0.5, 15, 7],
          quaternion: quatFromAxisAngle([0, 0, 1], (94 * Math.PI) / 180),
          active: [6, 8],
        }),
        barEnd({
          name: 'wand, crosswise at the cuticle',
          position: [0.5, -15, 7],
          quaternion: quatFromAxisAngle([0, 0, 1], (94 * Math.PI) / 180),
          active: [9, 11],
        }),
      ],
    }),
  },

  wideThenTight: {
    label: 'Pull the line tighter as it sets',
    duration: 16,
    startTime: 20,
    polish: { ...POLISH_PRESETS.fastLacquer.values },
    note: 'One tool, brought down toward the nail as the polish thickens. Far '
        + 'off, the pull is wide and the pile barely turns across the plate - a '
        + 'soft velvet. Close in, the seam pinches into a crisp cat-eye line. '
        + 'The idea is that doing it as a MOVE leaves the outer nail combed by '
        + 'the wide field and only the centre re-combed by the tight one. '
        + 'MEASURED, IT BARELY DOES. Compared with simply holding the tool at '
        + 'its final height, the pile at the edges of the nail ends up 0.0 '
        + 'degrees different when started straight after painting, 2.2 at '
        + '16 s and 5.3 at 20 s (as here). The final hold is close and strong, '
        + 'and it re-combs the edges as well as the centre long before the '
        + 'coat is thick enough to stop it. Only started at 32 s do the edges '
        + 'keep something (45 degrees), and about half of that is just the '
        + 'tool arriving later, onto a coat too thick to comb the brushed, '
        + 'flat-lying pile fully upright. '
        + 'ON A REAL NAIL IT DOES SOMETHING THIS MODEL DOES NOT. Held at 5 cm '
        + 'for three seconds and brought in as close as possible at about ten '
        + 'seconds, a user sees a velvet flash beside the line at the right '
        + 'angle, which the tool brought straight in and left does not give. '
        + 'Here, 5 cm is 0.3 mT at the nail and changes nothing, and neither '
        + 'a slower descent nor a yield stress in the polish reproduces the '
        + 'flash. The cause is still open.',
    build: () => ({
      nail: standardNail(),
      magnets: [barEnd({
        position: [0, 0, 7],
        motion: {
          kind: 'waypoints',
          travel: 8,
          stops: [
            { offset: [0, 0, 12], hold: 3 },
            { offset: [0, 0, -1], hold: 5 },
          ],
        },
      })],
    }),
  },

  halo: {
    label: 'Halo: a null lifted off the plate makes a ring',
    duration: 18,
    startTime: 0,
    polish: { ...POLISH_PRESETS.fastLacquer.values },
    unwrapChannel: 'tilt',
    note: 'A RING rather than a line, and the only pattern here that closes on '
        + 'itself. A velvet is laid first, one uniform left-right nap, and then '
        + 'two bars are brought up tip-to-base with LIKE POLES FACING so their '
        + 'fields oppose. Between them is a NULL - not a weak spot, an exact '
        + 'zero, which no single magnet ever has. '
        + 'Near a null the field is a quadrupole, and being divergence-free '
        + 'fixes its shape: the axial gradient is twice the transverse one and '
        + 'opposite in sign. What that buys is a field which is normal to the '
        + 'plate under the null and tips over as you move away from it in any '
        + 'direction, so tilt grows with distance from the axis and its level '
        + 'sets are closed curves. Standing dark core, rim lying flat and '
        + 'mirroring, and a circle in between. The halo IS the tilt level set, '
        + 'which is why it also breathes with viewing angle once it has set: a '
        + 'different specular angle picks a different contour. '
        + 'THE CONTROL IS THE STANDOFF, not the separation and not the '
        + 'strength. The bars ride from 4 mm off the plate to 9 mm over the '
        + 'take, and because the pair is symmetric the null rides with them. '
        + 'The ring opens with it: swept from 1 mm to 12 mm of standoff the rim '
        + 'goes from 2.4 mm to 5.6 mm and then saturates, while mean order only '
        + 'falls 0.98 -> 0.78. So lifting grows the halo almost for free, which '
        + 'is the opposite of the single-magnet case where height is paid for in '
        + 'field strength cubed. Press down and it shrinks. That is the whole of '
        + 'bigger-and-smaller. '
        + 'The ring is 1.2 times longer along the nail than across it. Two '
        + 'effects nearly cancel to get that close to round: the quadrupole is '
        + 'stretched 2:1 ACROSS the nail by the factor above, and the nail\'s '
        + 'own arch - transverse curvature five times the longitudinal - '
        + 'stretches the pattern back ALONG it, because tilt is read against the '
        + 'local normal. Neither is round on its own. Turning the same pair to '
        + 'point through the plate instead gives 1.5, so the arrangement people '
        + 'describe is the rounder one, and not by accident. '
        + 'DO NOT LET THE NULL TOUCH THE PLATE. Coming down, the ring does not '
        + 'just shrink, it flattens: 1.20 at 6 mm of standoff, 0.94 at 3 mm - '
        + 'the roundest it ever gets - and 0.37 at 1 mm, by which point it is a '
        + 'slot nearly three times wider across the nail than it is long. At 0 '
        + 'it degenerates completely, the whole plate lying flat around a single '
        + 'dark point: that is the cusp preset, and it is not a halo. The '
        + 'roundest setting is also just inside the finger, so the bottom of the '
        + 'usable window is set by a hand rather than by physics. '
        + 'THE VELVET IS ERASED, and this is the honest part. It is laid here '
        + 'because that is how the technique is described, and the uniform nap '
        + 'is worth seeing - but the pair that follows re-combs every texel at '
        + 'every workable point on the drying curve. Its field is over a hundred '
        + 'millitesla where the order threshold is twelve. Weaken it until some '
        + 'velvet survives and the whole nail survives instead; there is no '
        + 'setting that keeps a disc and combs the rest. So unlike the S-curve '
        + 'or the bead, this technique does not use the drying window. Start '
        + 'it anywhere in the first five seconds and the result is identical; '
        + 'the halo is geometry, not timing. Later, the coat starts to resist '
        + 'the pair and the result drifts (mean tilt 40 degrees up to 5 s, 42 '
        + 'at 10 s, 44 at 20 s).',
    build: () => ({
      nail: standardNail(),
      magnets: [
        ...velvetClamp({ active: [0, 3] }),
        ...haloPair({
          active: [3, Infinity],
          motion: {
            kind: 'waypoints',
            travel: 7,
            stops: [
              { offset: [0, 0, 0], hold: 2 },
              { offset: [0, 0, 5], hold: 4 },
            ],
          },
        }),
      ],
    }),
  },

  switchBead: {
    label: 'Bead by switching: bar at 0°, then 90°, three times',
    duration: 12,
    startTime: 0,
    polish: { kind: 'gel', particle: 'flake' },
    note: 'The one technique where the SHAPE of the flake decides the result. '
        + 'The bar is held for two seconds, turned a quarter turn about the '
        + 'nail normal, held again, and so on for three cycles. A rod can only '
        + 'point along the field, so every hold re-combs it completely and you '
        + 'get the line of whichever bar came last. A platelet only has to put '
        + 'the field somewhere in its FACE, so each hold leaves the face '
        + 'holding onto the previous direction as well: the normals converge on '
        + 'B0 x B90 and the pile lies flat and parallel only where the two '
        + 'seams cross. That is a compact bright bead instead of a line. '
        + 'Switch the particle shape under Polish properties to rod and run it '
        + 'again to see the band. Ported from the CSCI 596 platelet spike, '
        + 'which found the same thing with RK4 on the same fields. Gel, '
        + 'because nothing here depends on lag - each hold finishes long '
        + 'before the switch, and the bead is geometry, not timing.',
    unwrapChannel: 'face-up',
    build: () => ({
      nail: standardNail(),
      magnets: [0, 1, 2, 3, 4, 5].map((k) => barEnd({
        name: `wand, bar end, ${k % 2 ? '90°' : '0°'} hold ${Math.floor(k / 2) + 1}`,
        quaternion: quatFromAxisAngle([0, 0, 1], (k % 2) * Math.PI / 2),
        active: [2 * k, 2 * k + 2],
      })),
    }),
  },

  opposingCorners: {
    label: 'Round end on opposite corners, alternated (flakes)',
    duration: 18,
    startTime: 0,
    polish: { kind: 'gel', particle: 'flake' },
    unwrapChannel: 'tilt',
    note: 'How the soft diagonal gradient on duochrome nails is usually made: '
        + 'the round end at one corner, then the opposite one, said to "push '
        + 'the particles to the centre" and to give a hybrid of cat eye and '
        + 'velvet. Nothing is pushed; this is the flake shape at work. A rod '
        + 'only remembers the last field, so with rods the second corner '
        + 're-combs nearly the whole nail into one flat sheet, broken only '
        + 'under the corner the tool was last held over (switch '
        + 'particle shape to rod to see it). A platelet only has to hold the '
        + 'field in its face, so alternating the corners leaves each face '
        + 'holding both directions, the same mechanism as the 0/90 bead. '
        + 'What you see is a soft band of sheen through the middle, running '
        + 'ACROSS the line between the two corners, with the corners themselves '
        + 'dark: straight under a single pole the pile stands on end. '
        + 'The tilt is what makes the band. Pointing straight down, the round '
        + 'end only lights the two corners it was not held over and the middle '
        + 'stays dark; tilted toward the centre, the sideways pull reaches the '
        + 'middle and the band forms. Measured as band brightness under an '
        + 'overhead light (top quarter of the texels along the band, 1 = '
        + 'full highlight): 0.03 straight down, 0.14 at 5 degrees, 0.60 at 10, '
        + '0.83 at 15, 0.60 at 20, 0.10 at 30 as the whole nail dims. '
        + 'Held 6 mm above each corner, tilted 15 degrees, 3 s a time.',
    build: () => ({
      nail: standardNail(),
      magnets: [0, 1, 2, 3, 4, 5].map((k) => {
        const position = k % 2 ? [4, -5, 6] : [-4, 5, 6];
        // Tilt the tool's axis 15 degrees toward the nail centre: about the
        // horizontal axis z x d, where d points from the corner to the centre.
        const l = Math.hypot(position[0], position[1]);
        const dx = -position[0] / l;
        const dy = -position[1] / l;
        return roundEnd({
          name: `wand, round end, ${k % 2 ? 'opposite' : 'first'} corner ${Math.floor(k / 2) + 1}`,
          position,
          quaternion: quatFromAxisAngle([-dy, dx, 0], (15 * Math.PI) / 180),
          active: [3 * k, 3 * k + 3],
        });
      }),
    }),
  },

  gelNoRush: {
    label: 'Gel: the same move with no clock running',
    duration: 20,
    startTime: 0,
    polish: { kind: 'gel' },
    note: 'The S-curve again, on gel instead of lacquer. Gel does not dry - its '
        + 'viscosity sits where it started until it goes under the lamp - so '
        + 'the working window is however long you want it to be, and the '
        + 'response stays fast throughout. That is the real difference between '
        + 'the two, and it cuts both ways: gel will not punish you for being '
        + 'slow, but it also will not give you any of the effects that depend '
        + 'on the pile lagging the tool. Spin a horseshoe over uncured gel and '
        + 'you get no bead at all, and a small tool is never local, so the '
        + 'S-curve does not come out either - the second corner simply combs '
        + 'over the first. Press CURE to freeze it.',
    build: () => ({
      nail: standardNail(),
      magnets: [
        barEnd({ active: [0, 3] }),
        roundEnd({
          name: 'wand, round end, tip corner',
          position: [-4, 5, 5],
          active: [3.3, 6.3],
        }),
        roundEnd({
          name: 'wand, round end, cuticle corner',
          position: [4, -5, 5],
          active: [6.6, 9.6],
        }),
      ],
    }),
  },
};

export const TECHNIQUE_KEYS = Object.keys(TECHNIQUES);
