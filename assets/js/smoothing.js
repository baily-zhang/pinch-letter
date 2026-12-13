// One Euro filter: steady when the hand is still, quick when it moves.

const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

export function createPointSmoother({ minCutoff = 1.6, beta = 12, dCutoff = 1 } = {}) {
  let prev = null;
  let deriv = null;
  let time = 0;
  return {
    reset() {
      prev = null;
    },
    /** points: [{x,y,z}] in normalized units; now: milliseconds */
    filter(points, now) {
      if (!prev || prev.length !== points.length) {
        prev = points.map((p) => ({ x: p.x, y: p.y, z: p.z || 0 }));
        deriv = points.map(() => ({ x: 0, y: 0 }));
        time = now;
        return prev;
      }
      const dt = Math.min(Math.max((now - time) / 1000, 1 / 240), 0.2);
      time = now;
      const ad = alpha(dCutoff, dt);
      prev = points.map((p, i) => {
        const d = deriv[i];
        d.x += ad * ((p.x - prev[i].x) / dt - d.x);
        d.y += ad * ((p.y - prev[i].y) / dt - d.y);
        const a = alpha(minCutoff + beta * Math.hypot(d.x, d.y), dt);
        return {
          x: prev[i].x + a * (p.x - prev[i].x),
          y: prev[i].y + a * (p.y - prev[i].y),
          z: p.z || 0,
        };
      });
      return prev;
    },
  };
}
