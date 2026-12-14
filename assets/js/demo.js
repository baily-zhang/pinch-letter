// Synthetic hands for demo mode (no camera, no model). Also used to test the
// whole gesture → effect pipeline.

// Open left hand as it appears in a mirrored view: thumb points to the centre.
// Units are "palm heights", origin at the wrist, y down.
const OPEN = [
  [0, 0],
  [0.36, -0.2], [0.66, -0.42], [0.92, -0.58], [1.16, -0.72],
  [0.3, -0.98], [0.4, -1.4], [0.47, -1.68], [0.53, -1.93],
  [0.02, -1.02], [0.01, -1.5], [0.0, -1.82], [-0.01, -2.1],
  [-0.24, -0.95], [-0.33, -1.38], [-0.4, -1.67], [-0.46, -1.93],
  [-0.48, -0.8], [-0.66, -1.1], [-0.78, -1.33], [-0.89, -1.55],
];
const TIP = [8, 12, 16, 20];

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const mix = (a, b, t) => a + (b - a) * t;

export function pose(finger, amount) {
  const pts = OPEN.map(([x, y]) => ({ x, y }));
  if (finger < 0 || amount <= 0) return pts;
  const tip = TIP[finger];
  const meet = {
    x: mix(OPEN[4][0], OPEN[tip][0], 0.55),
    y: mix(OPEN[4][1], OPEN[tip][1], 0.4),
  };
  // Bend the chosen finger and reach the thumb toward it.
  [[tip - 2, 0.25], [tip - 1, 0.6], [tip, 1], [2, 0.2], [3, 0.6], [4, 1]].forEach(([i, weight]) => {
    pts[i].x = mix(pts[i].x, meet.x, amount * weight);
    pts[i].y = mix(pts[i].y, meet.y, amount * weight);
  });
  return pts;
}

/**
 * `frame(now)` returns hands in the same shape as the real tracker, expressed in
 * an already-mirrored 16:9 (or portrait) virtual frame.
 */
export function createDemo({ interval = 1500 } = {}) {
  const order = [0, 1, 2, 4, 5, 6, 7, 3]; // slot indexes: I love you so much ♥ ✿ 💋
  let start = null;
  return {
    reset() {
      start = null;
    },
    frame(now, aspect) {
      start ??= now + 900;
      const elapsed = now - start;
      const step = Math.floor(elapsed / interval);
      const t = (elapsed % interval) / interval;
      const slot = elapsed < 0 ? -1 : order[step % order.length];
      const amount = t < 0.3 ? ease(t / 0.3) : t < 0.55 ? 1 : t < 0.8 ? ease((0.8 - t) / 0.25) : 0;

      const portrait = aspect < 1;
      const palm = portrait ? 0.1 : 0.185; // in frame heights
      return ['left', 'right'].map((side, handIndex) => {
        const active = slot >= 0 && Math.floor(slot / 4) === handIndex;
        const dir = side === 'left' ? 1 : -1;
        const cx = side === 'left' ? 0.24 : 0.76;
        const cy = (portrait ? 0.68 : 0.82) + Math.sin(now / 700 + handIndex * 2) * 0.008;
        const points = pose(active ? slot % 4 : -1, active ? amount : 0).map((p) => ({
          x: cx + (p.x * dir * palm) / aspect,
          y: cy + p.y * palm,
          z: 0,
        }));
        return { side, points };
      });
    },
  };
}
