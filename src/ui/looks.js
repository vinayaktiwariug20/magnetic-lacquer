// Named looks: everything under Appearance at once.
//
// These are colour and finish, not physics. Picking one changes how the pile
// is DRAWN and nothing about where it points, so a look can be swapped
// mid-technique without restarting anything.
//
// A look may also carry `lighting`: the main light's size and any fixed
// lights, for looks that only read right under a particular setup (a duochrome
// needs a big soft source to show both colours). Looks without it leave the
// lights alone.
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
  shiftAngle: 50,       // degrees of tilt at which the shift is complete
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
      sparkle: 1.2,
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
      // Wide: the line stays green across its width, and magenta shows where
      // the nail itself curves away from the eye (the side wall seen at a
      // slant), which is where photos of this kind of polish put it. A narrow
      // angle split the line itself into two colours, which they do not show.
      shiftAngle: 45,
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
      // Fewer, larger glints: at 14 per mm they read as pixel noise in
      // renders, against the fine but distinct grain of real swatches.
      sparkleDensity: 7,
    },
    // From the best render in the session that tuned it: a softbox for the
    // main light, and a soft fill behind and to the side that the tilted
    // flakes on the rims reflect, which is where the magenta comes from.
    lighting: {
      main: { size: 63 },
      extra: [
        { azimuth: -2.09, height: 40, distance: 50, intensity: 0.8, color: '#ffffff', size: 30 },
      ],
    },
  },
  indigoBluePurple: {
    label: 'Indigo jelly, blue-to-purple duochrome',
    // Deep indigo base packed with fine glitter; the line is blue on the side
    // whose flakes face the eye and purple on the side tilted away, equally
    // bright. Seen at a slant that is a side-to-side split, as in the photos.
    values: {
      baseColor: '#2a1c70',
      flakeColor: '#1c1450',
      sheenColor: '#4f6bff',
      shiftColor: '#b83cff',
      shift: 1,
      shiftAngle: 20,
      sheenExp: 12,
      sheenGain: 1.2,
      coverage: 0.85,
      ambient: 0.12,
      clearcoat: 0.7,
      roughness: 0.06,
      glitter: 0.3,
      envRefl: 1.1,
      sparkle: 1.3,
      sparkleDensity: 10,
      sparkleSpread: 0.45,
      jelly: 0.3,
    },
    lighting: {
      main: { size: 63 },
      extra: [
        { azimuth: -2.09, height: 40, distance: 50, intensity: 1, color: '#ffffff', size: 30 },
      ],
    },
  },
  indigoSunlight: {
    label: 'Indigo cat eye in sunlight (matched to photos)',
    // The indigo duochrome, but lit by the SUN rather than a softbox: one
    // small, hard source and no big fill. That, not the field, is what makes
    // a line in an outdoor photo thin and crisp - a broad source smears every
    // flake's highlight over a wide band. Matched by eye against three photos
    // of a lightning-wand nail taken outdoors: near-black navy base, a
    // blue-violet line, white sparkle, very little pink.
    values: {
      baseColor: '#16113f',
      flakeColor: '#120d38',
      sheenColor: '#6f7fff',
      shiftColor: '#9a5cff',
      shift: 0.45,
      shiftAngle: 20,
      sheenExp: 26,
      sheenGain: 1.7,
      coverage: 0.85,
      ambient: 0.12,
      clearcoat: 0.7,
      roughness: 0.06,
      glitter: 0.3,
      envRefl: 0.3,
      sparkle: 1.6,
      sparkleDensity: 10,
      sparkleSpread: 0.45,
      jelly: 0.2,
    },
    lighting: {
      main: { size: 0, intensity: 1.5 },
      extra: [],
    },
  },
  indigoShade: {
    label: 'Indigo cat eye in shade (matched to photos)',
    // The same polish as indigoSunlight, out of the sun: lit by open sky, one
    // big soft source and no hard one. The line widens and softens and the
    // purple half of the duochrome shows more - because a broad source lets
    // flakes over a wider range of tilts send light to the eye, not because
    // anything on the nail changed. Matched by eye against shade photos of
    // the same lightning-wand nail.
    values: {
      baseColor: '#16113f',
      flakeColor: '#120d38',
      sheenColor: '#6f7fff',
      shiftColor: '#9a5cff',
      shift: 0.75,
      shiftAngle: 20,
      sheenExp: 18,
      sheenGain: 1.7,
      coverage: 0.85,
      ambient: 0.12,
      clearcoat: 0.7,
      roughness: 0.06,
      glitter: 0.3,
      envRefl: 0.3,
      sparkle: 1.6,
      sparkleDensity: 10,
      sparkleSpread: 0.45,
      jelly: 0.2,
    },
    lighting: {
      main: { size: 60, intensity: 1.6 },
      extra: [],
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
      sparkle: 1.5,
      sparkleDensity: 18,
    },
  },
};

export const LOOK_PRESET_KEYS = Object.keys(LOOK_PRESETS);

/** A full look: the defaults with a preset's values on top. */
export function lookFor(key) {
  return { ...DEFAULT_LOOK, ...(LOOK_PRESETS[key]?.values ?? {}) };
}
