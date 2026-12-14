// Draws the hands: a glossy "jelly" sheen, thin landmark lines and finger words.
// All points arrive already mapped to canvas pixels.

const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];
const FINGERS = [
  { chain: [1, 2, 3, 4], width: 0.36 },
  { chain: [5, 6, 7, 8], width: 0.27 },
  { chain: [9, 10, 11, 12], width: 0.27 },
  { chain: [13, 14, 15, 16], width: 0.26 },
  { chain: [17, 18, 19, 20], width: 0.23 },
];
const PALM = [0, 1, 2, 5, 9, 13, 17];
const FONT = 'Poppins, ui-rounded, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

export const palmLength = (p) => Math.hypot(p[9].x - p[0].x, p[9].y - p[0].y);

export function silhouette(ctx, points, scale) {
  const p = points.map((q) => ({ x: q.x * scale, y: q.y * scale }));
  const palm = palmLength(p);
  ctx.beginPath();
  PALM.forEach((i, n) => (n ? ctx.lineTo(p[i].x, p[i].y) : ctx.moveTo(p[i].x, p[i].y)));
  ctx.closePath();
  ctx.lineWidth = palm * 0.24;
  ctx.fill();
  ctx.stroke();
  for (const { chain, width } of FINGERS) {
    for (let s = 0; s < chain.length - 1; s++) {
      ctx.beginPath();
      ctx.moveTo(p[chain[s]].x, p[chain[s]].y);
      ctx.lineTo(p[chain[s + 1]].x, p[chain[s + 1]].y);
      ctx.lineWidth = palm * width * (1 - s * 0.1);
      ctx.stroke();
    }
  }
}

function highlights(ctx, points, scale) {
  const p = points.map((q) => ({ x: q.x * scale, y: q.y * scale }));
  const palm = palmLength(p);
  ctx.shadowColor = '#fff';
  for (const { chain, width } of FINGERS) {
    const w = palm * width;
    const a = p[chain[0]];
    const b = p[chain[3]];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // Shift toward the upper-left light source, across the finger.
    let nx = -(b.y - a.y) / len;
    let ny = (b.x - a.x) / len;
    if (nx + ny > 0) [nx, ny] = [-nx, -ny];
    ctx.beginPath();
    chain.slice(1).forEach((i, n) => {
      const x = p[i].x + nx * w * 0.2;
      const y = p[i].y + ny * w * 0.2;
      n ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.lineWidth = w * 0.14;
    ctx.shadowBlur = w * 0.28;
    ctx.stroke();
  }
  const glow = ctx.createRadialGradient(p[2].x, p[2].y, 0, p[2].x, p[2].y, palm * 0.4);
  glow.addColorStop(0, 'rgba(255,255,255,0.55)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.shadowBlur = 0;
  ctx.fillStyle = glow;
  ctx.fillRect(p[2].x - palm, p[2].y - palm, palm * 2, palm * 2);
}

export function createHandRenderer() {
  const layer = () => {
    const canvas = document.createElement('canvas');
    return { canvas, ctx: canvas.getContext('2d') };
  };
  const mask = layer();
  const work = layer();
  const shine = layer();
  const SCALE = 0.5;

  function gloss(ctx, hands) {
    const { width, height } = ctx.canvas;
    const w = Math.ceil(width * SCALE);
    const h = Math.ceil(height * SCALE);
    for (const { canvas } of [mask, work, shine]) {
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    }

    const m = mask.ctx;
    m.clearRect(0, 0, w, h);
    m.save();
    m.fillStyle = m.strokeStyle = '#fff';
    m.lineCap = m.lineJoin = 'round';
    m.shadowColor = '#fff';
    m.shadowBlur = 5;
    for (const points of hands) silhouette(m, points, SCALE);
    m.restore();

    const stamp = (paint, mode, alpha) => {
      const t = work.ctx;
      t.globalCompositeOperation = 'source-over';
      t.clearRect(0, 0, w, h);
      t.drawImage(mask.canvas, 0, 0);
      t.globalCompositeOperation = 'source-in';
      paint(t);
      ctx.save();
      ctx.globalCompositeOperation = mode;
      ctx.globalAlpha = alpha;
      ctx.drawImage(work.canvas, 0, 0, width, height);
      ctx.restore();
    };
    // Soft-light the hand with itself for contrast, then tint it pink.
    stamp((t) => t.drawImage(ctx.canvas, 0, 0, w, h), 'soft-light', 0.85);
    stamp((t) => {
      t.fillStyle = '#ff7fa8';
      t.fillRect(0, 0, w, h);
    }, 'soft-light', 0.7);

    const s = shine.ctx;
    s.clearRect(0, 0, w, h);
    s.save();
    s.strokeStyle = '#fff';
    s.lineCap = s.lineJoin = 'round';
    for (const points of hands) highlights(s, points, SCALE);
    s.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.6;
    ctx.drawImage(shine.canvas, 0, 0, width, height);
    ctx.restore();
  }

  function lines(ctx, points, unit) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = 1.5 * unit;
    ctx.beginPath();
    for (const [a, b] of BONES) {
      ctx.moveTo(points[a].x, points[a].y);
      ctx.lineTo(points[b].x, points[b].y);
    }
    ctx.stroke();
    ctx.beginPath();
    for (const p of points) {
      ctx.moveTo(p.x + 2.6 * unit, p.y);
      ctx.arc(p.x, p.y, 2.6 * unit, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
  }

  /** Where the word for a fingertip sits: a little beyond the tip. */
  function labelAnchor(points, tip, unit) {
    const end = points[tip];
    const base = points[tip - 2];
    const len = Math.hypot(end.x - base.x, end.y - base.y) || 1;
    return {
      x: end.x + ((end.x - base.x) / len) * 30 * unit,
      y: end.y + ((end.y - base.y) / len) * 30 * unit,
    };
  }

  function word(ctx, text, x, y, size, color, ink) {
    ctx.save();
    ctx.font = `600 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (ink === 'light') {
      ctx.shadowColor = 'rgba(255,255,255,0.95)';
      ctx.shadowBlur = size * 0.3;
      ctx.lineWidth = size * 0.14;
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    } else {
      ctx.shadowColor = 'rgba(40,20,40,0.55)';
      ctx.shadowBlur = size * 0.35;
      ctx.lineWidth = size * 0.1;
      ctx.strokeStyle = 'rgba(60,40,70,0.35)';
    }
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  return { gloss, lines, labelAnchor, word };
}
