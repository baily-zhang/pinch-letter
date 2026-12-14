// Kiss prints, floating hearts, growing flowers, word pops and the finale banner.
// Everything is drawn procedurally; there are no image assets.

const FONT = 'Poppins, ui-rounded, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOut = (t) => 1 - (1 - t) ** 3;

function seeded(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/** A lipstick print: two lip shapes with creases scraped out. */
function makeLips() {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 380;
  const c = canvas.getContext('2d');
  const rand = seeded(20261213);

  const fill = c.createRadialGradient(300, 210, 20, 300, 200, 300);
  fill.addColorStop(0, '#d9102f');
  fill.addColorStop(0.75, '#c20a2b');
  fill.addColorStop(1, 'rgba(190,10,45,0.75)');
  c.fillStyle = fill;

  c.beginPath(); // upper lip
  c.moveTo(22, 178);
  c.bezierCurveTo(95, 135, 150, 45, 225, 48);
  c.bezierCurveTo(262, 50, 276, 92, 300, 94);
  c.bezierCurveTo(324, 92, 340, 46, 380, 46);
  c.bezierCurveTo(455, 46, 505, 138, 580, 172);
  c.bezierCurveTo(490, 168, 430, 148, 370, 162);
  c.bezierCurveTo(330, 172, 270, 174, 230, 162);
  c.bezierCurveTo(165, 146, 105, 172, 22, 178);
  c.fill();
  c.beginPath(); // lower lip
  c.moveTo(34, 190);
  c.bezierCurveTo(120, 188, 180, 178, 235, 192);
  c.bezierCurveTo(280, 203, 325, 203, 370, 192);
  c.bezierCurveTo(430, 176, 500, 186, 570, 184);
  c.bezierCurveTo(490, 270, 420, 338, 298, 340);
  c.bezierCurveTo(185, 340, 110, 270, 34, 190);
  c.fill();

  c.globalCompositeOperation = 'destination-out';
  c.lineCap = 'round';
  for (let x = 40; x < 570; x += 9 + rand() * 12) {
    const lean = (x - 300) * 0.28;
    const top = 40 + rand() * 120;
    const length = 40 + rand() * 190;
    c.strokeStyle = `rgba(0,0,0,${0.25 + rand() * 0.6})`;
    c.lineWidth = 1 + rand() * 4.5;
    c.beginPath();
    c.moveTo(x, top);
    c.quadraticCurveTo(x + lean * 0.3 + (rand() - 0.5) * 18, top + length / 2, x + lean, top + length);
    c.stroke();
  }
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = `rgba(0,0,0,${0.2 + rand() * 0.6})`;
    c.beginPath();
    c.arc(rand() * 600, rand() * 380, rand() * 2.6, 0, Math.PI * 2);
    c.fill();
  }
  return canvas;
}

export function heartPath(ctx, x, y, size) {
  const s = size / 2;
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.85);
  ctx.bezierCurveTo(x - s * 1.55, y - s * 0.15, x - s * 0.75, y - s * 1.25, x, y - s * 0.4);
  ctx.bezierCurveTo(x + s * 0.75, y - s * 1.25, x + s * 1.55, y - s * 0.15, x, y + s * 0.85);
  ctx.closePath();
}

export function flowerHead(ctx, x, y, r, petal, turn = 0) {
  ctx.fillStyle = petal;
  for (let i = 0; i < 5; i++) {
    const a = turn + (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a) * r * 0.58, y + Math.sin(a) * r * 0.58, r * 0.56, r * 0.42, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ee86c1';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.2, 0, Math.PI * 2);
  ctx.fill();
}

const HEART_COLORS = ['#ffffff', '#f7b4d8', '#c8b6f7', '#9d5c7d', '#f48fb1'];
const PETALS = ['#f8a8da', '#f6b8e4', '#f293cf'];

export function createEffects() {
  const lips = makeLips();
  let kissAt = null;
  let hearts = [];
  let flowers = null;
  let pops = [];
  let banner = null;
  let duoAt = null;
  let duoUntil = 0;
  let duoBeats = [0, 0]; // when each digit last jumped
  let stickers = [];

  /** A big 6 and 7 riding on the two palms. */
  function drawSixSeven(ctx, now, duo, W, H, unit) {
    if (duoAt === null) return;
    const age = now - duoAt;
    if (now > duoUntil) {
      duoAt = null;
      return;
    }
    ['6', '7'].forEach((digit, i) => {
      const at = duo?.[i] ?? { x: W * (i ? 0.7 : 0.3), y: H * 0.5 };
      const jump = 1 - clamp01((now - duoBeats[i]) / 260); // 1 on the beat
      const pop = easeOut(clamp01(age / 220)) * (1 + 0.45 * jump);
      ctx.save();
      ctx.globalAlpha = clamp01((duoUntil - now) / 300);
      ctx.translate(at.x, at.y - (70 + 40 * jump) * unit);
      ctx.rotate((i ? 1 : -1) * 0.22 * jump);
      ctx.font = `700 ${150 * unit * pop}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 12 * unit;
      ctx.strokeStyle = '#fff';
      ctx.strokeText(digit, 0, 0);
      ctx.fillStyle = i ? '#f37fb8' : '#6cc6f5';
      ctx.fillText(digit, 0, 0);
      ctx.restore();
    });
  }

  function drawStickers(ctx, now, H, unit) {
    stickers = stickers.filter((s) => now - s.born < 2400);
    for (const s of stickers) {
      const t = (now - s.born) / 1000;
      if (t < 0) continue;
      ctx.save();
      ctx.globalAlpha = clamp01((2.4 - t) / 0.5);
      // Thrown up from below, then falls back under gravity.
      ctx.translate(s.x + s.vx * t, H + s.size + s.vy * t + H * 0.55 * t * t);
      ctx.rotate(s.spin * t);
      ctx.font = `${s.size}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#000';
      ctx.fillText(s.emoji, 0, 0);
      ctx.restore();
    }
  }

  function throwStickers(emoji, now, W, H, unit) {
    for (let i = 0; i < 16; i++) {
      stickers.push({
        emoji,
        born: now + Math.random() * 300,
        x: W * (0.1 + Math.random() * 0.8),
        vx: (Math.random() - 0.5) * W * 0.25,
        vy: -H * (0.95 + Math.random() * 0.45),
        spin: (Math.random() - 0.5) * 7,
        size: (46 + Math.random() * 56) * unit,
      });
    }
  }

  function drawKiss(ctx, now, face, W, H) {
    if (kissAt === null) return;
    const age = now - kissAt;
    if (age > 2600) {
      kissAt = null;
      return;
    }
    const stamp = easeOut(clamp01(age / 160));
    const alpha = clamp01(age / 90) * clamp01((2600 - age) / 700);
    let x = W / 2;
    let y = H * 0.45;
    let width = Math.min(W, H) * 0.55;
    let angle = -0.32;
    if (face) {
      const [rightEye, leftEye, nose, mouth, rightEar, leftEar] = face;
      x = (nose.x + mouth.x) / 2;
      y = (nose.y + mouth.y) / 2 - Math.abs(mouth.y - nose.y) * 0.3;
      width = Math.hypot(leftEar.x - rightEar.x, leftEar.y - rightEar.y) * 1.3;
      const [a, b] = leftEye.x < rightEye.x ? [leftEye, rightEye] : [rightEye, leftEye];
      angle += Math.atan2(b.y - a.y, b.x - a.x);
    }
    const height = (width * lips.height) / lips.width;
    const print = (dx, dy, scale, rot, a) => {
      ctx.save();
      ctx.globalAlpha = alpha * a;
      ctx.translate(x + dx, y + dy);
      ctx.rotate(rot);
      ctx.scale(scale, scale);
      ctx.drawImage(lips, -width / 2, -height / 2, width, height);
      ctx.restore();
    };
    print(width * 0.5, -height * 0.42, 0.55 * (1.35 - stamp * 0.35), angle - 0.2, 0.5);
    print(0, 0, 1.35 - stamp * 0.35, angle, 0.86);
  }

  function spawnHearts(now, W, H, unit, origin) {
    const count = origin ? 44 : 64;
    for (let i = 0; i < count; i++) {
      const burst = origin ? Math.random() * Math.PI * 2 : 0;
      const force = origin ? (90 + Math.random() * 280) * unit : 0;
      hearts.push({
        born: now + (origin ? 0 : Math.random() * 1600),
        x: origin ? origin.x : Math.random() * W,
        y: origin ? origin.y : H + 30 * unit,
        vx: Math.cos(burst) * force,
        vy: origin ? Math.sin(burst) * force - 80 * unit : -(H * (0.2 + Math.random() * 0.25)),
        size: (14 + Math.random() * 32) * unit,
        color: HEART_COLORS[i % HEART_COLORS.length],
        sway: Math.random() * Math.PI * 2,
        life: origin ? 1800 : 3200,
      });
    }
  }

  function drawHearts(ctx, now, unit) {
    hearts = hearts.filter((h) => now - h.born < h.life);
    for (const h of hearts) {
      const age = now - h.born;
      if (age < 0) continue;
      const t = age / 1000;
      ctx.save();
      ctx.globalAlpha = clamp01(age / 200) * clamp01((h.life - age) / 600) * 0.92;
      ctx.fillStyle = h.color;
      heartPath(ctx, h.x + h.vx * t * (1 - t / 5) + Math.sin(t * 3 + h.sway) * 14 * unit, h.y + h.vy * t, h.size);
      ctx.fill();
      ctx.restore();
    }
  }

  function growFlowers(now, W, unit) {
    const count = Math.max(12, Math.round(W / (52 * unit)));
    flowers = {
      born: now,
      stems: Array.from({ length: count }, (_, i) => ({
        x: ((i + 0.2 + Math.random() * 0.6) / count) * W,
        height: (60 + Math.random() * 130) * unit,
        radius: (17 + Math.random() * 15) * unit,
        delay: Math.random() * 500,
        lean: (Math.random() - 0.5) * 40 * unit,
        petal: PETALS[i % PETALS.length],
        turn: Math.random() * 6,
      })),
    };
  }

  function drawFlowers(ctx, now, H, unit) {
    if (!flowers) return;
    const age = now - flowers.born;
    if (age > 6200) {
      flowers = null;
      return;
    }
    ctx.save();
    ctx.globalAlpha = clamp01((6200 - age) / 900);
    ctx.lineCap = 'round';
    for (const f of flowers.stems) {
      const grow = easeOut(clamp01((age - f.delay) / 1100));
      if (!grow) continue;
      const sway = Math.sin(now / 600 + f.turn) * 5 * unit;
      const top = { x: f.x + (f.lean + sway) * grow, y: H - f.height * grow };
      const bend = { x: f.x - f.lean * 0.4, y: H - f.height * grow * 0.55 };
      ctx.strokeStyle = '#69c3e2';
      ctx.fillStyle = '#69c3e2';
      ctx.lineWidth = 3 * unit;
      ctx.beginPath();
      ctx.moveTo(f.x, H + 4);
      ctx.quadraticCurveTo(bend.x, bend.y, top.x, top.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse((f.x + bend.x) / 2 + 8 * unit, (H + bend.y) / 2, 10 * unit * grow, 4.5 * unit * grow, -0.6, 0, Math.PI * 2);
      ctx.fill();
      flowerHead(ctx, top.x, top.y, f.radius * clamp01((grow - 0.35) / 0.65), f.petal, f.turn);
    }
    ctx.restore();
  }

  function drawPops(ctx, now, unit) {
    pops = pops.filter((p) => now - p.born < 1150);
    for (const p of pops) {
      const age = now - p.born;
      const grow = easeOut(clamp01(age / 260));
      ctx.save();
      ctx.globalAlpha = clamp01((1150 - age) / 420);
      ctx.font = `700 ${(24 + 34 * grow) * unit}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 6 * unit;
      ctx.strokeStyle = p.ink === 'light' ? 'rgba(255,255,255,0.9)' : 'rgba(60,40,70,0.4)';
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = 8 * unit;
      const y = p.y + (20 - 42 * grow - age * 0.012) * unit;
      ctx.strokeText(p.text, p.x, y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, y);
      ctx.restore();
    }
  }

  function drawBanner(ctx, now, W, H, unit) {
    if (!banner) return;
    const age = now - banner.born;
    if (age > 6500) {
      banner = null;
      return;
    }
    const { to, sentence, from } = banner;
    ctx.save();
    ctx.globalAlpha = clamp01(age / 400) * clamp01((6500 - age) / 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = 64 * unit;
    ctx.font = `700 ${size}px ${FONT}`;
    size *= Math.min(1, (W * 0.86) / ctx.measureText(sentence).width);
    const y = H * 0.74 + (1 - easeOut(clamp01(age / 500))) * 30 * unit;
    ctx.shadowColor = 'rgba(70,10,35,0.7)';
    ctx.shadowBlur = 18 * unit;
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillText(sentence, W / 2, y);
    ctx.font = `500 ${24 * unit}px ${FONT}`;
    if (to) ctx.fillText(`to ${to}`, W / 2, y - size * 0.85);
    if (from) ctx.fillText(`— ${from}`, W / 2, y + size * 0.9);
    ctx.restore();
  }

  return {
    get kissing() {
      return kissAt !== null;
    },
    kiss: (now) => (kissAt = now),
    hearts: spawnHearts,
    flowers: growFlowers,
    pop: (pop) => pops.push(pop),
    banner: (data) => (banner = data),
    sixSeven(now, until) {
      duoAt ??= now;
      duoUntil = until;
    },
    beat: (index, now) => (duoBeats[index] = now),
    stickers: throwStickers,
    clear() {
      kissAt = null;
      hearts = [];
      flowers = null;
      pops = [];
      banner = null;
      duoAt = null;
      stickers = [];
    },
    draw(ctx, { now, face, unit, duo }) {
      const { width: W, height: H } = ctx.canvas;
      drawKiss(ctx, now, face, W, H);
      drawFlowers(ctx, now, H, unit);
      drawHearts(ctx, now, unit);
      drawPops(ctx, now, unit);
      drawBanner(ctx, now, W, H, unit);
      drawSixSeven(ctx, now, duo, W, H, unit);
      drawStickers(ctx, now, H, unit);
    },
  };
}
