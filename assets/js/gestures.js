// Pure gesture logic: no DOM, so it can be unit tested with `node --test`.

const TIPS = [8, 12, 16, 20]; // index, middle, ring, pinky
const ENTER = 0.36; // thumb-to-tip distance / palm length that counts as a pinch
const EXIT = 0.55; // must open past this before the same pinch can fire again
const DEPTH_GATE = 0.65; // too far apart in 3D: only overlapping on screen

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

/** Distance from thumb tip to each fingertip, relative to the palm length. */
export function pinchRatios(points) {
  const palm = dist(points[0], points[9]) || 1;
  return TIPS.map((tip) => dist(points[4], points[tip]) / palm);
}

const planar = (points) => points.map((p) => ({ x: p.x, y: p.y }));

/**
 * `flat` are image-plane points, which separate neighbouring fingers far better
 * than the estimated 3D ones; `world` (optional) rules out mere overlap.
 */
export function pinchScores(flat, world) {
  const screen = pinchRatios(planar(flat));
  if (!world) return screen;
  return pinchRatios(world).map((depth, i) => (depth > DEPTH_GATE ? Infinity : screen[i] * 0.7 + depth * 0.3));
}

/**
 * Tracks one hand. `update` returns the finger (0-3) that has just been pinched,
 * or -1. A pinch must show in 2 of the last 3 frames (a single blurred frame is
 * tolerated), and only the closest finger counts.
 */
export function createPinchDetector({ cooldownMs = 250 } = {}) {
  let held = -1;
  let open = 0;
  let recent = [];
  let lastFire = -Infinity;

  return {
    get held() {
      return held;
    },
    reset() {
      held = -1;
      open = 0;
      recent = [];
    },
    update(flat, now, world) {
      const scores = pinchScores(flat, world);
      let best = 0;
      for (let i = 1; i < scores.length; i++) if (scores[i] < scores[best]) best = i;

      if (held !== -1) {
        open = scores[held] > EXIT ? open + 1 : 0;
        // Moving straight to another finger releases at once; opening takes 2 frames.
        const moved = best !== held && scores[best] <= ENTER && scores[held] > EXIT;
        if (open < 2 && !moved) return -1;
        held = -1;
        open = 0;
        recent = [];
      }
      recent = [...recent.slice(-2), scores[best] <= ENTER ? best : -1];
      if (scores[best] > ENTER || recent.filter((f) => f === best).length < 2) return -1;
      if (now - lastFire < cooldownMs) return -1;
      held = best;
      lastFire = now;
      return best;
    },
  };
}

/**
 * Two-hand heart: index tips touch, thumb tips touch, index above thumb.
 * `a` and `b` are 21 points each in the same isotropic screen space.
 */
export function isHeartShape(a, b) {
  const palm = (dist(a[0], a[9]) + dist(b[0], b[9])) / 2 || 1;
  const indexGap = dist(a[8], b[8]) / palm;
  const thumbGap = dist(a[4], b[4]) / palm;
  const height = ((a[4].y + b[4].y) / 2 - (a[8].y + b[8].y) / 2) / palm;
  return indexGap < 0.6 && thumbGap < 0.6 && height > 0.45;
}

/** Fires once after the heart shape has been held for `holdMs`. */
export function createHeartDetector({ holdMs = 350, cooldownMs = 4000 } = {}) {
  let since = null;
  let fired = false;
  let lastFire = -Infinity;
  return (shape, now) => {
    if (!shape) {
      since = null;
      fired = false;
      return false;
    }
    since ??= now;
    if (fired || now - since < holdMs || now - lastFire < cooldownMs) return false;
    fired = true;
    lastFire = now;
    return true;
  };
}
