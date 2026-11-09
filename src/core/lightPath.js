// Where the movable light sits, and the track it travels.
//
// Three paths:
//
//   linear  a straight line at fixed height. What a strip light or a window
//           does, and the textbook way to read a mirror array's curvature:
//           translate the source and watch which way the highlight runs. A
//           convex array (magnet below) moves its sheen with the source; a
//           concave one (magnet above) moves it against.
//   sweep   an arc, rocking back and forth about a chosen azimuth.
//   orbit   the same arc taken all the way round.
//
// Azimuth is measured FROM THE FREE EDGE: 0 puts the light straight out in
// front of the nail tip, +/-pi behind the cuticle, +/-pi/2 out to the sides.
// `distance` is the horizontal radius only, so distance 0 with a positive
// height puts the light directly overhead.
//
// THE ARC PATHS ARE ELLIPSES, not circles. `distance` is the semi-axis along
// the nail (the direction azimuth 0 points), and `aspect` scales the
// perpendicular one, so aspect 1 is the circle the arc modes used to be.
// `ellipseAngle` then turns the whole figure in the horizontal plane.
//
// This matters because a strip light overhead, a window, and a ring light are
// all different SHAPES of source, and the finish reads them differently - an
// axially symmetric pile answers a circling light with no change at all, while
// an elliptical one makes the halo breathe once per half turn. The degenerate
// cases are the useful landmarks: aspect 1 is a circle, aspect 0 collapses the
// figure onto a line through the nail, and everything between is a source that
// is closer on one axis than the other.
//
// One consequence to keep in mind: on an ellipse the path parameter is no
// longer the geometric bearing. Equal steps in `param` are equal steps in the
// PARAMETRIC angle, which on a squashed figure crowd together near the long
// ends - so an auto-moving light slows down where the ellipse is widest. That
// is what an off-centre source actually does, but it does mean the `azimuth`
// readout is a parameter rather than a compass reading unless aspect is 1.

export const wrapPi = (x) => {
  const t = (x + Math.PI) % (2 * Math.PI);
  return (t < 0 ? t + 2 * Math.PI : t) - Math.PI;
};

/**
 * @param {object} L      light settings
 * @param {number[]} c    nail centre in world space
 * @param {number} param  azimuth in radians for the arc modes, or a normalised
 *                        -1..1 position along the line for the linear one
 */
export function lightPosition(L, c, param) {
  if (L.mode === 'linear') {
    const dx = Math.cos(L.lineAngle);
    const dy = Math.sin(L.lineAngle);
    const s = param * L.travel;
    // Travel along (dx, dy), offset sideways along the perpendicular (-dy, dx).
    return [
      c[0] + dx * s - dy * L.lineOffset,
      c[1] + dy * s + dx * L.lineOffset,
      c[2] + L.height,
    ];
  }
  // Ellipse in the horizontal plane: `distance` along the azimuth-0 axis,
  // scaled by `aspect` on the perpendicular one, then turned by ellipseAngle.
  // Both default so that an unset light is exactly the old circle.
  const b = L.distance;
  const a = L.distance * (L.aspect ?? 1);
  const u = Math.sin(param) * a;
  const v = Math.cos(param) * b;
  const th = L.ellipseAngle ?? 0;
  const ct = Math.cos(th);
  const st = Math.sin(th);
  return [
    c[0] + u * ct - v * st,
    c[1] + u * st + v * ct,
    c[2] + L.height,
  ];
}

/** The mode's parameter at normalised path position u in [-1, 1]. */
export function lightParamAt(L, u) {
  if (L.mode === 'linear') return u;
  if (L.mode === 'orbit') return u * Math.PI;
  return wrapPi(L.centre + u * L.sweep);
}

/** Advance the animation and return the mode's current parameter. */
export function stepLight(L, dt) {
  if (!L.auto) return L.mode === 'linear' ? L.linearT : L.azimuth;

  L.phase = wrapPi(L.phase + dt * L.speed);
  // Orbit runs all the way round; the other two rock back and forth.
  const u = L.mode === 'orbit' ? L.phase / Math.PI : Math.sin(L.phase);

  if (L.mode === 'linear') {
    L.linearT = u;
    return u;
  }
  L.azimuth = lightParamAt(L, u);
  return L.azimuth;
}

/**
 * Where a FIXED light sits: the same azimuth / height / distance convention as
 * the main light's circle, without any path. Azimuth 0 is in front of the free
 * edge, +/-pi behind the cuticle.
 */
export function fixedLightPosition(F, c) {
  return lightPosition({
    mode: 'orbit', distance: F.distance, height: F.height, aspect: 1, ellipseAngle: 0,
  }, c, F.azimuth);
}
