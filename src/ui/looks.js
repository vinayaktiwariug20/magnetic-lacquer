// Named looks: everything under Appearance at once.
//
// These are colour and finish, not physics. Picking one changes how the pile
// is DRAWN and nothing about where it points, so a look can be swapped
// mid-technique without restarting anything.
//
// `stock` is the app's own default and the one every README screenshot was
// taken with; it leaves the room reflection off, because a smooth sky over
// every ordered texel washes a crisp line out into a band. The others were tuned
// against photographs of real bottles, by eye: treat them as starting points.

export const DEFAULT_LOOK = {
  baseColor: '#121a2e',
  sheenColor: '#bfd4ff',
  flakeColor: '#2a3550',
  sheenExp: 42,
  sheenGain: 1.5,
  coverPow: 2.2,
  coverage: 0.95,
  ambient: 0.10,
  clearcoat: 0.35,
  roughness: 0.16,
  glitter: 0.22,
  // Colour shift (duochrome): the sheen at grazing incidence, and how far
  // toward it the sheen goes. 0 = a single-colour pigment.
  shiftColor: '#ff6fb5',
  shift: 0,
  // How strongly the aligned pile mirrors the room, not just the lamp.
  envRefl: 0,
  // Individual glints from single flakes. 0 = off.
  sparkle: 0,
  sparkleDensity: 14,   // cells per mm; real pigment is 10-60 um
  sparkleSpread: 0.25,  // how far a flake strays from the pile, radians-ish
  // Translucent tinted base: deeper and more saturated where the eye looks
  // through more of it, i.e. toward the edges. 0 = opaque paint.
  jelly: 0,
};

export const LOOK_PRESETS = {
  stock: {
    label: 'Stock blue-grey',
    values: {},
  },
  plumGold: {
    label: 'Plum jelly, gold-to-violet shift',
    // Gold line, violet flanks, sparkle throughout, over a wine-coloured jelly
    // that stays rich where the pile stands up and lets the base show.
    values: {
      // Chosen for what survives the ACES tone curve AND the jelly: a jelly
      // absorbs its weaker channel fastest at a slant, so a plum short on blue
      // drifts to crimson off-axis. These stay plum, near (114, 0, 99) on
      // screen at 50 degrees and (125, 5, 111) face on.
      baseColor: '#b0349c',
      flakeColor: '#781c74',
      sheenColor: '#ffd060',
      shiftColor: '#b13cff',
      shift: 0.8,
      sheenExp: 22,
      sheenGain: 1.1,
      coverage: 0.7,
      ambient: 0.28,
      clearcoat: 0.6,
      roughness: 0.08,
      glitter: 0.35,
      envRefl: 0.9,
      sparkle: 1.4,
      sparkleSpread: 0.55,
      jelly: 0.3,
    },
  },
  blackGreenMagenta: {
    label: 'Black base, green-to-magenta duochrome',
    // Opaque black under a shifting pigment: teal-green where the flakes face
    // the eye (the core of the line), magenta where they tilt away (its rims).
    values: {
      baseColor: '#050507',
      flakeColor: '#0b0d12',
      sheenColor: '#20e0b0',
      shiftColor: '#e030d0',
      shift: 1,
      // A broad bloom, not a stripe: the photos show the line filling much of
      // the nail.
      sheenExp: 10,
      sheenGain: 1.1,
      coverage: 0.9,
      clearcoat: 0.6,
      roughness: 0.07,
      glitter: 0.25,
      // Product photos are lit by big soft sources; tilted flakes on the flanks
      // only show their shifted colour if the room gives them something to
      // reflect.
      envRefl: 1.3,
      sparkle: 1,
    },
  },
  galaxy: {
    label: 'Black galaxy, blue-to-pink shift',
    values: {
      baseColor: '#050507',
      flakeColor: '#10131f',
      sheenColor: '#7fb2ff',
      shiftColor: '#ff6fd0',
      shift: 0.6,
      sheenGain: 1.4,
      clearcoat: 0.5,
      roughness: 0.1,
      glitter: 0.3,
      sparkle: 1.2,
      sparkleDensity: 18,
    },
  },
};

export const LOOK_PRESET_KEYS = Object.keys(LOOK_PRESETS);

/** A full look: the defaults with a preset's values on top. */
export function lookFor(key) {
  return { ...DEFAULT_LOOK, ...(LOOK_PRESETS[key]?.values ?? {}) };
}
