// The landing page's stage: two cartoon hands pinch out the words of a letter.
// Synthetic hands, so no camera and no model. Tap a fingertip to hear its word.
import { createAudio } from './audio.js';
import { PRESETS, SLOTS } from './config.js';
import { pose } from './demo.js';
import { lang } from './i18n.js';
import { silhouette } from './render/hands.js';
import { heartPath } from './render/effects.js';

const canvas = document.getElementById('hands');
const ctx = canvas.getContext('2d');
const line = document.getElementById('sentence');
const audio = createAudio();
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

const INK = '#17121f';
const FONT = 'Poppins, ui-rounded, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
// Label colour and text colour for each finger, index to pinky, left then right.
const COLORS = ['#ffffff', '#ff4fa3', '#6ad7ff', '#ffd93d', '#ffffff', '#d4ff3a', '#ff9ad1', '#ffb08a'];
const textOn = (i) => (COLORS[i] === '#ff4fa3' ? '#ffffff' : INK);
const ICONS = { kiss: '💋', hearts: '♥︎', flowers: '✿' };
const CHAINS = [[2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

const preset = PRESETS.find((p) => p.id === (lang === 'zh' ? 'like-zh' : 'love-en')) ?? PRESETS[0];
const order = preset.words.map((word, i) => (word ? i : -1)).filter((i) => i >= 0);
const spans = new Map(order.map((i) => {
  const span = document.createElement('span');
  span.textContent = preset.words[i];
  span.style.setProperty('--c', COLORS[i]);
  span.style.setProperty('--t', textOn(i));
  line.append(span);
  return [i, span];
}));

const layer = () => {
  const c = document.createElement('canvas');
  return { c, x: c.getContext('2d') };
};
const mask = layer();
const ink = layer();
const fill = layer();

let ratio = 1;
let wide = true;
let active = null; // { slot, start, told, spoken }
let next = 0;
let restAt = 900;
let flights = [];
let hearts = [];
let anchors = [];
let visible = true;

function resize() {
  ratio = Math.min(devicePixelRatio || 1, 2);
  const { width, height } = canvas.getBoundingClientRect();
  for (const c of [canvas, mask.c, ink.c, fill.c]) {
    c.width = Math.round(width * ratio);
    c.height = Math.round(height * ratio);
  }
  wide = width >= 900;
}

/** The two hands in canvas pixels for this moment. */
function hands(now, amount) {
  const { width: W, height: H } = canvas;
  const palm = wide ? Math.min(H * 0.215, W * 0.098) : Math.min(W * 0.17, H * 0.105);
  return [0, 1].map((side) => {
    const dir = side ? -1 : 1;
    const cx = W * (wide ? (side ? 0.835 : 0.165) : side ? 0.73 : 0.27);
    const cy = H - (wide ? 40 : 108) * ratio + Math.sin(now / 900 + side * 2.4) * palm * 0.05;
    const tilt = dir * (wide ? 0.12 : 0.04) + Math.sin(now / 1300 + side) * 0.02;
    const mine = active && Math.floor(active.slot / 4) === side;
    return pose(mine ? active.slot % 4 : -1, mine ? amount : 0).map((p) => {
      const x = p.x * dir * palm;
      const y = p.y * palm;
      return { x: cx + x * Math.cos(tilt) - y * Math.sin(tilt), y: cy + x * Math.sin(tilt) + y * Math.cos(tilt) };
    });
  });
}

/** Flat cartoon hands: hard shadow, ink outline, solid colour, a shine on each finger. */
function paint(list, unit) {
  const { width: W, height: H } = canvas;
  mask.x.clearRect(0, 0, W, H);
  mask.x.fillStyle = mask.x.strokeStyle = '#fff';
  mask.x.lineCap = mask.x.lineJoin = 'round';
  for (const points of list) silhouette(mask.x, points, 1);

  const stamp = (target, style) => {
    target.x.globalCompositeOperation = 'source-over';
    target.x.clearRect(0, 0, W, H);
    target.x.drawImage(mask.c, 0, 0);
    target.x.globalCompositeOperation = 'source-in';
    target.x.fillStyle = style;
    target.x.fillRect(0, 0, W, H);
  };
  const two = fill.x.createLinearGradient(0, 0, W, 0);
  two.addColorStop(0.5, '#ffd93d');
  two.addColorStop(0.5, '#ff7ab8');
  stamp(ink, INK);
  stamp(fill, two);

  ctx.drawImage(ink.c, 8 * ratio, 10 * ratio);
  const k = 3.5 * ratio;
  for (let i = 0; i < 8; i++) ctx.drawImage(ink.c, Math.cos((i * Math.PI) / 4) * k, Math.sin((i * Math.PI) / 4) * k);
  ctx.drawImage(fill.c, 0, 0);

  for (const points of list) {
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(23, 18, 31, 0.28)';
    ctx.lineWidth = 2 * unit;
    ctx.beginPath();
    for (const chain of CHAINS) {
      ctx.moveTo(points[0].x, points[0].y);
      chain.forEach((i) => ctx.lineTo(points[i].x, points[i].y));
    }
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = INK;
    for (const chain of CHAINS) {
      for (const i of chain.slice(0, -1)) {
        ctx.beginPath();
        ctx.arc(points[i].x, points[i].y, 3.4 * unit, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

/** A word as a sticker: rounded, outlined, with a hard shadow. */
function chip(text, x, y, size, slot, tilt = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.font = `700 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = Math.max(ctx.measureText(text).width + size * 0.8, size * 1.6);
  const h = size * 1.55;
  const box = (dx, dy) => {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-w / 2 + dx, -h / 2 + dy, w, h, h / 2);
    else ctx.rect(-w / 2 + dx, -h / 2 + dy, w, h);
  };
  box(3 * ratio, 4 * ratio);
  ctx.fillStyle = INK;
  ctx.fill();
  box(0, 0);
  ctx.fillStyle = COLORS[slot];
  ctx.fill();
  ctx.lineWidth = 2.5 * ratio;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.fillStyle = textOn(slot);
  ctx.fillText(text, 0, size * 0.04);
  ctx.restore();
}

function begin(slot, now, spoken = false) {
  active = { slot, start: now, told: false, spoken };
}

function tell(now) {
  const { slot, spoken } = active;
  active.told = true;
  const from = anchors[slot];
  const span = spans.get(slot);
  if (spoken) {
    audio.chime(slot);
    audio.say(preset.words[slot] || '', { mode: 'system' });
  }
  if (!span || !from) return;
  const to = span.getBoundingClientRect();
  const box = canvas.getBoundingClientRect();
  flights.push({ slot, from, born: now, to: { x: (to.x + to.width / 2 - box.x) * ratio, y: (to.y + to.height / 2 - box.y) * ratio } });
}

function burst(now) {
  const { width: W, height: H } = canvas;
  for (let i = 0; i < 46; i++) {
    hearts.push({
      born: now + Math.random() * 500,
      x: W * (0.15 + Math.random() * 0.7),
      drift: (Math.random() - 0.5) * 60 * ratio,
      rise: H * (0.35 + Math.random() * 0.5),
      size: (10 + Math.random() * 22) * ratio,
      color: ['#ff4fa3', '#d4ff3a', '#6ad7ff', '#ffd93d', '#ffffff'][i % 5],
    });
  }
}

/** Where a fingertip's sticker sits: a little beyond the tip. */
function anchorFor(points, tip, unit) {
  const end = points[tip];
  const base = points[tip - 2];
  const len = Math.hypot(end.x - base.x, end.y - base.y) || 1;
  return { x: end.x + ((end.x - base.x) / len) * 34 * unit, y: end.y + ((end.y - base.y) / len) * 34 * unit };
}

function frame(now) {
  const { width: W, height: H } = canvas;
  let amount = 0;
  if (active) {
    const t = (now - active.start) / 950;
    amount = t < 0.36 ? (t / 0.36) ** 0.7 : t < 0.6 ? 1 : Math.max(0, (1 - t) / 0.4);
    if (!active.told && t >= 0.36) tell(now);
    if (t >= 1) {
      active = null;
      restAt = now + 160;
    }
  } else if (!still && now >= restAt) {
    if (next < order.length) begin(order[next++], now);
    else {
      burst(now);
      next = 0;
      restAt = now + 3600;
      setTimeout(() => spans.forEach((s) => s.classList.remove('on')), 3000);
    }
  }

  ctx.clearRect(0, 0, W, H);
  const list = hands(now, amount);
  const unit = ratio * (wide ? 1 : 0.7);
  paint(list, unit);

  const size = (wide ? 24 : 21) * unit;
  anchors = [];
  SLOTS.forEach((slot, i) => {
    const points = list[slot.hand === 'left' ? 0 : 1];
    const at = anchorFor(points, slot.tip, unit);
    // Neighbouring fingertips sit close: lift the middle finger's sticker clear.
    if (i % 4 === 1) at.y -= size * 0.55;
    anchors[i] = at;
    ctx.fillStyle = COLORS[i];
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5 * unit;
    ctx.beginPath();
    ctx.arc(points[slot.tip].x, points[slot.tip].y, 7 * unit, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    const text = preset.words[i] || ICONS[preset.effects[i]];
    if (text) chip(text, at.x, at.y, size, i, (i % 2 ? 1 : -1) * 0.07);
  });

  flights = flights.filter((f) => {
    const t = (now - f.born) / 620;
    if (t >= 1) {
      spans.get(f.slot).classList.add('on');
      return false;
    }
    const e = 1 - (1 - t) ** 3;
    const x = f.from.x + (f.to.x - f.from.x) * e;
    const y = f.from.y + (f.to.y - f.from.y) * e - Math.sin(Math.PI * t) * 70 * ratio;
    chip(preset.words[f.slot], x, y, 24 * ratio * (1 + 0.35 * Math.sin(Math.PI * t)), f.slot, Math.sin(Math.PI * t * 2) * 0.2);
    return true;
  });

  hearts = hearts.filter((h) => now - h.born < 2600);
  for (const h of hearts) {
    const t = (now - h.born) / 2600;
    if (t < 0) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (1 - t) * 2);
    ctx.fillStyle = h.color;
    heartPath(ctx, h.x + h.drift * t, H + h.size - h.rise * (1 - (1 - t) ** 2), h.size);
    ctx.fill();
    ctx.lineWidth = 2 * ratio;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();
  }
}

function loop(now) {
  if (visible) frame(now);
  requestAnimationFrame(loop);
}

canvas.addEventListener('pointerdown', (event) => {
  const box = canvas.getBoundingClientRect();
  const x = (event.clientX - box.x) * ratio;
  const y = (event.clientY - box.y) * ratio;
  const hit = anchors.findIndex((a) => Math.hypot(a.x - x, a.y - y) < 40 * ratio);
  if (hit < 0) return;
  audio.unlock();
  begin(hit, performance.now(), true);
  if (still) requestAnimationFrame(animateOnce);
});

/** With reduced motion there is no loop; draw just the tapped pinch. */
function animateOnce(now) {
  frame(now);
  if (active || flights.length) requestAnimationFrame(animateOnce);
}

new ResizeObserver(() => {
  resize();
  if (still) frame(0);
}).observe(canvas);
resize();
if (still) {
  spans.forEach((span) => span.classList.add('on'));
  frame(0);
} else {
  new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(canvas);
  requestAnimationFrame(loop);
}
