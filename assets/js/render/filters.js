// Three small face filters, placed from the six face-detector keypoints.
import { flowerHead, heartPath } from './effects.js';

export function drawFilter(ctx, name, face) {
  if (!face || name === 'none') return;
  const [rightEye, leftEye, , mouth, rightEar, leftEar] = face;
  // Order eyes and ears left-to-right on screen so mirroring does not matter.
  const [a, b] = leftEye.x < rightEye.x ? [leftEye, rightEye] : [rightEye, leftEye];
  const [earA, earB] = leftEar.x < rightEar.x ? [leftEar, rightEar] : [rightEar, leftEar];
  const gap = Math.hypot(b.x - a.x, b.y - a.y);
  if (gap < 4) return;
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const width = Math.max(Math.hypot(earB.x - earA.x, earB.y - earA.y), gap * 1.8);

  ctx.save();
  // Work in a face-aligned frame: origin between the eyes, +y toward the chin.
  ctx.translate(mid.x, mid.y);
  ctx.rotate(angle);
  const mouthY = (mouth.x - mid.x) * -Math.sin(angle) + (mouth.y - mid.y) * Math.cos(angle);

  if (name === 'blush') {
    for (const side of [-1, 1]) {
      const x = side * gap * 0.68;
      const y = mouthY * 0.55;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, gap * 0.45);
      glow.addColorStop(0, 'rgba(255,90,125,0.55)');
      glow.addColorStop(1, 'rgba(255,90,125,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - gap * 0.45, y - gap * 0.45, gap * 0.9, gap * 0.9);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = gap * 0.025;
      ctx.lineCap = 'round';
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(x + i * gap * 0.11 + gap * 0.035, y - gap * 0.06);
        ctx.lineTo(x + i * gap * 0.11 - gap * 0.035, y + gap * 0.06);
        ctx.stroke();
      }
    }
  } else if (name === 'glasses') {
    ctx.lineWidth = gap * 0.07;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#ff4f87';
    for (const side of [-1, 1]) {
      heartPath(ctx, side * gap * 0.52, gap * 0.04, gap * 0.82);
      ctx.fillStyle = 'rgba(255,120,165,0.32)';
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-gap * 0.14, -gap * 0.05);
    ctx.quadraticCurveTo(0, -gap * 0.17, gap * 0.14, -gap * 0.05);
    ctx.stroke();
  } else if (name === 'crown') {
    const count = 9;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1) - 0.5;
      const x = t * width * 1.12;
      const y = -gap * 1.22 + t * t * gap * 1.7;
      ctx.fillStyle = '#7fcf9a';
      ctx.beginPath();
      ctx.ellipse(x + gap * 0.12, y + gap * 0.04, gap * 0.16, gap * 0.07, -0.5, 0, Math.PI * 2);
      ctx.fill();
      flowerHead(ctx, x, y, gap * (i % 2 ? 0.17 : 0.23), i % 2 ? '#fff1f8' : '#f8a8da', i);
    }
  }
  ctx.restore();
}
