// The nail shader: an anisotropic fibre BRDF driven entirely by the computed
// field.
//
// Each texel carries the chain direction (unit B), the tilt of that chain from
// the surface normal, the local particle concentration and the alignment order.
// The specular lobe is Kajiya-Kay, whose tangent IS the chain direction, so
// every visual behaviour below is a consequence of the physics rather than a
// hand-authored effect:
//
//  * Standing pile, viewed head on. The fibre points at you, so angle(T,V) ~ 0
//    and the Kajiya-Kay condition angle(T,L) + angle(T,V) = pi cannot be met
//    for any light above the horizon. No sheen - you see between the fibres,
//    down to the base coat.
//  * The same pile at a grazing view with the light grazing from the far side.
//    Now both angles approach 90 degrees, their sum reaches pi, and the sheen
//    switches on. That is the reverse-velvet flare.
//  * Fibres whose lean changes across the nail behave as a curved mirror array.
//    If the lean opens outward the array is convex and the sheen tracks the
//    light; if it closes inward the array is concave and the sheen
//    counter-tracks. Nothing in the shader encodes this - it falls out of where
//    the reflection condition is satisfied across a varying tangent field.
//
// Flake mode (polish.particle = 'flake') adds a second lobe. A pile of plates
// whose normals are spread round a ring reflects exactly like a fibre along
// the ring's axis, so Kajiya-Kay still applies. Once the normals collapse onto
// one direction (switched fields) the pile is a mirror instead, with lobe
// pow(|P.H|, 4 * sheenExp): cos(d/2)^4 ~ cos(d), so both lobes have the same
// angular width. aBiax blends the two; it is 0 everywhere for rods.
//
// Real plates in a texel are never exactly parallel, and the spread is known:
// with order ~1, the mean squared tilt of the normals about the shared one is
// (1 - biax) / 2. Convolving the lobe with that spread widens it, so a
// half-agreed pile gives a soft glow and only a fully agreed one a pinpoint.
// Plates also mirror the ROOM, not just the lamp, so they pick up a soft
// environment reflection; without it a flat mirror pile reads as black from
// everywhere except the one angle that catches the light.
//
// COLOUR SHIFT (duochrome / multichrome). Interference pigment is a thin film
// on each flake, and the colour it reflects depends on the angle of incidence
// on the flake face: the reflected band moves to shorter wavelengths as the
// light comes in more obliquely. What matters is the face of the flakes that
// actually send light to the eye, and for any reflection reaching V the
// incidence equals the angle between V and that face's normal. A fibre-like
// pile (plates fanned round T) offers faces down to cos = sinTV; agreed
// plates offer |V.P|; a glint, its own normal. That angle CHANGES ACROSS A
// LINE: flakes in the middle lie flat and face the eye (face-on colour), and
// they tilt progressively toward both edges (shifted colour), which is the
// green-core, magenta-rim look of a real duochrome cat eye. An earlier version
// used L.H, which is nearly the same everywhere on the nail and so could only
// tint the whole line one colour.
//
// SPARKLE. The smooth lobes above are the pile on average. A real coat also
// shows single flakes near the surface as pinpoint glints, each tilted a
// little differently from its neighbours. The surface is cut into cells of
// roughly pigment size; a fixed fraction hold a glint flake whose normal is a
// member of the pile (in the ring around the fibre axis, or the shared plate
// normal once plates agree, or anything at all where the pile is disordered)
// jittered by uSparkleSpread. Fixed per cell, so glints stay put on the nail
// and flash as the light moves, and they cluster on the line because that is
// where the pile can send light to the eye. Faded out once a cell is smaller
// than a pixel, where it would only alias.
//
// JELLY. A translucent tinted base is a filter, not a paint: light crosses
// it, and the eye looks through more of it at a slant. Raising the base
// colour (a transmittance below 1) to the path length 1 / (N.V) darkens and
// saturates it toward the edges, which is the depth a jelly polish has.

import * as THREE from 'three';

// Lights the nail shader can take at once. Light 0 is the main, scripted one;
// the rest are fixed sources the user places (a softbox, a window, a lamp).
export const MAX_LIGHTS = 4;

export const CHANNELS = ['shaded', '|B|', 'tilt', 'concentration', 'order', 'chain', 'biaxial', 'face-up'];

const vert = /* glsl */`
attribute vec3 aChain;
attribute float aTilt;
attribute float aConc;
attribute float aOrder;
attribute float aBnorm;
attribute vec3 aPlateDiag;
attribute vec3 aPlateOff;
attribute vec3 aChainDiag;
attribute vec3 aChainOff;
attribute float aBiax;

varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vChain;
varying float vTilt;
varying float vConc;
varying float vOrder;
varying float vBnorm;
varying vec3 vPlateDiag;
varying vec3 vPlateOff;
varying float vBiax;
varying vec3 vChainDiag;
varying vec3 vChainOff;

void main() {
  // The nail geometry is authored directly in world millimetres and the mesh
  // is left at identity, so no normal matrix juggling is needed.
  vWorld = position;
  vNormal = normal;
  vChain = aChain;
  vTilt = aTilt;
  vConc = aConc;
  vOrder = aOrder;
  vBnorm = aBnorm;
  vPlateDiag = aPlateDiag;
  vPlateOff = aPlateOff;
  vChainDiag = aChainDiag;
  vChainOff = aChainOff;
  vBiax = aBiax;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const frag = /* glsl */`
uniform vec3 uLightPos[4];
uniform vec3 uLightColor[4];
uniform float uLightIntensity[4];
uniform float uLightSize[4];
uniform int uLightCount;
uniform vec3 uBaseColor;
uniform vec3 uSheenColor;
uniform vec3 uFlakeColor;
uniform float uSheenExp;
uniform float uSheenGain;
uniform float uCoverPow;
uniform float uCoverage;
uniform float uConcStrength;
uniform float uAmbient;
uniform float uClearcoat;
uniform float uRoughness;
uniform float uGlitter;
uniform vec3 uShiftColor;
uniform float uShift;
uniform float uShiftEnd;
uniform float uEnvRefl;
uniform float uSparkle;
uniform float uSparkleDensity;
uniform float uSparkleSpread;
uniform float uJelly;
uniform int uChannel;

varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vChain;
varying float vTilt;
varying float vConc;
varying float vOrder;
varying float vBnorm;
varying vec3 vPlateDiag;
varying vec3 vPlateOff;
varying float vBiax;
varying vec3 vChainDiag;
varying vec3 vChainOff;

// Perceptual ramp for the data channels.
vec3 ramp(float t) {
  t = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.05, 0.03, 0.20);
  vec3 c1 = vec3(0.13, 0.42, 0.66);
  vec3 c2 = vec3(0.20, 0.72, 0.55);
  vec3 c3 = vec3(0.85, 0.85, 0.22);
  vec3 c4 = vec3(0.99, 0.99, 0.85);
  if (t < 0.25) return mix(c0, c1, t / 0.25);
  if (t < 0.50) return mix(c1, c2, (t - 0.25) / 0.25);
  if (t < 0.75) return mix(c2, c3, (t - 0.50) / 0.25);
  return mix(c3, c4, (t - 0.75) / 0.25);
}

// Sheen colour for a reflection whose incidence on the flake face has cosine
// cosInc: the face-on colour near normal incidence, the shifted one grazing.
vec3 shiftTint(float cosInc) {
  // uShiftEnd = 1 - cos(the angle at which the shift is complete). Wide (50
  // degrees) and the second colour only appears where the flakes are tilted
  // so far that they barely reflect toward the eye: dim rims. A real
  // duochrome shifts within ~20 degrees, so BOTH colours sit inside the bright
  // part of the line, equally lit.
  float t = uShift * smoothstep(0.0, uShiftEnd, 1.0 - clamp(cosInc, 0.0, 1.0));
  return mix(uSheenColor, uShiftColor, t);
}

// What the room looks like in direction R: a soft sky overhead, a dim floor.
// World +Z is up (the nail faces it).
vec3 envAt(vec3 R) {
  return mix(vec3(0.03, 0.03, 0.035), vec3(0.35, 0.45, 0.62), smoothstep(-0.2, 0.8, R.z));
}

// Three uniforms in [0,1) from a cell index (Dave Hoskins' hash without sine).
vec3 hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  if (dot(N, V) < 0.0) N = -N;           // the nail is drawn double sided

  // The fibre axis has no head or tail, and where it lies in the surface the
  // per-texel sign flips between neighbours. Interpolating T itself then
  // averages +T with -T to roughly zero between vertices and draws a dark,
  // texel-stepped crack right down the middle of the line. Interpolate the
  // sign-free T T^T instead and take its dominant eigenvector here (two power
  // steps from the column with the biggest diagonal are plenty, because it
  // is near rank one wherever the pile is aligned).
  vec3 tc0 = vec3(vChainDiag.x, vChainOff.x, vChainOff.y);
  vec3 tc1 = vec3(vChainOff.x, vChainDiag.y, vChainOff.z);
  vec3 tc2 = vec3(vChainOff.y, vChainOff.z, vChainDiag.z);
  vec3 tt = vChainDiag.x > vChainDiag.y
    ? (vChainDiag.x > vChainDiag.z ? tc0 : tc2)
    : (vChainDiag.y > vChainDiag.z ? tc1 : tc2);
  tt = vec3(dot(tc0, tt), dot(tc1, tt), dot(tc2, tt));
  tt = vec3(dot(tc0, tt), dot(tc1, tt), dot(tc2, tt));
  vec3 T = length(tt) > 1e-8 ? normalize(tt) : normalize(vChain + vec3(1e-6));
  // Where neighbouring texels' fibres disagree sharply (a defect in a
  // scattered pile, as under a spun tool), the interpolated T T^T is no longer
  // rank one and its dominant axis swings across the triangle in one step,
  // drawing a texel-stepped edge. How much of T T^T lies along T says how far
  // the corners agree: 1 when they do, 1/2 for two fibres at right angles. Take
  // that out of the order, so a defect dims smoothly instead of stepping.
  // Only for the fibre part: a flat, agreed plate has no defined fibre axis
  // at all, and its mirror must not dim for that.
  float tCoh = clamp(2.0 * dot(T, vec3(dot(tc0, T), dot(tc1, T), dot(tc2, T))) - 1.0, 0.0, 1.0);
  float ord = vOrder * mix(tCoh, 1.0, clamp(vBiax, 0.0, 1.0));

  // --- Everything that depends on the eye but not on any light -------------
  float cosTV = dot(T, V);
  float sinTV = sqrt(max(0.0, 1.0 - cosTV * cosTV));
  // The plate normal has no front or back either, and where a plate stands
  // edge-on its outward-oriented sign flips between neighbours: interpolating
  // it drew short texel-aligned ticks. Same cure as T: interpolate P P^T.
  vec3 pc0 = vec3(vPlateDiag.x, vPlateOff.x, vPlateOff.y);
  vec3 pc1 = vec3(vPlateOff.x, vPlateDiag.y, vPlateOff.z);
  vec3 pc2 = vec3(vPlateOff.y, vPlateOff.z, vPlateDiag.z);
  vec3 pp = vPlateDiag.x > vPlateDiag.y
    ? (vPlateDiag.x > vPlateDiag.z ? pc0 : pc2)
    : (vPlateDiag.y > vPlateDiag.z ? pc1 : pc2);
  pp = vec3(dot(pc0, pp), dot(pc1, pp), dot(pc2, pp));
  pp = vec3(dot(pc0, pp), dot(pc1, pp), dot(pc2, pp));
  vec3 Pn = length(pp) > 1e-8 ? normalize(pp) : N;
  float plateSpread = 0.5 * (1.0 - vBiax);
  vec3 sheenTint = mix(shiftTint(sinTV), shiftTint(abs(dot(V, Pn))), vBiax);

  // How much of the base coat the pile hides. Looking down the fibre axis you
  // see past the pile; side on it closes up. Plates hide it in proportion to
  // how face-on they are to the eye.
  float aim = abs(cosTV);
  float fibreCover = 1.0 - pow(aim, uCoverPow);
  float plateCover = abs(dot(Pn, V));
  float cover = clamp(mix(fibreCover, plateCover, vBiax) * uCoverage * ord, 0.0, 1.0);

  // Concentration modulates albedo, so bunching reads as a bright line.
  float cg = mix(1.0 - uConcStrength, 1.0 + uConcStrength, vConc);

  float viewPath = 1.0 / max(dot(N, V), 0.15);
  vec3 jellyTint = pow(max(uBaseColor, vec3(1e-4)), vec3(mix(1.0, viewPath, uJelly)));

  // Sparkle: which flake sits in this cell, and whether it is resolvable.
  vec3 cell = floor(vWorld * uSparkleDensity);
  vec3 h1 = hash3(cell);
  vec3 h2 = hash3(cell + 17.31);
  vec3 rnd = normalize(h1 * 2.0 - 1.0 + vec3(1e-4));
  vec3 ringN = normalize(cross(T, rnd) + vec3(1e-5));
  vec3 gN = normalize(mix(ringN, Pn, vBiax));
  gN = normalize(mix(rnd, gN, ord));
  gN = normalize(gN + (h2 * 2.0 - 1.0) * uSparkleSpread);
  float present = step(h2.x, 0.35);
  // A glint is a round flake at a random spot in its cell, not the whole
  // cell: lighting the cell drew little squares, which read as pixel salt.
  vec3 local = fract(vWorld * uSparkleDensity) - 0.5 - (h1 - 0.5) * 0.4;
  float disc = 1.0 - smoothstep(0.22, 0.34, length(local));
  // Cells per pixel; a disc needs about three pixels across to read as one.
  float cellPx = length(fwidth(vWorld)) * uSparkleDensity;
  float sparkleVis = present * disc * (1.0 - smoothstep(0.3, 0.8, cellPx)) * uSparkle;
  vec3 glintTint = shiftTint(abs(dot(V, gN)));

  float ga = max(1e-3, uRoughness * uRoughness);

  // --- Every light ---------------------------------------------------------
  // A light of size S at distance d subtends an angular radius
  // alpha = atan(S / 2d), and each reflection lobe is widened by it: a lobe
  // whose angular variance is ~1/e becomes 1/e + c alpha^2. That is the whole
  // difference between a bulb, which makes a pinpoint, and a softbox, which
  // makes the broad glow product photos are lit with.
  vec3 diffuse = vec3(0.0);
  vec3 lit = vec3(0.0);
  for (int li = 0; li < 4; li++) {
    if (li >= uLightCount) break;
    // Safe normalize: a light exactly on the surface would give NaN.
    vec3 Lv = uLightPos[li] - vWorld;
    float Ldist = length(Lv);
    vec3 L = Ldist > 1e-6 ? Lv / Ldist : N;
    vec3 Lc = uLightColor[li] * uLightIntensity[li];
    float alpha = atan(0.5 * uLightSize[li], max(Ldist, 1e-3));
    float a2 = alpha * alpha;
    vec3 H = normalize(L + V);

    // Kajiya-Kay fibre lobe. Even under T -> -T: no head or tail.
    float cosTL = dot(T, L);
    float sinTL = sqrt(max(0.0, 1.0 - cosTL * cosTL));
    float kk = max(0.0, sinTL * sinTV - cosTL * cosTV);
    float fibreSpec = pow(kk, 1.0 / (1.0 / uSheenExp + 0.5 * a2));

    // Plate mirror lobe (flake mode), widened by the plates' own spread too.
    float plateExp = 1.0 / (1.0 / (4.0 * uSheenExp) + 0.5 * plateSpread + 0.125 * a2);
    float plateSpec = pow(abs(dot(Pn, H)), plateExp);
    float spec = mix(fibreSpec, plateSpec, vBiax);

    diffuse += Lc * max(dot(N, L), 0.0);
    lit += sheenTint * Lc * spec * ord * cg * uSheenGain;

    // Glints.
    float glint = pow(abs(dot(gN, H)), 1.0 / (1.0 / 600.0 + 0.125 * a2));
    // Peak 1.5x the light at sparkle 1. Much brighter and the ACES curve
    // bleaches every glint to white, which is what the slider used to do
    // above about 0.2: a coloured glint has to stay inside the curve's
    // shoulder to keep its colour.
    lit += glintTint * Lc * glint * sparkleVis * cg * 1.5;

    // Where the field is too weak to align anything, the flakes stay random
    // and scatter into a dull isotropic glitter instead of a directional sheen.
    float ndh = max(dot(N, H), 0.0);
    lit += sheenTint * Lc * pow(ndh, 30.0) * (1.0 - ord) * uGlitter;

    // Clear top coat (GGX), roughened by the light's size the same way.
    float a = sqrt(ga * ga + 0.25 * a2);
    float d = ndh * ndh * (a * a - 1.0) + 1.0;
    float D = (a * a) / (3.14159265 * d * d);
    float F = 0.04 + 0.96 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    lit += uClearcoat * D * F * Lc;
  }

  vec3 baseCol = jellyTint * (uAmbient + diffuse);
  vec3 flakeCol = uFlakeColor * (uAmbient + 0.7 * diffuse) * cg;
  vec3 col = mix(baseCol, flakeCol, cover) + lit;

  // The pile mirrors the surroundings too, not just the lamps. A fibre sends
  // the eye light from the cone of directions L with L.T = -V.T (the same
  // condition the Kajiya-Kay lobe peaks on), so average the room over that
  // cone, above the surface only. Plates mirror one direction, blurred toward
  // the room's average by the same spread that widens their lobe.
  vec3 Bt1 = normalize(cross(T, abs(T.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
  vec3 Bt2 = cross(T, Bt1);
  vec3 envF = vec3(0.0);
  float envW = 0.0;
  for (int k = 0; k < 6; k++) {
    float ph = float(k) * 1.0471976;
    vec3 Rc = -cosTV * T + sinTV * (cos(ph) * Bt1 + sin(ph) * Bt2);
    float w = max(dot(Rc, N), 0.0);
    envF += envAt(Rc) * w;
    envW += w;
  }
  envF = envW > 1e-4 ? envF / envW : vec3(0.0);
  vec3 Rp = reflect(-V, Pn);
  if (dot(Rp, N) < 0.0) Rp = reflect(Rp, N);
  vec3 envP = mix(envAt(Rp), vec3(0.19, 0.24, 0.33), clamp(2.0 * plateSpread, 0.0, 1.0));
  vec3 envCol = mix(shiftTint(sinTV) * envF * sinTV, shiftTint(abs(dot(V, Pn))) * envP, vBiax);
  col += envCol * uEnvRefl * ord * cg;

  // A cheap sky term so the gloss has something to reflect at grazing angles.
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  col += uClearcoat * 0.5 * fres * vec3(0.35, 0.45, 0.62);

  // Data channels replace the shaded result rather than returning early, so
  // that every path still runs through tone mapping and the output transform.
  if (uChannel == 1) col = ramp(vBnorm);
  else if (uChannel == 2) col = ramp(vTilt / 90.0);
  else if (uChannel == 3) col = ramp(vConc);
  else if (uChannel == 4) col = ramp(vOrder);
  else if (uChannel == 5) col = abs(T);
  else if (uChannel == 6) col = ramp(vBiax);
  // Plates that agree AND face out of the nail: the bead itself. Biaxial
  // alone is high wherever two holds crossed, which is most of the nail.
  else if (uChannel == 7) col = ramp(vBiax * dot(Pn, N) * dot(Pn, N));

  gl_FragColor = vec4(col, 1.0);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createNailMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.DoubleSide,
    uniforms: {
      // Arrays of MAX_LIGHTS; only the first uLightCount are lit.
      uLightPos: {
        value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3(30, -30, 45)),
      },
      uLightColor: {
        value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Color(1, 1, 1)),
      },
      uLightIntensity: { value: new Array(MAX_LIGHTS).fill(1) },
      uLightSize: { value: new Array(MAX_LIGHTS).fill(0) },
      uLightCount: { value: 1 },
      uBaseColor: { value: new THREE.Color(0x121a2e) },
      uSheenColor: { value: new THREE.Color(0xbfd4ff) },
      uFlakeColor: { value: new THREE.Color(0x2a3550) },
      uSheenExp: { value: 42 },
      uSheenGain: { value: 1.5 },
      uCoverPow: { value: 2.2 },
      uCoverage: { value: 0.95 },
      uConcStrength: { value: 0.85 },
      uAmbient: { value: 0.10 },
      uClearcoat: { value: 0.35 },
      uRoughness: { value: 0.16 },
      uGlitter: { value: 0.22 },
      uShiftColor: { value: new THREE.Color(0xff6fb5) },
      uShift: { value: 0 },
      uShiftEnd: { value: 1 - Math.cos(50 * Math.PI / 180) },
      uEnvRefl: { value: 0 },
      uSparkle: { value: 0 },
      uSparkleDensity: { value: 14 },
      uSparkleSpread: { value: 0.25 },
      uJelly: { value: 0 },
      uChannel: { value: 0 },
    },
  });
}
