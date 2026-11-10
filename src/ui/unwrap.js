// The flattened "unwrapped nail" view.
//
// Same finish model as the 3D shader, but with a choice of viewpoint:
//
//   'head-on'  the eye sits directly over EVERY texel (V = N). Physically
//              impossible from any single vantage point, and deliberately so:
//              it removes the viewing geometry entirely and shows the pattern
//              the field has written into the pile. This is what you want when
//              comparing against a photo, or when checking that a bright line
//              really is a line rather than a highlight sweeping past.
//   'camera'   the real camera direction, so the panel matches what the 3D
//              viewport shows, just flattened out.
//
// The difference between the two is not a bug and is often large. Head-on, a
// nail whose flakes all lie flat and parallel looks evenly lit everywhere,
// because every texel is being viewed from its own ideal angle. From one real
// camera the same nail shows a gradient, because the Kajiya-Kay lobe is narrow
// and only a band of the surface satisfies it at once.

const RAMP = [
  [0.05, 0.03, 0.20], [0.13, 0.42, 0.66], [0.20, 0.72, 0.55],
  [0.85, 0.85, 0.22], [0.99, 0.99, 0.85],
];

function ramp(t) {
  t = Math.min(1, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(t));
  const f = t - i;
  const a = RAMP[i];
  const b = RAMP[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

const srgb = (v) => Math.round(255 * Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.2));

/**
 * The same ACES filmic curve three.js applies to the 3D view
 * (renderer.toneMapping in main.js, exposure 1), then the exact sRGB transfer.
 * Without it this panel showed dark colours far brighter than the 3D nail
 * draws them, so a look tuned here came out near-black in 3D. Only the
 * shaded channel uses it; the diagnostic ramps stay linear and readable.
 */
function toneMapped(c) {
  const x = c[0] / 0.6; const y = c[1] / 0.6; const z = c[2] / 0.6;
  const a = [
    0.59719 * x + 0.35458 * y + 0.04823 * z,
    0.07600 * x + 0.90834 * y + 0.01566 * z,
    0.02840 * x + 0.13383 * y + 0.83777 * z,
  ].map((v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081));
  return [
    1.60475 * a[0] - 0.53108 * a[1] - 0.07367 * a[2],
    -0.10208 * a[0] + 1.10813 * a[1] - 0.00605 * a[2],
    -0.00327 * a[0] - 0.07276 * a[1] + 1.07602 * a[2],
  ].map((v) => {
    const s = Math.min(1, Math.max(0, v));
    return Math.round(255 * (s <= 0.0031308 ? 12.92 * s : 1.055 * s ** (1 / 2.4) - 0.055));
  });
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} grid    from buildNailGrid
 * @param {object} finish  from computeFinish
 * @param {object} opts    {channel, lights | lightPos, viewPos, base, sheen, flake,
 *                          sheenExp, sheenGain, coverPow, coverage,
 *                          concStrength, ambient, shiftColor, shift, envRefl,
 *                          jelly}
 *   Pass `viewPos` to shade from a real camera; omit it for head-on.
 *   `lights` is [{pos, color (linear rgb), intensity, size (mm)}]; a bare
 *   `lightPos` is one white point light, as before.
 */
export function drawUnwrapped(canvas, grid, finish, opts) {
  const { nu, nv } = grid;
  const ctx = canvas.getContext('2d');

  const img = ctx.createImageData(nv, nu);
  const data = img.data;

  const span = finish.stats.max - finish.stats.min;
  const ch = opts.channel ?? 'shaded';

  for (let iu = 0; iu < nu; iu++) {
    for (let iv = 0; iv < nv; iv++) {
      const i = iu * nv + iv;
      // Flip u so the free edge lands at the top of the image.
      const px = ((nu - 1 - iu) * nv + iv) * 4;

      let r; let g; let b;

      if (ch === '|B|') {
        [r, g, b] = ramp(span > 1e-12 ? (finish.bmag[i] - finish.stats.min) / span : 0);
      } else if (ch === 'tilt') {
        [r, g, b] = ramp(finish.tilt[i] / 90);
      } else if (ch === 'concentration') {
        [r, g, b] = ramp(finish.conc[i]);
      } else if (ch === 'order') {
        [r, g, b] = ramp(finish.order[i]);
      } else if (ch === 'biaxial') {
        [r, g, b] = ramp(finish.biax ? finish.biax[i] : 0);
      } else if (ch === 'face-up') {
        let v = 0;
        if (finish.biax) {
          const nl = Math.hypot(grid.normal[i * 3], grid.normal[i * 3 + 1], grid.normal[i * 3 + 2]) || 1;
          const d = (finish.plate[i * 3] * grid.normal[i * 3] + finish.plate[i * 3 + 1] * grid.normal[i * 3 + 1]
            + finish.plate[i * 3 + 2] * grid.normal[i * 3 + 2]) / nl;
          v = finish.biax[i] * d * d;
        }
        [r, g, b] = ramp(v);
      } else if (ch === 'chain') {
        r = Math.abs(finish.chain[i * 3]);
        g = Math.abs(finish.chain[i * 3 + 1]);
        b = Math.abs(finish.chain[i * 3 + 2]);
      } else {
        [r, g, b] = shade(grid, finish, i, opts);
      }

      if (ch === 'shaded') {
        const t = toneMapped([r, g, b]);
        data[px] = t[0]; data[px + 1] = t[1]; data[px + 2] = t[2];
      } else {
        data[px] = srgb(r);
        data[px + 1] = srgb(g);
        data[px + 2] = srgb(b);
      }
      data[px + 3] = 255;
    }
  }

  // Blit at grid resolution, then let the canvas scale it up smoothly.
  const tmp = document.createElement('canvas');
  tmp.width = nv;
  tmp.height = nu;
  tmp.getContext('2d').putImageData(img, 0, 0);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Preserve the nail's aspect ratio inside the canvas.
  const aspect = (grid.nail.width / grid.nail.length);
  let w = canvas.width;
  let h = w / aspect;
  if (h > canvas.height) { h = canvas.height; w = h * aspect; }
  ctx.drawImage(tmp, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
}

const ENV_SKY = [0.35, 0.45, 0.62];
const ENV_FLOOR = [0.03, 0.03, 0.035];
const ENV_MEAN = [0.19, 0.24, 0.33];

/** The room in a direction with vertical component rz; see envAt in the shader. */
function envAt(rz) {
  const t = Math.min(1, Math.max(0, (rz + 0.2) / 1.0));
  const s = t * t * (3 - 2 * t);
  return [0, 1, 2].map((k) => ENV_FLOOR[k] + (ENV_SKY[k] - ENV_FLOOR[k]) * s);
}

/** Colour-shift tint; see shiftTint in the shader. */
function shiftTint(o, cosInc) {
  const sheen = o.sheen;
  const shift = o.shiftColor ?? sheen;
  const end = 1 - Math.cos(((o.shiftAngle ?? 50) * Math.PI) / 180);
  const x = Math.min(1, Math.max(0, (1 - Math.min(1, Math.max(0, cosInc))) / end));
  const t = (o.shift ?? 0) * x * x * (3 - 2 * x);
  return [0, 1, 2].map((k) => sheen[k] + (shift[k] - sheen[k]) * t);
}

/**
 * The Kajiya-Kay model again, in JS, with the flake-mode mirror lobe blended
 * in by biaxiality exactly as nailMaterial.js does. See the header for the two
 * viewpoints.
 */
function shade(grid, finish, i, o) {
  const nx = grid.normal[i * 3];
  const ny = grid.normal[i * 3 + 1];
  const nz = grid.normal[i * 3 + 2];
  const px0 = grid.position[i * 3];
  const py0 = grid.position[i * 3 + 1];
  const pz0 = grid.position[i * 3 + 2];

  const tx = finish.chain[i * 3];
  const ty = finish.chain[i * 3 + 1];
  const tz = finish.chain[i * 3 + 2];

  // V is either the real camera direction, or the surface normal (head-on).
  let Vx = nx; let Vy = ny; let Vz = nz;
  if (o.viewPos) {
    const dx = o.viewPos[0] - px0;
    const dy = o.viewPos[1] - py0;
    const dz = o.viewPos[2] - pz0;
    const dl = Math.hypot(dx, dy, dz);
    if (dl > 1e-9) { Vx = dx / dl; Vy = dy / dl; Vz = dz / dl; }
  }

  const cosTV = tx * Vx + ty * Vy + tz * Vz;
  const sinTV = Math.sqrt(Math.max(0, 1 - cosTV * cosTV));

  const aim = Math.abs(cosTV);
  let coverShape = 1 - Math.pow(aim, o.coverPow);

  // Colour from how face-on the reflecting flakes are to the eye; see the
  // COLOUR SHIFT note in nailMaterial.js.
  let sheen = shiftTint(o, sinTV);

  const bi = finish.biax ? finish.biax[i] : 0;
  const envAdd = [0, 0, 0];
  const nl = Math.hypot(nx, ny, nz) || 1;
  const Nx = nx / nl; const Ny = ny / nl; const Nz = nz / nl;

  // Room reflection from the fibre part, averaged over the reflection cone
  // exactly as the shader does. (No sparkle here: one pixel is a whole texel,
  // far bigger than a glint.)
  {
    const ref = Math.abs(tz) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let b1x = ty * ref[2] - tz * ref[1];
    let b1y = tz * ref[0] - tx * ref[2];
    let b1z = tx * ref[1] - ty * ref[0];
    const b1l = Math.hypot(b1x, b1y, b1z) || 1;
    b1x /= b1l; b1y /= b1l; b1z /= b1l;
    const b2x = ty * b1z - tz * b1y;
    const b2y = tz * b1x - tx * b1z;
    const b2z = tx * b1y - ty * b1x;
    const acc = [0, 0, 0];
    let wsum = 0;
    for (let k = 0; k < 6; k++) {
      const ph = k * Math.PI / 3;
      const c = Math.cos(ph); const s = Math.sin(ph);
      const rx = -cosTV * tx + sinTV * (c * b1x + s * b2x);
      const ry = -cosTV * ty + sinTV * (c * b1y + s * b2y);
      const rz = -cosTV * tz + sinTV * (c * b1z + s * b2z);
      const w = Math.max(0, rx * Nx + ry * Ny + rz * Nz);
      const e = envAt(rz);
      for (let j = 0; j < 3; j++) acc[j] += e[j] * w;
      wsum += w;
    }
    const tint = shiftTint(o, sinTV);
    const wf = (o.envRefl ?? 0) * (1 - bi) * finish.order[i] * sinTV;
    if (wsum > 1e-4) for (let j = 0; j < 3; j++) envAdd[j] += tint[j] * (acc[j] / wsum) * wf;
  }

  let ppx = 0; let ppy = 0; let ppz = 0;
  const spread = 0.5 * (1 - bi);
  if (bi > 0) {
    ppx = finish.plate[i * 3];
    ppy = finish.plate[i * 3 + 1];
    ppz = finish.plate[i * 3 + 2];
    const pv = ppx * Vx + ppy * Vy + ppz * Vz;
    const face = Math.abs(pv);
    coverShape += (face - coverShape) * bi;
    const pt = shiftTint(o, face);
    sheen = sheen.map((v, k) => v + (pt[k] - v) * bi);

    // Environment reflection, as in the shader.
    let rx = 2 * pv * ppx - Vx; let ry = 2 * pv * ppy - Vy; let rz = 2 * pv * ppz - Vz;
    const rn = rx * nx + ry * ny + rz * nz;
    if (rn < 0) { rx -= 2 * rn * nx; ry -= 2 * rn * ny; rz -= 2 * rn * nz; }
    const env = envAt(rz);
    const blur = Math.min(1, Math.max(0, 2 * spread));
    const w = (o.envRefl ?? 0) * bi * finish.order[i];
    for (let k = 0; k < 3; k++) envAdd[k] += pt[k] * (env[k] + (ENV_MEAN[k] - env[k]) * blur) * w;
  }
  const cover = Math.min(1, Math.max(0, coverShape * o.coverage * finish.order[i]));
  const cg = (1 - o.concStrength) + 2 * o.concStrength * finish.conc[i];

  // Every light, as in the shader's loop: diffuse, and the sheen lobe widened
  // by the light's angular size.
  const lights = o.lights ?? [{ pos: o.lightPos, color: [1, 1, 1], intensity: 1, size: 0 }];
  const diffuse = [0, 0, 0];
  const lit = [0, 0, 0];
  for (const lt of lights) {
    const lx = lt.pos[0] - px0;
    const ly = lt.pos[1] - py0;
    const lz = lt.pos[2] - pz0;
    const ll = Math.hypot(lx, ly, lz) || 1;
    const Lx = lx / ll; const Ly = ly / ll; const Lz = lz / ll;
    const alpha = Math.atan2(0.5 * (lt.size ?? 0), Math.max(ll, 1e-3));
    const a2 = alpha * alpha;

    const cosTL = tx * Lx + ty * Ly + tz * Lz;
    const sinTL = Math.sqrt(Math.max(0, 1 - cosTL * cosTL));
    const kk = Math.max(0, sinTL * sinTV - cosTL * cosTV);
    let spec = Math.pow(kk, 1 / (1 / o.sheenExp + 0.5 * a2));
    if (bi > 0) {
      let hx = Lx + Vx; let hy = Ly + Vy; let hz = Lz + Vz;
      const hl = Math.hypot(hx, hy, hz) || 1;
      hx /= hl; hy /= hl; hz /= hl;
      const e = 1 / (1 / (4 * o.sheenExp) + 0.5 * spread + 0.125 * a2);
      const mirror = Math.pow(Math.abs(ppx * hx + ppy * hy + ppz * hz), e);
      spec += (mirror - spec) * bi;
    }
    const ndl = Math.max(0, Nx * Lx + Ny * Ly + Nz * Lz);
    for (let k = 0; k < 3; k++) {
      const lc = lt.color[k] * lt.intensity;
      diffuse[k] += lc * ndl;
      lit[k] += sheen[k] * lc * spec * finish.order[i] * cg * o.sheenGain;
    }
  }

  // Jelly base, as in the shader: the base colour is a transmittance, raised
  // to the path length the eye looks through.
  const nv = Math.max(0.15, (nx * Vx + ny * Vy + nz * Vz) / nl);
  const jellyExp = 1 + ((1 / nv) - 1) * (o.jelly ?? 0);

  const out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const base = Math.pow(Math.max(1e-4, o.base[k]), jellyExp) * (o.ambient + diffuse[k]);
    const flake = o.flake[k] * (o.ambient + diffuse[k] * 0.7) * cg;
    out[k] = base + (flake - base) * cover + lit[k] + envAdd[k] * cg;
  }
  return out;
}
