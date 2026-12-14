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
  let wanted = -1; // a second finger pinched while the first still counts as held

  return {
    get held() {
      return held;
    },
    get wanted() {
      return wanted;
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
      wanted = -1;

      if (held !== -1) {
        open = scores[held] > EXIT ? open + 1 : 0;
        // Moving straight to another finger releases at once; opening takes 2 frames.
        const moved = best !== held && scores[best] <= ENTER && scores[held] > EXIT;
        if (open < 2 && !moved) {
          if (best !== held && scores[best] <= ENTER) wanted = best;
          return -1;
        }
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
export function isHeartShape(a, b, { gap = 0.6, lift = 0.45 } = {}) {
  const palm = (dist(a[0], a[9]) + dist(b[0], b[9])) / 2 || 1;
  const indexGap = dist(a[8], b[8]) / palm;
  const thumbGap = dist(a[4], b[4]) / palm;
  const height = ((a[4].y + b[4].y) / 2 - (a[8].y + b[8].y) / 2) / palm;
  return indexGap < gap && thumbGap < gap && height > lift;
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

/**
 * "Six seven": both palms seesaw, one up while the other goes down.
 * Feed `[left, right]` palm heights (in palm lengths, ordered by screen x), or
 * null when two hands are not visible. Returns true when it has swung enough.
 */
export function createSeesawDetector({ swing = 0.8, beatSwing = 0.4, travel = 0.4, flipsNeeded = 3, cooldownMs = 3000 } = {}) {
  let history = [];
  let direction = 0;
  let extreme = 0;
  let flips = 0;
  let lastFlip = -Infinity;
  let lastSeen = -Infinity;
  let lastFire = -Infinity;
  let latched = false; // recognised: every swing is now a beat
  let beat = null;

  const restart = () => {
    history = [];
    direction = 0;
    flips = 0;
    latched = false;
  };
  const range = (i) => Math.max(...history.map((h) => h[i])) - Math.min(...history.map((h) => h[i]));

  return {
    get flips() {
      return flips;
    },
    /** 0 (left) or 1 (right) on the frame where that palm turns at the top, else null. */
    get beat() {
      return beat;
    },
    /** True while a count is building, so other gestures can stand aside. */
    counting: (now) => flips >= 2 && now - lastFlip < 800 && range(1) >= travel && range(2) >= travel,
    update(heights, now) {
      beat = null;
      if (!heights) {
        if (now - lastSeen > 400) restart();
        return false;
      }
      lastSeen = now;
      if (latched && now - lastFlip > 900) {
        latched = false;
        flips = 0; // swings already answered must not fire again
      }
      const [a, b] = heights;
      history.push([now, a, b]);
      while (now - history[0][0] > 1200) history.shift();

      const d = a - b;
      if (history.length === 1) extreme = d;
      if (direction === 0) {
        if (Math.abs(d - extreme) < swing / 2) return false;
        direction = Math.sign(d - extreme);
        extreme = d;
        return false;
      }
      if ((d - extreme) * direction > 0) extreme = d;
      else if ((extreme - d) * direction > (latched ? beatSwing : swing)) {
        direction = -direction; // a turn towards +1 means the left palm was on top
        extreme = d;
        flips = now - lastFlip < 800 ? flips + 1 : 1;
        lastFlip = now;
        // Both hands drifting down together is lowering them, not a beat.
        const [, pa, pb] = history.find(([at]) => at >= now - 400);
        if (latched && Math.abs(a + b - pa - pb) / 2 < 1) beat = direction > 0 ? 0 : 1;
      }
      // Each hand has to move by itself, so waving one hand does not count.
      if (latched || flips < flipsNeeded || now - lastFire < cooldownMs) return false;
      if (range(1) < travel || range(2) < travel) return false;
      lastFire = now;
      flips = 0;
      latched = true;
      beat = direction > 0 ? 0 : 1;
      return true;
    },
  };
}

/**
 * Hands on their way down make shapes that look like pinches. Feed every frame's
 * landmarks in frame pixels; false while the palm is dropping fast.
 */
export function createSteadyGate({ windowMs = 250, travel = 0.8 } = {}) {
  let trail = [];
  return {
    reset() {
      trail = [];
    },
    update(flat, now) {
      const { x, y } = flat[9];
      const size = Math.hypot(x - flat[0].x, y - flat[0].y) || 1;
      trail.push([now, x, y]);
      while (now - trail[0][0] > windowMs) trail.shift();
      // Raising and lowering only: pinching while drifting sideways must still work.
      return trail.every(([, , py]) => Math.abs(y - py) <= travel * size);
    },
  };
}

/**
 * A hand on its way up is half closed, and its thumb brushes past fingertips.
 * So a pinch only counts from a hand that has been there a moment and keeps at
 * least two of its other fingers apart from the thumb.
 */
export function createPinchGuard({ settleMs = 350 } = {}) {
  let since = null;
  return {
    reset() {
      since = null;
    },
    /** Call on every frame the hand is seen. */
    see(now) {
      since ??= now;
    },
    /** Why the pinch of `finger` should not count, or '' if it should. */
    refuses(flat, finger, now, world) {
      if (since === null || now - since < settleMs) return 'new';
      const apart = pinchScores(flat, world).filter((score, i) => i !== finger && score > EXIT).length;
      return apart < 2 ? 'closed' : '';
    },
  };
}

/** Are the thumb and fingertips (normalised 0..1) really inside the picture? */
export function tipsInFrame(points, margin = 0.01) {
  return [4, 8, 12, 16, 20].every(
    (i) => points[i].x > margin && points[i].x < 1 - margin && points[i].y > margin && points[i].y < 1 - margin,
  );
}
