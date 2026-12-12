# Magnetic lacquer sandbox

A 3D sandbox for previewing magnetic nail polish (cat-eye / velvet) finishes.
The magnetic field is solved exactly from a surface-charge model; the finish is
then *inferred* from that field and shaded with an anisotropic fibre BRDF.

![The cat-eye preset: field lines arcing from one pole to the other across the
nail, and the bright line that produces](media/hero.jpg)

*The classic cat eye. The wand is drawn translucent above the finger; the traced
field lines arc from one pole to the other across the plate, lying flat along
the seam — which is exactly where the flakes lie down and mirror, and why the
bright line falls there.*

![Close-up of the cat-eye line on the nail](media/cat-eye.jpg)

**This is a physics-driven shading preview, not a simulation of the polish.**
There is no fluid model and no particle collisions. It predicts where the flake
pile points, not how the polish flows.

It does now have a **clock**. With it running, each texel carries an ensemble of
flakes that turn at a finite rate against the viscous drag of the polish, and
the polish thickens as it dries — which is enough to reproduce the techniques
that depend on *moving* the tool, and to say when they will and will not work.

```
npm install
npm test      # 326 tests: field solver, finish model, dynamics, validation
npm run dev   # http://localhost:5173
```

That test count is not maintained by hand. `npm run sync:tests` runs the suite
and writes the real number into the three places this README quotes it, and CI
runs the same script with `--check` so it cannot drift — it was once stale by
68 tests, which is the kind of thing that quietly undermines every other number
in a document like this.

---

## The field solver

### Surface-charge (Gilbert) model

A uniformly magnetised body of magnetisation **M** is equivalent to a magnetic
surface charge `sigma_m = M . n` on its boundary. Every magnet here is
magnetised along its own local **+Z**, so only its two end faces are charged and
a cuboid magnet is *exactly* two uniformly charged rectangles.

The code carries `sigmaB = mu0 * sigma_m` (in tesla) rather than `sigma_m`,
because for a face whose normal is parallel to **M** that combination is exactly
the remanence `Br`. A `Br = 1.30 T` magnet therefore has `sigmaB = +1.30` on its
north face and `-1.30` on its south. `mu0` never appears in the field path.

`mu_r ~ 1.05` for NdFeB, so magnetisation is treated as fixed: no demagnetising
solve, no mutual magnetisation, and the field of several magnets is a plain
vector sum.

### Rectangular pole face — closed form (`src/core/rect.js`)

Substituting `u = x - x'`, `v = y - y'` makes the surface integral separable
with elementary antiderivatives, evaluated as a double difference over the four
corners:

| component | antiderivative |
|---|---|
| `Bx` | `-ln(v + R)` |
| `By` | `-ln(u + R)` |
| `Bz` | `atan(u*v / (z*R))` |

with `R = sqrt(u^2 + v^2 + z^2)`.

Two things in that table are load-bearing, and both were caught by the tests:

* **`asinh`, not `ln`.** `-ln(v + R)` cancels catastrophically for `v << 0`. The
  identical `-asinh(v / sqrt(u^2 + z^2))` differs only by a term that depends on
  `(u, z)` alone, which cancels exactly in the `v`-difference — so it is free,
  and it is what lets the formula hold up 10 microns off the face.
* **`atan`, not `atan2`.** The two agree only while `z*R > 0`. For `z < 0`
  `atan2` jumps a branch and the double difference picks up a spurious `2*pi`,
  i.e. a constant error of exactly `sigmaB` in `Bz` on the far side of the sheet.

Evaluating *on* the sheet returns the **principal value** (the average of the two
sides). That matters the moment two magnets are stacked face to face: a
one-sided limit lets a sheet exert a force on itself, and a snapped pair then
reports a repulsive force.

### Circular pole face (`src/core/disc.js`)

No elementary closed form exists off-axis — the exact answer needs elliptic
integrals of the third kind. But a disc is a stack of concentric charged
**rings**, and a ring's field is exact in terms of complete elliptic integrals of
only the **first and second** kind:

```
I0 = INT dtheta / |p-r'|     = 4 K(m) / sqrt(a+)
I1 = INT dtheta / |p-r'|^3   = 4 E(m) / (sqrt(a+) a-)
```

with `a+ = (rho+r)^2 + z^2`, `a- = (rho-r)^2 + z^2`, `m = 4*rho*r/a+`. That
collapses the surface integral to a single adaptive radial quadrature.

This is not just elegance. Brute-force 2D adaptive quadrature took **4162 ms**
per nail solve; the ring formulation takes **60 ms** — a 69x speedup that is the
difference between a usable sandbox and a slideshow.

The other cost that mattered was not in the field solver at all. `computeFinish`
recomputed each row's arc width per texel, making it quadratic in the
across-nail resolution — **18.6 ms down to 3.0 ms** once the per-row widths are
cached. That one is on the path of every frame with the clock running, so it
sets the interactive resolution ceiling.

### Composite magnets (`src/core/magnet.js`)

* **horseshoe** — two legs of opposite polarity. The yoke is drawn but treated as
  soft iron rather than charged: that is the standard approximation and it avoids
  the spurious corner charges you get from bending a uniformly magnetised body
  around a right angle. Net charge is still zero, so `div B = 0` holds exactly.
* **ring** — an annular pole face. Needs no new field kernel: the field is
  linear in the charge distribution, so an annulus is a positive disc with a
  negative one punched out of it. On axis close in, the return flux through the
  hole reverses the field relative to the far field — the signature of a ring.
* **array** — a pre-patterned tool: a tiled grid of small magnets. `stripe` and
  `checker` alternate polarity, producing multi-line effects. `halbach` rotates
  each cell's magnetisation a quarter turn instead of flipping it, which
  reinforces the field on one face and cancels it on the other: **231 mT on one
  side against 16 mT on the other**, versus 46/46 for the stripe.

---

## Validation

`npm test` — 326 tests. Everything below runs headlessly, and the solver was
finished and green before any UI existed.

### The gate: analytic vs quadrature (`tests/rect.test.js`)

The closed form is checked against brute-force numerical quadrature to better
than **0.5%** at:

* on-axis distances spanning `0.01 mm` to `500 mm` (four decades),
* a scatter of off-axis points, both signs of `z`,
* **10 microns off the face** over the middle of the sheet,
* **at and just outside the corners and edges**.

The reference integrator refines adaptively — a panel splits whenever it is
still large compared with its own distance to the field point. A uniform tiling
is hopeless here: at 1 micron off a 20 mm face it would need ~10^8 tiles.

### The four required tests (`tests/validation.test.js`)

1. **Single cuboid vs the closed-form axial formula.** Agrees to 1e-9 relative,
   including through the full transform path with the magnet translated and
   rotated arbitrarily.
2. **Two magnets side by side.** Same polarity repels laterally, opposite
   attracts, forces obey Newton's third law to 1e-6, and fall off faster than
   `1/r^4`.
3. **Like poles across a gap.** A true null at the centre (`|B| < 1e-12`),
   isolated, reachable by Newton from scattered starts. Just off it *along the
   axis* the field is perpendicular to the mid-plane; *within* the mid-plane it
   is tangent to it and radial. Together, that is the saddle.
4. **Field lines never cross.** Streamlines traced from many seeds in a symmetry
   plane, checked pairwise for transversal intersection. Zero crossings for a
   single bar, for like poles across a gap, and for a messy three-magnet
   arrangement.

Plus `div B = 0` and `curl B = 0` numerically — the actual reason test 4 can
pass — and exact superposition.

Two notes on test 4, because both were initially wrong in ways that looked like
physics bugs:

* **Seeding.** Seeds must lie on a surface each field line crosses *exactly
  once*. A circle around a bar magnet is wrong — every line leaves and re-enters
  it, so seeds come in pairs on the same line and you end up comparing a line
  against a jittery second copy of itself. The equatorial / mid plane is the
  right choice.
* **Integration.** The field has a logarithmic singularity along every pole-face
  **edge**. Fixed-step RK4 sails straight through it and produces trajectories
  that visibly cross. The integrator uses step-doubling error control; with it,
  crossings went from 3958 to 0.

### Also covered

* Elliptic integrals against known values; the ring field against the textbook
  on-axis result; the disc against both brute-force quadrature and the exact
  on-axis solid-angle formula.
* Nail geometry: arc length is preserved as curvature increases (a true circular
  arc, not a parabola — a 16x12 nail stays 16x12 however hard it is arched), and
  analytic normals agree with numerical ones.
* The snap helper: snapped pairs genuinely attract, verified with the force
  integrator.
* Every preset and every magnet-type switch solves to finite, in-range values,
  including a magnet touching the nail.

---

## Three finishes, one polish

What separates them is the *shape of the field over the nail* — not the polish,
and often not even the tool. Two numbers tell them apart: **pile parallelism**
(how much the flake direction varies across the nail) and **mean tilt** (how far
the pile leans from the surface normal).

| finish | parallelism | mean tilt | what you see |
|---|---|---|---|
| **cat eye** | large — pile *turns* | mixed | a sharp bright line |
| **velvet** | small — one nap | ~78°, lying flat | even all-over bloom |
| **reverse velvet** | small — one nap | ~9°, standing | no sheen; base coat reads through |

Measured across the presets:

```
catEye          37 deg tilt   47.4 deg parallelism   160 mT   cat eye
catEyeBelow     52            50.8                   160      cat eye
velvet          78             8.5                   117      velvet
reverseVelvet    9             6.6                   117      reverse velvet
velvetWide      57            19.3                   282      soft / velvety
hybridVelvet    66            15.3                   209      line on a shimmer
```

Velvet and reverse velvet are *equally uniform*; they differ only in tilt. One
lies flat, the other stands on end.

That last row is a **blend**, and it is the reason the parallelism column is
worth having. A bar magnet laid across the tips of a velvet horseshoe sits at
15.3 — between velvet's 8.3 and the cat eye's 47.1 — because the two tools do
different jobs at once. The bar draws a line; the horseshoe holds a broad
in-plane field under the whole plate so the sidewalls are never allowed to stand
fully up. Measured at the sidewall: **4° off the normal with the bar alone
against 45° with both**, which is the difference between a stripe on black and a
stripe on a shimmer.

It is also the brightest scene in the set — mean alignment order **0.96**,
against 0.87 for the horseshoe alone and 0.64 for the bar alone. Two fields
overlapping recruit flakes that neither tool was aligning by itself, which is
not what you would guess from either finish separately.

### Cat eye: a transition, not a pole

A cat eye is an **N-to-S transition**, not a pole. The tool presents both
poles to the plate side by side; along the seam between them the field lies flat
*in* the surface, so the flakes lie down and mirror — that is the bright line. A
few millimetres either side the field has curled up out of the plate, the pile
stands on end and goes dark. Rotating the tool rotates the seam, and the sheen
rotates with it.

Aiming a **single pole face** at the nail gives something else entirely: the
field is roughly normal to the plate, the pile stands up almost everywhere, and
there is no sheen at ordinary viewing angles — only a flare at extreme ones.
That is **reverse velvet**.

### Velvet: hold it back

In the salon, velvet is the **same wand held parallel and farther from the
nail** — the pull widens, the seam spreads over the whole plate, and the pile
stops turning. The sandbox makes the trade-off obvious: distance alone guts the
field (160 mT at 7 mm down to 3 mT at 26 mm), so a real velvet magnet is also a
*bigger* one. The `velvetWide` preset uses a larger wand held back, which keeps
282 mT while cutting the parallelism spread from 47° to 19°.

### Reverse velvet: the geometry fights you

The usual tool is a **horseshoe turned a quarter turn**, so one pole sits above
the nail and one below and the field crosses straight *through* the plate.

Measured against a real finger, it is a poor tool, and the reason is worth
stating because it is not a matter of technique. The gap has to clear the whole
**fingertip** — about 18 mm — not just the nail, so it cannot be small, and the
nail therefore sits well off the centre line of a gap it cannot be centred in.
Searching over gap, leg length, leg width and placement, subject to the tool
staying outside the finger, the best arrangement found still leaves the pile
39° off the normal with 18° of spread.

Two ordinary discs pinching the fingertip — one over the nail, one against the
pad — beat it on every measure: **244 mT against 109, and a field uniform to 6°
against 18°**. That is the `reverseVelvetClamp` preset.

What is left over is not the magnet's fault either. Even in a perfectly uniform
vertical field the mean tilt sits near 21°, because **the nail curves away
underneath it**: at a typical arch the surface normal at the sidewall is already
29° off vertical. Flatten the nail in the GUI and the tilt collapses to the
field's own few degrees of non-uniformity. Perfect reverse velvet on a curved
nail is impossible with any parallel field, which is exactly why the finish
always flares at the sidewalls.

A single bar magnet is worse again: perpendicular only on its axis, giving a
dark core with a bright rim rather than an evenly dead surface. The `discUmbra`
preset is that case, kept as the contrast.

### Cat eye vs reverse velvet, in profile

The two are inverted tilt profiles across the nail, which is how the tests tell
them apart (angle from the surface normal, sampled across the width):

```
cat eye          24   9   8  27  47  68  [90]  68  47  27   8   9  24
reverse velvet   79  69  58  45  31  16   [0]  16  31  45  58  69  79
```

The cat eye peaks at the seam (flat, mirroring); the single-pole version dips to
zero there (standing, dark) and only lies over at the arched rim. Presenting both
poles is also far stronger, because it puts both faces down near the plate:
**160 mT** at the nail for the wand, against 78 mT for a pole face aimed down and
20 mT for an end-magnetised bar held across.

The taxonomy above follows how nail techs actually describe and produce these
finishes; see the sources at the end of this file.

### Verified in the browser

The rendering was checked in a real browser, not just reasoned about:

* The shader compiles and runs — `gl.getError() == 0`, context not lost.
* No console errors across all 8 presets, 5 live magnet-type swaps, and all 12
  render/unwrap channel changes; every readout finite.
* Click-to-select, the translate and rotate gizmos, and the live re-solve all
  work: rotating the wand moved `|B|` at the nail centre from 159.7 to 189.6 mT
  and the spread from 59.4% to 91.1%, resolving in 28 ms.

**The sheen reversal was measured, not eyeballed.** Driving the light along its
straight travel line and tracking the bright line's position in the unwrapped
view (which shades head-on, so camera orientation cannot confound it):

| preset | fan | sheen position as the light moves +x | verdict |
|---|---|---|---|
| `catEye` (wand above) | concave, -16.8 deg/mm | 0.574 → 0.559 → 0.542 → 0.522 → 0.502 → 0.483 → 0.463 → 0.445 | **counter-tracks** |
| `catEyeBelow` | convex, +9.8 deg/mm | 0.412 → 0.431 → 0.453 → 0.477 → 0.502 → 0.528 → 0.551 → 0.573 | **tracks** |

Monotonic at every step, with a brightness-weighted centroid and an independent
peak-column measure agreeing exactly, at two different light travel ranges. The
convex array moves its highlight with the source and the concave one against it,
as the mirror analogy requires — and nothing in the shader encodes that.

`window.__app` exposes the scene so this can be re-run from the console.

---

## The finish model (`src/core/finish.js`)

Per texel, from **B**:

| quantity | model |
|---|---|
| chain direction | unit **B**, oriented into the outward hemisphere (flakes are nematic) |
| tilt | angle to the surface normal; ~0 = pile stands up, ~90 = lies flat |
| concentration | monotonic in a chosen driver, normalised, exponent on a slider |
| alignment order | zero below a threshold, then `1 - exp(-(\|B\| - thr)/sat)` |

### Orientation vs transport

Two distinct effects act on a magnetic flake, and the informal literature tends
to conflate them:

* **Rotation**, `tau = m x B` — instantaneous, and what produces the sheen. It
  depends on field *direction* only. This is the whole mechanism for the cat eye,
  which is why the effect falls out of a purely static solve.
* **Translation**, `F = grad(m . B)` — for an induced moment `m ∝ B` this is
  `(chi V / 2 mu0) grad(B^2)`. It moves particles up-gradient and changes local
  *density*, not direction. This is what "pulling the glitter" describes.

They also act on wildly different clocks, which is what makes "is it pulling the
glitter?" answerable rather than a matter of opinion. Measured across the
presets, **orientation outruns transport by a factor of about 1e4**: a flake has
finished turning long before it has measurably moved. Transport is implemented,
and off by default, because on the timescale of a real take it does nothing.

The model keeps them separate: chain direction is orientation, concentration is
a stand-in for transport. Concentration can be driven either way —
`fieldMagnitude` (where particles come to *rest*, i.e. maxima of `|B|`) or
`gradient` (`|grad(B^2)|`, the local *force*).

Worth knowing before reaching for the gradient option: measured across the
presets, the two agree closely. The full 3D `grad(B^2)` is dominated by the
component pointing at the magnet, so it correlates strongly with `|B|` and
mainly just sharpens the profile — which the exponent slider already does, at a
third of the cost. The genuinely different quantity would be the *in-surface*
gradient, which is what redistributes particles laterally across the nail.

### Which way does the sheen sweep?

The fan gradient — how the signed lean of the pile varies with distance from the
nail's medial line — is computed and reported. It is the quantity that decides
whether the flake array behaves as a convex or concave mirror:

It is a *gradient*, not a direction: what matters is whether the lean opens out
or closes in as you move off the centre line. Which one you get depends on the
geometry, and it is worth being precise, because it is easy to describe wrongly.

**A cat-eye wand (two poles side by side).** The field **arcs** from one pole to
the other across the plate. Nothing splays outward. Sampled across the nail:

| x from seam (mm) | −5 | −3 | 0 | +3 | +5 |
|---|---|---|---|---|---|
| B direction (x, z) | (−0.01, **+0.13**) | (−0.09, +0.12) | (**−0.16**, 0.00) | (−0.09, −0.12) | (−0.01, **−0.13**) |

Up on one side, flat along the surface in the middle, down on the other — one
continuous arc. That is why the seam mirrors and the edges go dark. With the
wand **above**, the arc dips down through the plate and the standing flakes lean
**away** from the seam: a **concave** array, sheen sweeps **against** the light.
With the wand **below**, the arc bows up through the plate and they lean
**toward** the seam: **convex**, sheen sweeps **with** the light.

**A single pole face aimed at the plate** (reverse velvet, or a disc). Here the
lines genuinely do converge into the face from above, or spread out of it from
below, and the same above/below rule falls out — but by a different mechanism.

This is asserted in the tests for both through-thickness and in-plane
magnetisation, and for both bar and disc magnets. It also exposed a genuine sign
bug: `cross(normal, along)` points *toward* the medial line, not away, which
silently inverted every convex/concave verdict.

Worth knowing: the nail's **own** curvature competes with the field fan. An
end-magnetised bar below a strongly arched nail can come out very nearly flat,
because the two effects cancel. The readout tells you which way it actually
landed rather than assuming.

Nothing about this is encoded in the shader. The Kajiya-Kay lobe peaks where
`angle(T,L) + angle(T,V) = pi`; the sweep direction falls out of *where* that
condition is met across a varying tangent field.

---

## Time: what the pile does while the polish dries

`src/core/dynamics.js`. The static model above answers *where does the pile end
up given all the time in the world*, which is the right question for a tool held
still. Every technique that involves **moving** the tool depends on the pile
lagging it, and needs a clock.

### One equation

A flake in polish is overdamped to an absurd degree — Reynolds number around
`1e-8`, inertia gone in under a nanosecond — so there is no oscillation and no
overshoot: viscous torque balances magnetic torque at every instant. The pigment
is magnetically soft and platelet shaped, so its moment is **induced** along the
applied field and its easy axis lies in the plane of the flake:

```
U = -(1/2) (chi V / mu0) B^2 cos^2(theta)
```

`cos^2`, not `cos` — a flake has no head and no tail, which is what makes the
pile **nematic**, and why the sheen never depends on which way round the magnet
is held. Balancing `-dU/dtheta` against rotational drag `zeta_r = 8 pi eta a^3`:

```
dtheta/dt = -k sin(theta) cos(theta),     k = chi B^2 / (6 mu0 eta)
```

which has an **exact** solution:

```
tan(theta(t)) = tan(theta_0) exp(-k t)
```

Two consequences worth pulling out.

**The flake radius cancels out of `k`.** Orientation does not care how big the
flakes are — only `chi`, `B` and viscosity. Transport does care: the drift
velocity keeps an `a^2`. That asymmetry is the whole reason orientation
dominates, and it is quantified below.

**The integrator is unconditionally stable**, because it is not an integrator —
it is the closed-form solution evaluated as `atan2(sin, cos * exp(k dt))`, which
stays accurate at both ends and treats an overflow to `Infinity` as the correct
"fully aligned" limit. Any timestep is legal. That is what makes a hand-driven,
real-time sim viable at all: a dropped frame costs accuracy in how `B` changed
during it, never stability, and there is no CFL condition to respect.

Gated the same way the field solver was — against brute-force RK4 of the ODE, to
1e-8, across the whole range including past 90°.

### Order is measured, not assumed

The static model needs an `orderThreshold` slider to say "below this field the
flakes stay random". In the time-resolved model that is not a parameter. Each
texel carries an **ensemble** of flakes; in a weak field they simply have not
finished turning when the coat sets, so the ensemble stays spread and the order
parameter comes out low on its own. The threshold becomes a consequence of the
drying time, which is the honest way round.

The ensemble is reduced with the nematic order tensor `Q = <n n^T>`, taking
`S = (3 lambda_max - 1) / 2` and the director from the dominant eigenvector by
power iteration seeded from the previous frame.

Starting the ensemble matters more than it looks. `N` *random* directions carry
a large-eigenvalue bias of order `1/sqrt(N)`, so a small random ensemble reports
`S ~ 0.3` when it is in fact completely disordered — sheen painted onto an
unmagnetised nail. Starting from a **Fibonacci hemisphere** under a random
per-texel rotation gives `S = 0.034` at 16 flakes, so "no field, no sheen" comes
out without a fudge.

### Polydispersity, and the glass bead: a property of the rod model

Real pigment varies in size, thickness, aspect ratio and iron loading, so `k`
varies flake to flake (`kSpread`, a log-normal sigma of 0.55 by default).

**In the rod model, the spun bead depends on that spread.** The alignment ODE is
**contracting**. With a single `k`, every rod in a texel converges onto the same
trajectory and stays there. Spin a magnet over a monodisperse pile and the whole
ensemble tracks it in lockstep with one common phase lag, staying perfectly
ordered: no scatter, no bead. Give the rods a spread of `k` and they fan out in
*phase* instead. Fast ones keep up, slow ones lag, and the ensemble smears
around the cone the field is sweeping. The order parameter collapses, and the
rod model renders that collapse as the bead.

**That mechanism belongs to the rod approximation, not to the pigment.** A rod
has one easy axis and can only point along the field, so a turning field gives
it nothing to settle on but a lag. A platelet has an easy *plane*: it only has
to keep the field somewhere in its face. A field turning in one plane has an
exact place to settle, with the face normal along the rotation axis. Every
platelet ends up in that same state whatever its `k`. Polydispersity only
changes how quickly it gets there.

Measured on both techniques as authored (fast lacquer, 36 × 24 grid, 16 flakes
per texel), `S` being mean nematic order and *mirror* the fraction of the nail
where the flakes lie flat to it (`<(n·N)²> > 0.9` for plate normals):

| | rods, `kSpread` 0.55 | rods, `kSpread` 0 | flakes, 0.55 | flakes, 0 |
|---|---|---|---|---|
| **spin**, held still | S 1.00 | S 1.00 | S 1.00, mirror 0% | S 1.00, mirror 0% |
| **spin**, 8 s at 90 rpm | **S 0.62** | S 1.00 | S 1.00, **mirror 46%** | S 1.00, mirror 46% |
| **circle**, held still | S 0.97 | S 0.99 | S 1.00, mirror 48%* | S 1.00, mirror 48%* |
| **circle**, 10 s from 16 s | **S 0.37** | **S 0.37** | S 0.99, **mirror 34%** | S 0.99, mirror 36% |

<sub>Spin rows from an unbrushed start (brushed rods give the same numbers;
brushed flakes start as a mirror everywhere). Circle rows from the fast
lacquer's brushed start, as shipped. \*Held still, the circle's mirror lies
away from the centre: the round end over the middle stands the plates up there.</sub>

What that says:

* **Spin, rods:** the bead needs the spread. Remove it and order stays at 1.00.
* **Spin, flakes:** order never collapses. Instead the normals lock onto the
  rotation axis, here the nail normal: a mirror covering the middle 6.8 ×
  14.2 mm, wherever the spinning horseshoe's field lies in the plane of the
  nail. From an unbrushed start it is complete in about 2 s, with or without
  the spread (12% of the nail mirrored at 1 s monodisperse, 5% polydisperse,
  identical from 2 s). It is ordered, bright and broad. It is **not** compact.
* **Circle, rods:** the low order does not come from the spread either (0.37
  with it, 0.37 without). Order never gets high to begin with: from an unbrushed start
  it rises from 0.06 to only 0.38 by the end, and from the brushed start from
  0.26 to 0.37. The circling field keeps a pile in a thickening coat from ever
  finishing, rather than fanning out an ordered one.
* **Circle, flakes:** a central 7.6 × 9.8 mm mirror, but the tool does not make
  it. It is the brushed coat surviving where the circling field turns in the
  plane, while the edges get combed out of it (100% of the nail mirrored at the
  start, 34% at the end). From an unbrushed start the same circle leaves no
  mirror anywhere (centre flatness 0.49).

So the rod explanation (an ensemble scattered by phase lag) and the platelet
explanation (an ensemble flattened into one sheet) are not two descriptions of
the same thing. They predict opposite finishes: a diffuse, scattering patch
against a mirror. The model has no photograph good enough to choose between
them yet. See [Rods vs flakes](#rods-vs-flakes).

### Timescales, and why the static model was right all along

| | fresh (0.35 Pa·s) | 2 min | 3 min | 3.5 min |
|---|---|---|---|---|
| viscosity (Pa·s) | 0.35 | 35 | 355 | 2400 |
| align time @ 100 mT | 0.18 ms | 18 ms | 185 ms | 1.3 s |
| align time @ 10 mT | 8.9 ms | 0.9 s | 9.1 s | 60 s |
| drift @ 0.01 T²/mm | 0.27 mm/s | 2.7 µm/s | 0.27 µm/s | — |

Read the first column. In fresh polish a magnet held anywhere near a nail combs
the pile in **under a millisecond**. Nothing done slowly can possibly matter,
and only the final position of the tool leaves a mark — which is precisely why
the static model works so well, and why "hold it there for ten seconds" is
folklore rather than physics. Held still, the dynamic model reproduces
`computeFinish` to **0.007°** of mean director angle: the static model is its
long-time limit, and that is asserted in the test suite rather than assumed.

**Orientation outruns transport by four orders of magnitude.** At fresh
viscosity a flake finishes turning in 0.2 ms and needs about 4 s to drift 1 mm.
By the time it could have moved a visible distance, the polish has thickened
enough to stop it. This is the quantitative answer to whether "pulling the
glitter" drives the effect: it does not. Transport is implemented anyway
(conservative donor-cell upwind on the UV lattice, mass-conserving, no outflow
at the nail edge) and is **off by default**, so the claim can be checked rather
than taken on trust.

### The working window

What breaks the "everything is instant" regime is **thickening**. Viscosity
climbs as `eta(t) = eta0 exp(t / dryTime)`, so around three minutes in the
response time reaches human timescales and the pile starts to lag the tool. A
minute later the coat is set and nothing moves at all. Every moving technique
lives in that window, and the readout panel names the regime you are in — from
*instant — only where you finish matters* through *laggy — the working window*
to *set* — so it can be found rather than guessed at.

Gel does not dry: it holds its viscosity until it is cured, then freezes. So the
window is however long you want — and the effects that depend on lag are
therefore **unavailable on gel**. Spin a horseshoe over uncured gel and there is
no bead at all. Both directions are asserted in the tests.

### Lifting the tool: essential for rods, unnecessary for flakes

The window says when a bead can be *made*. Whether it survives depends on which
model is making it.

**Rods.** The rod bead is a fanned-out ensemble held in place by nothing at all.
Stop turning but leave the magnet over the nail and its field is still there, so
the pile simply re-combs. The orientation ODE is contracting, and it converges
on the static answer as readily as it ever did. After the 8 s spin on the fast
lacquer:

| after the hand stops | rods, tool left in place | rods, tool lifted | flakes, tool left in place |
|---|---|---|---|
| end of the spin | S 0.62 | S 0.62 | mirror 46% |
| +1 s | 0.93 | 0.62 | 48% |
| +2 s | 0.99 | 0.62 | 48% |
| +4 s | **1.00** | 0.62 | 48% |
| +6 s | 1.00 | 0.62 | **48%** |

**In the rod model the whole bead is gone in two to four seconds**, and drying
cannot rescue it: the fast lacquer does not set for over a minute. Lifting the
tool removes the torque entirely, and with no torque a pile stays where it is at
any viscosity, the same mechanism that makes the multi-step techniques work. So
both glass-bead techniques take their tool away when the take ends. The tests
assert it for rods: leaving the tool costs more than 0.2 of order, lifting it
costs less than 0.001.

**Flakes do not need it.** The spun flake mirror is not held in place by
nothing. A plate whose face contains the field is at its *stable* equilibrium,
and the parked horseshoe's field lies in the face of every flat plate under it.
Leave it there and the mirror stays (it even grows slightly at the edge).
The same holds for the circle: parked where the circle ended, 12 mm out, the
central mirror is unchanged after 6 s (centre flatness 0.996 → 0.995).

That is the clearest test between the two models a user can run. If a spun bead
on a real nail fades when the tool is left sitting over it and survives when
the tool is lifted, that is the rod picture. If it survives either way, that is
the platelet picture.

### Chaining: one viscosity is doing two jobs

`eta(t)` decides both how runny the polish is and how fast a flake turns. A real
bottle can separate those. The case that prompted this: a lacquer that brushes
thin but whose magnetic pattern locks almost on contact — reported as *"the
polish isn't really thick, but the magnetic part wants to set quick"*. **No
`(eta0, dryTime)` pair can express that**, because both knobs move the two
together. That is a structural gap, not a tuning problem.

The mechanism this module leaves out is in the assumptions list: real pigment
links into chains along the field. `polish.chaining` (**off by default**) adds a
per-texel chain fraction with two properties:

* **Formation is autocatalytic** — the rate goes as `tanh(B/Bsat)^2 * S`, so it
  needs both field and neighbours that already agree. Texels that get going run
  away; texels that do not, never start.
* **A formed chain resists re-combing** — rotational drag is multiplied by
  `1 + chainStiffness * phi`, so the pattern locks while the coat is still
  liquid. Asserted directly: after chaining, `frozen` is false and `eta` is far
  below `setViscosity`, yet a perpendicular field swings the director by under
  5° where an unchained pile swings past 60°.

**What it does not do, stated plainly: it does not reproduce the compact dot
that motivated it.** Playing the 90°-switching technique with a 60 mm plate, the
independent-flake model prints a full-length bar; chaining at
`chainStiffness = 1e4` lets the *first* pass survive the second, which turns the
bar into a **cross**. Both arms, not a dot. Chaining is therefore a real and
testable mechanism that changes the right things for the right reasons and still
does not close the gap against the one photograph available.

**Where this mechanism comes from, and why that is a problem.** Chaining is
borrowed from magnetorheological-fluid and ferrofluid work, where magnetic
particles are suspended in a passive carrier and *do* link into chains. Effect
pigment is not that. It is engineered for this job: the platelets are surface
treated with wetting agents and corrosion inhibitors specifically to disperse
them, and the industrial patents covering exactly this operation describe the
particles as individually *"freely movable, rotatable and/or orientable upon
exposure to the magnetic field"*, fixed at the end by the binder curing — not by
anything the particles do to each other. Chaining is not mentioned in that
literature at all. So the mechanism implemented here is plausible physics
imported from an adjacent field, and the applied literature for this pigment
quietly argues against it.

**The mechanism that literature does describe is one this module cannot
express.** Those patents separate two operations:

* **mono-axial** orientation, under an essentially *static* field: only the
  platelet's main axis is constrained, so neighbours end up with main axes
  parallel;
* **bi-axial** orientation, which requires a *strongly time-dependent* field —
  a field whose direction changes forces the platelets to "rapidly oscillate
  until both main axes, X and Y, become substantially parallel to the substrate
  surface", planarising them into a sheet.

That second one is a real technique for making a flat, strongly mirroring patch,
and **it is what the 90°-switching hand method is**: alternating perpendicular
holds is a time-dependent field. It is also invisible here, because this module
models flakes as nematic **rods** — see the assumptions — and a rod has no
second axis to constrain. Mono-axial and bi-axial are the same state to a rod,
which is exactly why switching prints only the last direction's comb.

That makes rod-versus-platelet, not chaining, the leading explanation for the
compact bright mark this section failed to reproduce: it appears where the field
was strong enough to drive bi-axial orientation, which is a threshold on `|B|`,
and the region above 85% of peak `|B|` on a nail-sized plate is a compact
3 × 4 mm patch. It turned out not to need a full orientation frame: a plate's
normal obeys the rod equation with the sign flipped, which keeps the closed-form
integrator. That is `particle: 'flake'`, and the 0/90 switch now prints a
compact bead with it. See [Rods vs flakes](#rods-vs-flakes).

Two calibration notes fell out of building it:

* **Stiffness has to be enormous to matter at all.** In fresh polish the
  response time is ~0.2 ms, so a 120× stiffening still leaves 24 ms — nothing,
  against a 4 s hold. Locking needs `1e4`, which is at the top of what a chain
  of ~20 flakes can justify (drag goes as `L^3`, moment only as `L`).
* **The model has an exact equilibrium at 90°.** Torque goes as
  `sin(theta) cos(theta)`, so a perfectly combed pile meeting an exactly
  perpendicular field does not move at all. It is unstable and real ensembles
  are never sitting on it — there is no rotational Brownian term here to knock
  them off — but it is worth knowing before writing a test that lands on it.

### Rods vs flakes

`polish.particle` chooses the flake shape. **`'rod'` is the default**: one easy
axis that turns *parallel* to `B`, and every number in this README not marked
otherwise was taken with it. **`'flake'`** tracks each platelet's face normal,
which turns *perpendicular* to `B`, with the same rate `k`, so shape is the only
difference:

```
dn/dt = -k (B.n) (B - (B.n) n)        tan(theta) = tan(theta_0) exp(+k t)
```

Under one held field the two give the same finish: a plate only has to put `B`
in its face, so the normals spread round the ring perpendicular to `B` and the
pile reflects like a fibre along `B`. They part company when the field
**direction changes**:

* **0/90 switching** (`switchBead`, flakes): normals converge on `B0 × B90`. A
  compact mirror where both seams cross, about 1% of the nail, against a
  full-length band for rods.
* **Opposite corners** (`opposingCorners`, flakes): the face keeps both
  directions, and the band through the middle is a sheen rods cannot make.
* **Spinning and circling** (rods by default): rods scatter, flakes flatten
  into a mirror, and only rods need the tool lifted. See the two sections
  above. The glass-bead techniques stay on rods for now, because neither
  model's bead has been checked against a photograph. The flake spin mirror
  covers half the nail, which is not what "bead" suggests either.

The platelet model came from a separate project that simulates individual
platelets in viscous polish on fields exported from this solver, and found the
0/90 bead first:
[csci596-magnetic-polish](https://github.com/vinayaktiwariug20/csci596-magnetic-polish).
It uses the platelet explanation for the glass bead.

---

## Techniques

`src/core/techniques.js`. Scenes with motion and a clock, each one something
people describe doing. Magnet motion (`src/core/motion.js`) is a **pure function
of time**, expressed in the nail's own frame — no integration, no accumulated
state — so scrubbing backwards, restarting and replaying give identical results.
Tools can also be picked up and put down mid-take via an `active` window.

Note that there are **two clocks**: the polish ages from when the coat went on,
while a technique's schedule ("lift the bar off at 2 s") runs from when the take
starts. Confusing them is invisible to a unit test — the physics module cannot
tell it was handed the wrong time — so the app shell's wiring is checked
statically.

**Glass bead, by spinning.** Turning the tool on the spot: the field *strength*
at each point barely changes while its *direction* sweeps a full turn. Whether
the pile can lag depends on how thick the coat is *to a turning flake*. On the
fast lacquer (below) it is thick from the start: order falls from **1.00 held
still to 0.62 spinning, straight after painting**. On a thin polish the spin
is indistinguishable from holding still at `t = 0`, because the pile re-aligns
faster than any hand can turn a magnet, and only works once the coat has dried
for minutes (0.92 still against 0.61 spinning at 205 s).

Circling the round end round the nail is the other route, and it does want the
coat to have started to thicken: order 0.77 if started straight after painting,
0.37 at 16 s, circling 12 mm out. Every technique except the gel ones now runs
on the fast lacquer, from the times a real bottle allows.

There is a further prediction here that fell out rather than being put in: spin
*fast enough* and the scatter goes away again. Past roughly 300 rpm the flakes
stop chasing the instantaneous field and settle to its **cycle average**, whose
in-plane components cancel — so the pile stands up and the mean tilt drops from
37° to 25°. Slow spin tracks, medium spin scatters, fast spin time-averages.

**S-curve, from two arcs.** Done straight after painting on the fast lacquer:
the bar end lays a line for 1.5 s and is lifted, then the round end — a cylinder
magnetised along its axis, so one pole faces the nail — is held straight down at
the corner by the tip for 2 s, lifted, and held at the opposite corner by the
cuticle for 2 s. The round end does not bend the bar's line. On its own it draws
an arc around wherever it is held, part of a ring about 7 mm out, and the S is
two of those: the tip corner's arc in the tip half, the cuticle corner's in the
cuticle half, crossing in the middle. It is softer than a bar-end line because
there is no seam to sharpen it. (An earlier version modelled the round end as a
small two-pole block and angled it at each corner; a real round end has no seam
and turning it does nothing.)

The S only survives because the second corner does not erase the first, and
that is a property of the polish — see below. On thin polish the same script
leaves only the second corner's arc.

**Dragon eye, by drawing and then erasing.** A cat-eye line that stops short of
both ends of the nail and tapers to a point, like a reptile's pupil. The bar end
lays an ordinary lengthwise line for 2 s and is taken away. At 6 s it comes back
turned *crosswise* past the tip, its near edge level with the free edge, for 2 s,
and at 9 s the same at the cuticle end. That near pole stands the flakes up over
each end of the nail, which goes dark and cuts the line off.

How far the magnet's edge reaches over the nail sets the length of the slit, and
being late lengthens it:

| crosswise magnet edge | slit, rods | slit, flakes |
|---|---|---|
| 1 mm short of the nail end | 6.9 mm | 6.1 mm |
| level (as shipped) | 4.8 mm | 4.3 mm |
| 1 mm over the nail | 3.5 mm | 3.0 mm |
| level, started at 18 s instead of 6 | 14.7 mm | 6.9 mm |

![Five nails, the slit getting shorter from left to right, in both flake
models](media/dragon-eye-set.png)

*The edge going from 1 mm short to 1 mm over in half-millimetre steps. Top row
rods, bottom row flakes.*

Both particle shapes agree on the slit and disagree on the background: near black
for rods, a soft glow with a dark almond round the slit for flakes. It needs the
fast lacquer: on gel, rods leave a band across the nail.

**It works on a real hand.** It was designed here first and then done on real
nails, and the slit came out pointed at both ends. That is a report by eye, with
no photograph or measurements yet:

* **Thumb:** the background was not pure dark and looked almond-shaped, which is
  what flakes predict and rods do not.
* **Pinky:** mostly dark. Flakes do not explain that: run on a pinky-sized nail
  (8.5 × 10 mm) they still give a glow and an almond.
* **Drying:** the slit spread a little as the coat dried. With the tool gone
  nothing in this model can move the pile, so it does not reproduce that. The
  cause is open, and the lengths above are unchecked.

The crosswise holds are authored 0.5 mm off centre and turned 4°. Dead centre and
perfectly square, the field meets the middle of the line at exactly 90°, the
torque-free equilibrium described above, and rods keep a hairline that no hand
could leave.

**Locality is a property of the polish, not the tool.** This one was a
correction to what I had first written. It is tempting to think that removing
the bar is what protects the first half of the pattern — and with *every* magnet
removed there is no field, no torque, and the pile does stay put indefinitely at
any viscosity. But a *second* tool's field never actually reaches zero; it only
gets small, and in fresh polish the alignment time even at 1 mT is under a
second. A few seconds of a "local" tool therefore re-combs the **entire** nail
from its far-field tail:

| polish | far end of the nail turns through |
|---|---|
| fresh (0.35 Pa·s) | 75° — *more* than the end being worked on |
| 112 Pa·s | 2.4° |
| 767 Pa·s | 0.3° |

A small magnet only becomes a local instrument once the coat has thickened
enough that weak-field regions run out of time before they finish turning. So
multi-step techniques and lag-based techniques live in the *same* window, and
that window is the thing to learn to feel for.

On a real bottle that window starts at once. The fast lacquer preset was refit
with a starting viscosity of 30 Pa·s rather than 0.35: 0.35 is what lacquer
measures while being brushed, and a flake turning in place barely shears the
coat, which is shear-thinning, so it meets something much thicker. A strong
field still acts in milliseconds; a weak one only gets part-way in a second or
two. That matches what the bottle does — a quick pass of the round end over a
finished corner disturbs it without erasing it — and it is what lets the S-curve
be done right after painting. The refit kept the described window (response
0.99 at 5 s, 0.43 at 12 s, 0.01 at 30 s, set at 75 s), measured by turning a
100 mT field through **80°**. The first fit had used exactly 90°, which landed on
the equilibrium described above and made a thin polish look as if it set in
thirty seconds when it was still fully responsive.

**The coat starts flat.** The fast lacquer also starts *brushed*: before any
magnet, the pigment lies in the plane of the nail with its in-plane direction
spread evenly, as flake pigment does in any brushed and levelled film. Before,
every coat started pointing every which way, so an untouched nail had no sheen
at all; a real one shimmers. Every fast-lacquer technique was re-measured with
it, and the only numbers that moved are the circling bead's (above) and the
late end of the descent below.

**An open one: the descent.** Held at 5 cm for three seconds and brought in as
close as possible at about ten seconds, a real nail shows a velvet *flash* beside
the cat-eye line at the right angle, which the tool brought straight in and left
does not give. This model does not reproduce it. At 5 cm the tool's field at the
nail is 0.3 mT against 160 mT close in, so the far stage changes nothing; a
slower descent changes nothing either. A yield stress in the polish, rebuilding
after brushing, was tried and taken out: the idea was that it would stop flakes
part-way at one shared tilt, but they arrive from every side of the field and
stop on every side of it, and any yield strong enough to change the result kills
the working window above first. The cause is still open.

**Halo: a ring, from a field null.** Two bars laid tip-to-base with *like poles
facing*, so their fields oppose and there is an exact zero between them — the
one thing a single magnet never has. Near a null the field is a quadrupole, and
being divergence-free fixes its shape: the axial gradient is twice the
transverse one and opposite in sign. That leaves **B** normal to the plate under
the null and tipping over as you move away in any direction, so tilt grows with
distance from the axis and its level sets are *closed curves*. The halo is a
tilt level set — which is also why it breathes with viewing angle once set, a
different specular angle picking a different contour.

The instrument is the **standoff**, not the separation and not the strength.
Because the pair is symmetric the null rides at the bars' own height, and the
ring follows it:

| standoff | rim radius | aspect (along/across) | mean order |
|---|---|---|---|
| 1 mm | 2.4 mm | 0.37 — a slot, not a ring | 0.98 |
| 3 mm | 4.3 mm | **0.94 — roundest** | 1.00 |
| 6 mm | 5.2 mm | 1.20 | 0.98 |
| 12 mm | 5.6 mm | 1.19 | 0.78 |

Lifting opens the halo almost for free — the opposite of the single-magnet case,
where height is paid for in field strength *cubed*. Pressing down shrinks it,
and past about 3 mm flattens it: at 0 the arrangement degenerates into the
`cusp` preset, the whole plate lying flat around one dark point. The roundest
setting is also just inside the finger, so the bottom of the window is set by a
hand rather than by physics.

That it comes out anywhere near round is two effects nearly cancelling. The
quadrupole is stretched 2:1 *across* the nail by the factor above; the nail's
own arch — transverse curvature five times the longitudinal — stretches it back
*along*, because tilt is read against the local normal. Neither is round alone.
Turning the same pair to point *through* the plate gives 1.5 rather than 1.2, so
the arrangement people describe is the rounder one, and not by accident.

**Two things here contradict the rest of this section, which is why it is worth
stating.** The velvet laid first is *erased*: the pair re-combs every texel at
every workable point on the drying curve, its field being over a hundred
millitesla where the order threshold is twelve. Weaken it until some velvet
survives and the *whole nail* survives instead — there is no setting that keeps
a disc and combs the rest. And so, uniquely among the techniques here, this one
does not use the drying window at all: start it anywhere below the set point and
the result is identical. Every other scene on this page is about timing. **The
halo is geometry.**

---

## Reachability

A tool inside the finger is not a rendering nuisance — it is an arrangement that
cannot be built. This is easy to get wrong, because the nail is a thin shell and
"just under the plate" is inside the flesh. Auditing the presets found **7 of 14
with magnet material inside the finger**, up to 12.7 mm deep, and one worse
error: the Halbach bore ran its axis vertically while the finger runs
horizontally, so the finger entered through the ring *wall*. That scene claimed
something its geometry did not do.

`fingerClearance()` measures it properly — walking the capsule's axis and taking
the exact distance to the magnet body, rather than testing the magnet's corners
against the capsule, which misses a thin capsule passing through the middle of a
large face. Every preset, and every instant of every technique, is checked in the
test suite; the GUI warns live when a dragged magnet enters the finger.

Exactly one preset opts out, and it is required to say so in its own label:
`catEyeBelow` holds its wand closer than a fingertip allows, in order to isolate
which side of the plate the field arcs through.

### Why "from below" needs an unreachable standoff

Putting a magnet under the finger is not hard — you rest your fingertip on it,
and people do. Two earlier phrasings here were wrong about this: first "not
reachable on a real hand", then calling the scene a *thought experiment*, which
still implies the arrangement is imaginary. It is not. The tool is real and the
gesture is real.

What you cannot do is get it **close**. The finger is 9 mm in radius with its
axis 9.6 mm below the plate, so the pad surface sits at 18.6 mm and the wand
centre lands about **21 mm** down. Sweeping the preset's own tool through that
range:

| wand depth | clearance | fan | deg/mm | mean \|B\| |
|---|---|---|---|---|
| 8 mm | −9.0 (in flesh) | convex | +7.27 | 129 mT |
| 15 mm | −6.1 (in flesh) | convex | +2.13 | 23 mT |
| 19 mm | −2.1 (in flesh) | convex | +0.37 | 11 mT |
| **20 mm** | −1.1 | **flat** | +0.01 | 8.9 mT |
| **21 mm** | **−0.1 (just buildable)** | **concave** | −0.33 | 7.6 mT |

**The convex fan expires within a millimetre or two of where the arrangement
becomes buildable.** Two unrelated limits — one anatomical, one magnetostatic —
land on top of each other, which is the whole reason the scene is worth keeping.

**Read that narrowly: it is the FAN that expires, not the line.** Two poles
always have an N-to-S transition between them, at any distance, so the seam is
always there and the tilt always peaks on it. What distance costs is contrast
and brightness, not existence:

| wand position | tilt swing across the nail | mean \|B\| | order |
|---|---|---|---|
| 7 mm above | 62° | 224 mT | 0.97 |
| 12 mm below | 50° | 82 mT | 0.72 |
| 16 mm below | 35° | 34 mT | 0.33 |
| 21 mm below | 24° | 14 mT | 0.03 |
| 34 mm below | 7° | 2 mT | 0.00 |

The peak sits on the seam in every row. So a cat eye from below **works** — it
is broader and dimmer, and it loses the sheen-sweep reversal past 20 mm, but it
is not gone. This was got wrong here twice, in two different ways, and both are
worth naming because they are easy mistakes to repeat:

* **Judging it by pile parallelism.** That readout is a whole-nail average, and
  a broad line averages low, so it reports "velvet" for something whose profile
  plainly has a peak. For "is there a line?" the instrument is the tilt profile
  across the nail, not an aggregate.
* **Quoting the order column as if it settled the question.** `orderThreshold`
  and `orderSat` are estimates that have never been calibrated against a real
  polish (see the assumptions), so "order 0.03" means *this model expects little
  alignment here*, not *nothing happens*. Reported from a real hand: the line at
  that depth is visible and merely worse. When the model and the nail disagree
  about a constant nobody measured, the nail wins.

Two corollaries, both measured:

* **A stronger magnet cannot rescue it, ever.** Multiplying every source by a
  constant scales `|B|` everywhere and rotates it *nowhere*, so the fan gradient
  is identical at `Br = 1.3` and `Br = 20` — −0.326 in both cases. Strength buys
  order (0.000 → 0.849) and never buys the fan back. Only geometry moves it.
* **Tighter poles do restore convexity from below — and destroy the reach.** A
  3 mm pole pitch at the pad reads convex again, at **1.5 mT**. Reach falls as
  `exp(-2 pi z / lambda)`, so from below you can have the convex fan or you can
  have enough field. The pole spacing sets both, in opposite directions — which
  is also why the *large* rectangular end of a wand is the one that works from
  underneath: at 21 mm down, a 7 mm pole pitch gives 14 mT and a 20 mm pitch
  gives 59 mT.

---

## Rendering

Kajiya-Kay anisotropic specular, with the fibre tangent set directly to the
chain direction. The behaviours asked for are consequences, not special cases:

* **Standing pile, head on** — the fibre points at you, `angle(T,V) ~ 0`, and the
  reflection condition cannot be met for any light above the horizon. No sheen;
  you see between the fibres down to the base coat.
* **The same pile at grazing view and grazing light** — both angles approach 90
  degrees, their sum reaches `pi`, and the sheen switches on. Reverse velvet.
* Albedo is modulated by concentration, so bunching reads as a bright line.
* Where the field is too weak to align anything, the directional sheen gives way
  to a dull isotropic glitter.

Base coat, sheen colour and flake body colour are independently adjustable. A
simple analytic clear top coat (GGX + Fresnel) sits over everything — it is not
a photoreal environment render.

**Performance.** Rendering runs at display rate; the field solve does not. Every
change marks the scene dirty and solves at most once per frame — at reduced nail
resolution while something is being dragged, then again at full resolution once
the drag settles. At 96x64 (6305 texels) a solve is 25-60 ms depending on the
magnets.

---

## UI

* Orbit camera, translate/rotate gizmos on magnets and on the nail
  (<kbd>W</kbd> / <kbd>E</kbd>, <kbd>Esc</kbd> to deselect).
* <kbd>Ctrl</kbd> snaps **onto** round numbers — whole millimetres, and 15° about
  the world axes. Rotation is absolute, matching what translation always did:
  three's own `rotationSnap` quantises the drag *delta*, so a tool sitting at 7°
  would step to 22° and 37° and never reach a round angle at all, which is the
  wrong default when what you want is the seam square to the nail.
  <kbd>Ctrl</kbd>+<kbd>Shift</kbd> keeps the relative behaviour, for turning
  something already square by an exact 15°.
* Add / duplicate / delete magnets; per-magnet shape, size, `Br`, and flip N-S.
* **Snap helper** (toggleable): drag a magnet near another's pole face and it
  snaps flush, auto-oriented to the polarity that actually attracts. The
  polarity rule falls out of the geometry — whichever face you approach, the
  attracting arrangement always leaves both magnetisation vectors pointing the
  same way (N-S-N-S up the stack).
* **Magnet opacity** and a finger toggle: a magnet held over the nail
  necessarily sits between the camera and the thing you are trying to look at,
  so being able to ghost it is not a luxury.
* **Presets** (15): classic cat eye (seam lengthwise), the same seam turned
  across the nail, cat eye from below (convex fan), reverse velvet by horseshoe
  and by disc clamp, an end-magnetised bar across the nail, a horseshoe with the
  nail in the flat-field region, velvet from a wand held back, a disc above
  producing a dark umbra with a bright rim, a Halbach bore and quadrupole, a
  linear Halbach, a like-poles cusp with a field null on the plate, a sphere,
  and a pre-patterned striped tool.
* **The clock** (`Polish & time`): play / pause, scrub, restart the take, cure
  now, and a clock-speed multiplier so the interesting part of the drying curve
  does not take three real minutes to reach. Polish type (regular or gel),
  fresh viscosity, drying time constant, set point, pigment susceptibility and
  saturation, and flake size spread are all exposed — the model's structure is
  derived but its constants are estimates, so they are knobs.
  Scrubbing the clock **restarts the coat and replays**, because the pile has
  memory: where it ends up depends on the whole history, not on where the tool
  happens to be now. That is the entire point of the time axis.
* **Per-magnet motion**: still, spin, orbit, or waypoints with hold times and
  per-stop lift and turn — plus an in-hand window, so a tool can be picked up
  and put down mid-take.
* **Techniques**: the settle control, glass bead by spinning and by circling,
  the two-stage S-curve, the dragon eye, pulling a wide field into a tight line as it sets, the
  halo — a ring from an opposed pair's field null — and the same S-curve on gel
  for comparison.
* **Readouts**: `|B|` at centre, min/max/mean, spread %, mean tilt from normal
  and tilt spread, mean alignment order, fibre fan kind and gradient, equivalent
  mirror focal length, and which way the sheen will sweep. With the clock
  running it also reports elapsed time, current viscosity, the pile's response
  time *at the field the nail is actually in*, and a plain-language regime; and
  it warns whenever a tool has been dragged inside the finger.
* **Unwrapped nail view** alongside the 3D one, with the same finish model
  evaluated head-on (eye directly over each texel), plus raw data channels
  (`|B|`, tilt, concentration, order, chain direction).

---

## Soft iron (`src/core/softIron.js`)

Every magnet above carries a **prescribed** magnetisation, which is why their
fields simply add. Iron does not: its magnetisation is *induced* by the field it
sits in, and its own field is part of that field, so the answer depends on
itself and has to be solved rather than evaluated.

This is the mechanism behind a shaped tool. Stick a steel star on a wand and the
star becomes the magnet, with a pole at every point — the pattern on the nail
comes from the iron, not from the thing underneath it.

The body is diced into cubic cells, each replaced by an **equal-volume sphere**,
which is the one shape whose exterior field is exactly a point dipole — so the
cells reuse the existing sphere kernel and no new field maths enters. With
`j = mu0 M` and `b = mu0 H` both in tesla, each cell obeys

```
j_i = chi (b_applied + SUM_{k != i} b_ik - j_i / 3)
```

where the `-j_i/3` is the cell's own demagnetising field, taken analytically.
Rearranged, a single isolated cell gives `j = 3 chi / (3 + chi) * b0` — precisely
the textbook answer for a sphere in a uniform field. **The one-cell case is
exact**, and it is the anchor the tests are built on.

### The "heart magnet", which is the whole point

![A V-shaped steel wire held over the nail under a plain cylinder magnet, and
the heart-shaped field pattern it produces](media/v-makes-a-heart.jpg)

*The tool is the thin steel **V** lying over the nail; the disc above it is the
plain cylinder magnet, drawn translucent. The panel on the right is the field
over the plate: two lobes, a dark cleft down the middle, closing to a point.
Nothing in the tool is heart-shaped.*

The tools sold for this — "magnet for cat eye gel, heart" — are a plain
cylinder magnet with a length of steel wire stuck on the front. **The wire is
not a magnet.** It has no field of its own; it carries the cylinder's flux out
to wherever its tips are. That is induced magnetisation and nothing else, which
is why the solver above had to exist before any of this could be drawn.

**And the wire is not bent into a heart. It is bent into a V.** Two short prongs
at an angle, and that is the entire tool. The heart is not the wire's outline
re-emitted — it is a *level set of the field*, and the level set of two angled
poles happens to be heart-shaped.

Measured, `|B|` that the wire adds over the plate, across the nail at each row:

| row | x = −4.2 | −2.6 | **0** | +2.6 | +4.2 | |
|---|---|---|---|---|---|---|
| y = +3 | 0.126 | 0.064 | **0.017** | 0.064 | 0.126 | cleft |
| y = +1 | 0.079 | 0.103 | **0.022** | 0.103 | 0.079 | cleft |
| y = −1 | 0.035 | 0.090 | **0.018** | 0.090 | 0.035 | cleft |
| y = −4 | 0.010 | 0.021 | **0.036** | 0.021 | 0.010 | **cusp** |

Two arms with a dark cleft straight down the middle, closing to a single bright
point at the bottom. That is a heart, and nothing in the tool is heart-shaped.

**Bending the wire into an actual heart does the opposite.** A closed loop fills
its own middle: at `y = +2`, where the V reads 0.020 on the axis against 0.093
at the lobes, a heart-shaped wire reads **0.149 on the axis against 0.055** —
a bright disc, not an outline. "Bend it into the shape you want" is exactly the
wrong intuition for these tools, and the sandbox says so in numbers.

A wire is a `wire` magnet whose `magnetParts` are cylinder segments along a bent
centre-line, so containment, dicing, drawing and the finger-clearance walk all
keep working with no special case. Shapes are `vee`, `heart`, `ring`, `star` and
`line`, at any size and thickness — so the claim above can be checked rather
than taken on trust.

One more thing the numbers show: with 0.8 mm wire, **every cell saturates**. A
thin wire has little cross-section, so it runs out of flux capacity at once and
cannot carry more however strong the magnet behind it. Thicker wire carries more
and blurs the pattern; thinner draws a sharper one and delivers less. That trade
is the real design problem these tools have.

### Why it is solved and not iterated

Sweeping the cells until they settle is the obvious approach, and it works while
they are far apart. It fails once they are not. The gain is nearly 3 for iron,
each neighbour couples back at order 0.16, and past some coordination the
iteration matrix has an eigenvalue above 1. Measured: a radius-4 sphere settles
at 2 mm cells and **runs away to 39.7 T per cell at 1.3 mm**. Under-relaxation
cannot rescue it — damped Jacobi steps to `1 + w(lambda - 1)`, which exceeds 1
for *any* positive `w` when `lambda` does. So the coupling is assembled as a
matrix and solved directly, and saturation is handled as an active set: solve,
clamp what came out past `Bs`, move those cells to the right-hand side as known
sources, solve again until the set stops changing.

### Accuracy, stated rather than hoped for

Against the exact sphere, the mean magnetisation is good to about **10%**, and
that is the floor. Per shell, the interior cells come out **44–58% high** and the
surface shell **27% low**; they largely cancel, which is why the aggregate is
respectable and the local values are not. Refining does not help — the error
sits near 8% from 1.6 mm down to 0.95 mm, because it is a near-field *modelling*
error, not a discretisation one: a sphere is only a good stand-in for a cube at
a distance, and nearest neighbours are not at a distance. Getting past this
needs Newell's exact prism-to-prism demagnetising tensor.

What *is* solid: the single cell is exact, the far field is a dipole of the right
strength to within 20%, shape anisotropy falls out of the coupling rather than
being told to it (a rod along the field beats the same rod across it), rotating
the body and rotating the field agree to 3 decimals, and saturation clamps.

One number worth having: a 4 mm steel cube on a 1.3 T block sees 482 mT and
reaches **1.37 T, about 64% of saturation** — so "anything touching neodymium
saturates" is not true, and the linear answer `chi * b` would have been 480 T.

---

## Assumptions and limits

* **Fixed magnetisation.** `mu_r ~ 1.05`, so no demagnetising or mutual-
  magnetisation solve. Fine for NdFeB, wrong for soft iron.
* **The horseshoe yoke is soft iron**, drawn but not charged. Real bent magnets
  leak at the corners; this model does not.
* **Inside a magnet the solver returns H, not B.** Field-line tracing stops at
  magnet surfaces for that reason.
* **`forceOnMagnet` samples are nudged into the target's own body.** That only
  matters for exactly-coincident faces, where the external field is discontinuous
  precisely on the sample plane.
* **The finish model is an assumption, not a derivation.** Concentration as a
  power of normalised `|B|` is a stand-in for up-gradient drift; the exponent is
  a slider precisely so it can be tuned against real photos. (With the clock
  running the alignment threshold is no longer assumed — it emerges from the
  drying time — but the rheology it emerges from is itself a model.)
* **The polish parameters are plausible, not measured.** `chi`, `Bsat`,
  `flakeRadius`, the fresh viscosity and the drying time constant are all
  order-of-magnitude estimates for nail lacquer and iron-oxide effect pigment.
  The *structure* of the model is derived; the constants are not calibrated
  against any particular polish, and every one is exposed as a slider for that
  reason. Absolute times should be read as "about right", relative ones and the
  scalings (`k ∝ B²/eta`, transport `∝ a²`) as the real content.
* **Flakes are modelled as nematic rods by default, not discs.** A platelet
  strictly has an easy *plane*, not an easy axis. This is **the most
  consequential assumption in the module**: the industrial literature for this
  pigment distinguishes mono-axial orientation (static field, one axis
  constrained) from bi-axial orientation (time-dependent field, the platelet
  planarised in two), and a rod cannot tell those apart. `particle: 'flake'`
  models the platelet, and the two disagree on every technique that works by
  *changing the field direction*, the glass bead included. See
  [Rods vs flakes](#rods-vs-flakes).
* **No hydrodynamic interaction between flakes.** Each flake responds
  independently. `polish.chaining` adds an optional cooperative term, but note
  the provenance caveat in its section: effect pigment is surface treated to
  disperse, and the patents covering this operation describe individually free
  particles fixed by binder cure, with no chaining mentioned.
* **No soft-iron pole pieces.** Solving for induced magnetisation in a high-`mu`
  body is a different solver, not an addition to this one.
* **No persistence, no accounts**, by design.

## Layout

```
src/core/      physics + finish, dependency free, runs headless
  rect.js        charged rectangle, closed form
  disc.js        charged disc via elliptic integrals
  quadrature.js  brute-force reference integrators (validation only)
  magnet.js      magnet types -> charged pole faces
  field.js       superposition, streamlines, forces, nulls
  nail.js        doubly-curved surface patch -> UV grid, finger clearance
  finish.js      B -> tilt / concentration / order / fan
  dynamics.js    flake ensembles, viscosity, the time axis
  motion.js      scripted magnet motion (the operator's hand)
  snap.js        snap-together helper
  softIron.js    induced magnetisation in soft iron (solved, not evaluated)
  presets.js     scene presets (still lifes)
  techniques.js  scenes with motion and a clock
src/ui/        three.js renderer, shader, GUI
tests/         326 tests
```

---

## Sources

The finish taxonomy (cat eye / velvet / reverse velvet) and the technique
details — magnet held close for a crisp line, held parallel and farther back for
a diffused all-over velvet — follow how nail technicians describe them:

* [Cat eye & velvet nails: what's the difference & how are they created? — Scratch](https://www.scratchmagazine.co.uk/feature/technique/cat-eye-velvet-nails-what-how/)
* [Magnet placement for cat eye nails — Erica's ATA](https://ericasata.com/blogs/news/cat-eye-nails-guide-how-magnet-placement-changes-the-final-look)
* [Velvet vs. cat eye nails — sNails](https://www.snailsnails.com/blogs/trendy-tips/velvet-vs-cat-eye-nails)

The pigment physics — platelet-shaped magnetic particles held in a liquid
binder, oriented by an applied field and then fixed by curing, and the
mono-axial / bi-axial distinction that the rod approximation above cannot
represent — follows the patent literature covering exactly that operation:

* [Apparatuses and processes for producing optical effect layers comprising oriented non-spherical magnetic or magnetizable pigment particles — US10737526](https://patents.google.com/patent/US10737526B2/en)
* [Apparatuses and processes … — US10981401](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10981401)
* [Assemblies and processes for producing optical effect layers comprising oriented non-spherical oblate magnetic or magnetizable pigment particles — US11065906](https://patents.justia.com/patent/11065906)
* [Cosmetic pigment coating and method of application in nail polish — US5470562](https://patents.google.com/patent/US5470562A/en)
