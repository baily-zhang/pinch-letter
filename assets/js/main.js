// App controller: camera → tracker → gestures → one canvas.
import { createAudio } from './audio.js';
import { dongbeiScene } from './dongbei.js';
import { createInviteGate, lastShown, showInvite } from './invite.js';
import { nextStep, songSettings, splitLine } from './song-lines.js';
import { PLACEHOLDER, SONGS, createSongPlayer, linesBox, renderSongPanel, songDefaults } from './songs.js';
import { CameraError, createCamera, isInAppBrowser } from './camera.js';
import { DEFAULTS, EFFECT_ICON, FILTERS, LIMITS, SLOTS } from './config.js';
import { createDemo } from './demo.js';
import {
  createHeartDetector,
  createPinchDetector,
  createPinchGuard,
  pinchScores,
  createSeesawDetector,
  createSteadyGate,
  isHeartShape,
  tipsInFrame,
} from './gestures.js';
import { lang, t } from './i18n.js';
import { decodeLetter, encodeLetter, sentenceOf } from './letter.js';
import { el, renderPanel } from './panel.js';
import { createRecorder } from './recorder.js';
import { createEffects } from './render/effects.js';
import { createDjLights } from './render/dj.js';
import { drawFilter } from './render/filters.js';
import { createHandRenderer, palmLength } from './render/hands.js';
import { createPointSmoother } from './smoothing.js';
import { createFootSpotter } from './sticker.js';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d');
const video = $('video');
const nameInput = $('nameInput');
const params = new URLSearchParams(location.search);
const embed = params.has('embed');
const debug = params.has('debug');
// app/?songs: each finger plays a stretch of a video picked by the visitor.
const songsMode = params.has('songs');
const defaults = songsMode ? songDefaults(DEFAULTS) : DEFAULTS;
const settingsKey = songsMode ? 'pl-songs' : 'pl-settings';

// ---- state ------------------------------------------------------------------

function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(settingsKey)) ?? {};
  } catch {
    /* private mode or bad data */
  }
  const merged = { ...structuredClone(defaults), ...saved };
  for (const key of ['words', 'effects']) {
    if (!Array.isArray(merged[key]) || merged[key].length !== 8) merged[key] = [...defaults[key]];
  }
  if (songsMode) songSettings(merged, defaults);
  merged.mirror ??= true;
  return merged;
}

function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

const settings = embed ? { ...structuredClone(defaults), mirror: true } : loadSettings();
const save = () => !embed && remember(settingsKey, JSON.stringify(settings));

let received = songsMode ? null : decodeLetter(location.hash); // a letter someone sent us
const letter = { to: '', from: '' };
try {
  letter.from = localStorage.getItem('pl-from') ?? '';
} catch {
  /* private mode */
}
if (received) Object.assign(letter, { to: received.to, from: received.from });

/** The pieces of the line that is up, in the order they are to be pinched. */
function pieces() {
  const typed = splitLine(settings.songLines[settings.set]);
  return typed.length ? typed : PLACEHOLDER;
}
const words = () => {
  if (songsMode) return Array.from({ length: 8 }, (_, i) => pieces()[i] ?? '');
  return received ? received.words : settings.words;
};
const effectsOf = () => (received ? received.effects : settings.effects);

let source = null; // 'camera' | 'demo'
let handTracker = null;
let faceTracker = null;
let modelsRequested = false;
let lastVideoTime = -1;
let frameCount = 0;
let handsSeenAt = 0;
let progress = 0;
const discovered = new Set();
let labels = Array(8).fill(null);
let finaleTimer = 0;

const newHand = () => ({ norm: null, raw: null, world: null, seen: 0, smoother: createPointSmoother(), pinch: createPinchDetector(), gate: createSteadyGate(), guard: createPinchGuard() });
const hands = { left: newHand(), right: newHand() };
const heart = createHeartDetector();
const seesaw = createSeesawDetector();
const footSpotter = createFootSpotter();
let footCheckedAt = 0;
let handCount = '0 kept 0'; // for ?debug
// While an effect plays (and the hands come down), gestures stay quiet.
let calmUntil = 0;
const calm = (now, ms) => (calmUntil = Math.max(calmUntil, now + ms));
// While hands are doing 6-7 or a heart, or a foot is on show, the finger words step aside.
let sixSevenUntil = 0;
let heartUntil = 0;
const face = { norm: null, seen: 0, smoother: createPointSmoother({ minCutoff: 1.2, beta: 6 }) };

const audio = createAudio();
const player = songsMode ? createSongPlayer(audio) : null;
const dj = songsMode ? createDjLights() : null;
const invite = songsMode && !embed ? createInviteGate({ songs: SONGS, lastShown: debug ? 0 : lastShown() }) : null;
const effects = createEffects();
const renderer = createHandRenderer();
const demo = createDemo();
const recorder = createRecorder(canvas, () => audio.stream);
const camera = createCamera(video, {
  onEnded: () => source === 'camera' && restartCamera(),
});

// ---- geometry ---------------------------------------------------------------

let scale = 1; // canvas pixels per CSS pixel
let unit = 1; // drawing unit that follows the screen size

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  scale = Math.min(window.devicePixelRatio || 1, 2, 1920 / Math.max(w, h));
  const width = Math.round(w * scale);
  const height = Math.round(h * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  unit = Math.min(1.4, Math.max(embed ? 0.5 : 0.7, Math.min(w, h) / 800)) * scale;
}

/** Where the (cover-fitted) video frame lands on the canvas. */
function viewport() {
  const { width: W, height: H } = canvas;
  if (source !== 'camera' || !video.videoWidth) return { ox: 0, oy: 0, dw: W, dh: H, mirror: false };
  const s = Math.max(W / video.videoWidth, H / video.videoHeight);
  const dw = video.videoWidth * s;
  const dh = video.videoHeight * s;
  return { ox: (W - dw) / 2, oy: (H - dh) / 2, dw, dh, mirror: settings.mirror };
}

const toCanvas = (view) => (p) => ({
  x: view.ox + (view.mirror ? 1 - p.x : p.x) * view.dw,
  y: view.oy + p.y * view.dh,
  z: (p.z || 0) * view.dw,
});

// ---- tracking ---------------------------------------------------------------

function loadModels() {
  if (modelsRequested) return;
  modelsRequested = true;
  import('./tracker.js')
    .then(async ({ createHandTracker, createFaceTracker }) => {
      handTracker = await createHandTracker();
      faceTracker = await createFaceTracker().catch((error) => {
        console.error(error);
        toast(t('faceFailed'));
        return null;
      });
    })
    .catch((error) => {
      console.error(error);
      modelsRequested = false;
      toast(t('modelFailed'), 6000);
    });
}

/** Which of our two hand slots each detection belongs to. */
function assignSides(found, now) {
  const screenX = (d) => (settings.mirror ? 1 - d.points[0].x : d.points[0].x);
  if (found.length === 2 && found[0].side === found[1].side) {
    const [a, b] = [...found].sort((p, q) => screenX(p) - screenX(q));
    a.side = settings.mirror ? 'left' : 'right';
    b.side = settings.mirror ? 'right' : 'left';
  } else if (found.length === 1) {
    // Handedness can flicker for a frame; stay with the hand that was just there.
    const [only] = found;
    const other = only.side === 'left' ? 'right' : 'left';
    const near = (side) => {
      const h = hands[side];
      return h.norm && now - h.seen < 250 && Math.hypot(h.norm[0].x - only.points[0].x, h.norm[0].y - only.points[0].y) < 0.1;
    };
    if (!near(only.side) && near(other)) only.side = other;
  }
  return found;
}

/** Feeds detections in, returns true when there is fresh data to read gestures from. */
function track(now) {
  let found;
  if (source === 'demo') {
    found = demo.frame(now, canvas.width / canvas.height);
  } else {
    if (!video.videoWidth || video.currentTime === lastVideoTime) return false;
    lastVideoTime = video.currentTime;
    frameCount++;
    if (faceTracker && (settings.filter !== 'none' || effects.kissing) && frameCount % 2 === 0) {
      const points = faceTracker.detect(video, now);
      if (points) {
        face.norm = face.smoother.filter(points, now);
        face.seen = now;
      }
    }
    if (!handTracker) return false;
    const raw = handTracker.detect(video, now);
    const seen = footSpotter.real(raw, video, video.videoWidth, video.videoHeight, now);
    handCount = `${raw.length} kept ${seen.length}`;
    if (debug) {
      if (seen.length < raw.length) logEvent('footDropped', { hands: raw.length - seen.length });
      looks.push(now);
      if (now - looks[0] >= 2000) {
        logEvent('fps', { fps: +((looks.length - 1) / ((now - looks[0]) / 1000)).toFixed(1), recording: recorder.recording });
        looks = [];
      }
    }
    found = assignSides(seen, now);
  }
  for (const { side, points, world } of found) {
    const hand = hands[side];
    // Demo poses are exact, so smoothing would only add lag.
    hand.norm = source === 'demo' ? points : hand.smoother.filter(points, now);
    hand.raw = points;
    hand.world = world ?? null;
    hand.seen = now;
    handsSeenAt = now;
  }
  return true;
}

function expire(now) {
  for (const hand of Object.values(hands)) {
    if (hand.norm && now - hand.seen > 220) {
      hand.norm = null;
      hand.smoother.reset();
      hand.pinch.reset();
      hand.guard.reset();
      hand.pending = null;
    }
  }
  if (face.norm && now - face.seen > 400) {
    face.norm = null;
    face.smoother.reset();
  }
}

/** Palm centres of two hands as [leftmost, rightmost] heights, for "6 7". */
function palmHeights(w, h) {
  const { left, right } = hands;
  if (!left.raw || !right.raw || !left.norm || !right.norm) return null;
  const palms = [left.raw, right.raw].map((p) => ({
    x: ((p[0].x + p[9].x) / 2) * w,
    y: ((p[0].y + p[9].y) / 2) * h,
    size: Math.hypot((p[9].x - p[0].x) * w, (p[9].y - p[0].y) * h),
  }));
  palms.sort((a, b) => a.x - b.x);
  const size = (palms[0].size + palms[1].size) / 2 || 1;
  return [palms[0].y / size, palms[1].y / size];
}

/** A recognised 6-7, then one call for every beat that follows. */
function sixSeven(now, palm) {
  // Palms are ordered as the camera sees them; a mirrored picture swaps them.
  const side = viewport().mirror ? 1 - palm : palm;
  sixSevenUntil = now + 1300;
  calm(now, 2000);
  effects.sixSeven(now, sixSevenUntil);
  effects.beat(side, now);
  if (audible()) audio.funny.huss(side);
}

function spotFoot(now) {
  if (source !== 'camera' || !video.videoWidth || now - footCheckedAt < 200) return;
  footCheckedAt = now;
  if (!footSpotter.update(video, now, now >= calmUntil)) return;
  calm(now, 1200);
  effects.stickers('🦶', now, canvas.width, canvas.height, unit);
  if (audible()) audio.funny.foot();
}

function readGestures(now) {
  const view = viewport();
  const w = source === 'camera' ? video.videoWidth : canvas.width;
  const h = source === 'camera' ? video.videoHeight : canvas.height;
  const started = seesaw.update(palmHeights(w, h), now) && now >= calmUntil;
  if (seesaw.beat !== null && (started || now < sixSevenUntil)) sixSeven(now, seesaw.beat);
  // Hands that are busy counting 6-7 should not set off words.
  const busy = seesaw.counting(now);
  for (const [side, hand] of Object.entries(hands)) {
    if (!hand.norm || hand.seen !== now) continue;
    // Unsmoothed, undistorted frame pixels: smoothing would delay quick pinches.
    const flat = hand.raw.map((p) => ({ x: p.x * w, y: p.y * h }));
    const steady = hand.gate.update(flat, now);
    hand.guard.see(now);
    // Fed even while quiet, so a pinch made then is used up, not saved for later.
    let finger = hand.pinch.update(flat, now, hand.world);
    // A pinch made while the hand was moving counts once it stops, if still held.
    const late = finger < 0 && hand.pending && hand.pinch.held === hand.pending.finger && now <= hand.pending.until;
    if (late) finger = hand.pending.finger;
    const slot = (side === 'left' ? 0 : 4) + finger;
    if (debug) {
      noteStuck(side, hand.pinch.wanted);
      probe(side, hand, flat, finger, now);
    }
    if (finger < 0) continue;
    const unsure = hand.guard.refuses(flat, finger, now, hand.world);
    const blocked = (unsure === 'new' && '手刚出现') || (unsure && '手没张开') || (busy && '67中') || (now < calmUntil && '静默期') || (now < heartUntil && '比心') || (footSpotter.showing(now) && '脚丫') || (!tipsInFrame(hand.raw) && '指尖出框') || (!steady && '手在抬放');
    if (late && blocked === '手在抬放') continue;
    if (blocked !== '手在抬放') hand.pending = null;
    else hand.pending = { finger, until: now + 300 };
    if (debug) {
      notePinch(`${words()[slot] || slot + 1}${blocked ? `✗${blocked}` : '✓'}`);
      logEvent('pinch', { side, finger, word: words()[slot] || '', blocked: blocked || '' });
    }
    if (!blocked) trigger(slot, now);
  }
  const { left, right } = hands;
  const pair = left.norm && right.norm ? [left.norm.map(toCanvas(view)), right.norm.map(toCanvas(view))] : null;
  // Looser than the trigger, so words are gone while the heart is still forming.
  if (pair && isHeartShape(...pair, { gap: 1.2, lift: 0.2 })) heartUntil = Math.max(heartUntil, now + 600);
  if (heart(Boolean(pair) && isHeartShape(...pair), now) && now >= calmUntil) {
    calm(now, 2500);
    heartUntil = now + 2500;
    const a = toCanvas(view)(left.norm[8]);
    const b = toCanvas(view)(right.norm[8]);
    effects.hearts(now, canvas.width, canvas.height, unit, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 30 * unit });
    effects.hearts(now, canvas.width, canvas.height, unit);
    audio.chime(7);
  }
}

// ---- reactions --------------------------------------------------------------

const speakOptions = () => ({ mode: settings.voiceMode, voice: settings.systemVoice });

function fire(effect, now) {
  const { width, height } = canvas;
  if (effect === 'kiss') effects.kiss(now);
  if (effect === 'hearts') effects.hearts(now, width, height, unit);
  if (effect === 'flowers') effects.flowers(now, width, unit);
}

const audible = () => !embed && navigator.userActivation?.hasBeenActive !== false;

function trigger(index, now = performance.now()) {
  const word = words()[index];
  const effect = effectsOf()[index];
  if (!word && !effect) return;
  const slot = SLOTS[index];
  const at = labels[index] ?? { x: canvas.width / 2, y: canvas.height / 2 };
  if (songsMode) {
    if (!word) return;
    effects.pop({ text: word, x: at.x, y: at.y, color: slot.color, ink: slot.ink, born: now });
    const next = nextStep(pieces(), progress, word);
    if (audible()) {
      if (next === progress) audio.wrong();
      else audio.say(word, { ...speakOptions(), mode: settings.voiceMode === 'ai' ? 'ai' : 'robot' });
    }
    progress = next;
    if (progress === pieces().length) playSet(now);
    return;
  }
  if (audible()) audio.chime(index);
  if (word) {
    effects.pop({ text: word, x: at.x, y: at.y, color: slot.color, ink: slot.ink, born: now });
    if (settings.speak && audible()) audio.say(word, speakOptions());
    else audio.note(`${word}(没念：${settings.speak ? '页面还没点过' : '朗读已关'})`);
  }
  if (effect) fire(effect, now);
  if (word) advance(index, now);
}

/** Has the whole sentence been said (in order), or the whole letter revealed? */
function advance(index, now) {
  const order = words().map((word, i) => (word ? i : -1)).filter((i) => i >= 0);
  if (received) {
    const before = discovered.size;
    discovered.add(index);
    if (discovered.size > before && discovered.size === order.length) finale(now);
    return;
  }
  if (order[progress] === index) progress++;
  else progress = order[0] === index ? 1 : 0;
  if (order.length > 1 && progress === order.length) {
    progress = 0;
    finale(now);
  }
}

function finale(now) {
  calm(now, 4000);
  const list = words().filter(Boolean);
  const sentence = sentenceOf(list);
  effects.banner({ to: letter.to, from: letter.from, sentence, born: now });
  for (const effect of ['kiss', 'hearts', 'flowers']) fire(effect, now);
  clearTimeout(finaleTimer);
  if (settings.speak && audible()) {
    finaleTimer = setTimeout(() => audio.say(sentence, { ...speakOptions(), words: list }), 1100);
  }
  if (received) {
    $('replyBtn').hidden = false;
    $('replyBtn').textContent = t('reply');
  }
}

// The cloned voice takes seconds a word, so make them before they are pinched.
const toldAbout = new Set();
async function warmVoice() {
  // Every set, the one on screen first: they are ready before anyone pinches.
  if (songsMode && settings.voiceMode !== 'ai') {
    return void audio.prepareRobot([...pieces(), ...settings.songLines.flatMap((line) => splitLine(line))]);
  }
  if (source === null || settings.voiceMode !== 'ai' || !settings.speak) return;
  const list = words().filter(Boolean);
  if (!list.length) return;
  const refused = await audio.prepare(songsMode ? list : [...list, sentenceOf(list)]);
  const news = refused.filter((word) => !toldAbout.has(word));
  for (const word of news) toldAbout.add(word);
  if (news.length) toast(t('aiMissed', { words: news.join(' · ') }), 7000);
}

// ---- ?debug -----------------------------------------------------------------

// Drawn on the picture, not beside it, so that a recording (R) carries it.
// Everything is also kept in a log; L saves it as a file.
const events = [];
const logEvent = (kind, data) => {
  events.push({ t: Math.round(performance.now()), kind, ...data });
  if (events.length > 3000) events.shift();
};
const probes = { left: {}, right: {} };
let looks = [];
let dropped = 0;
/** Per frame and hand: did the hand just come or go, did the thumb nearly pinch? */
function probe(side, hand, flat, finger, now) {
  const p = probes[side];
  if (p.seen === undefined || now - p.seen > 220) logEvent('hand', { side, gap: p.seen === undefined ? null : Math.round(now - p.seen) });
  p.seen = now;
  const scores = pinchScores(flat, hand.world);
  const flatScores = pinchScores(flat);
  const closest = flatScores.indexOf(Math.min(...flatScores));
  if (flatScores[closest] < 0.6) {
    p.near ??= { finger: closest, min: Infinity, minFlat: Infinity, frames: 0, fired: false };
    const n = p.near;
    if (flatScores[closest] < n.minFlat) Object.assign(n, { finger: closest, minFlat: flatScores[closest] });
    n.min = Math.min(n.min, scores[n.finger]);
    if (scores[n.finger] <= 0.36) n.frames++;
  }
  if (p.near && finger >= 0) p.near.fired = true;
  if (p.near && flatScores[closest] > 0.65) {
    const { fired, min, minFlat, frames } = p.near;
    // Came close and nothing happened: why the detector stayed silent.
    if (!fired && minFlat < 0.45) logEvent('near', { side, finger: p.near.finger, min: Number.isFinite(min) ? +min.toFixed(2) : 'depth', flat: +minFlat.toFixed(2), frames });
    p.near = null;
  }
}
function saveLog() {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ settings, events, sounds: audio.notes }, null, 1)], { type: 'application/json' }));
  link.download = `pinch-log-${new Date().toISOString().slice(0, 19).replace(/[-:]/g, '')}.json`;
  link.click();
  toast(t('saved'));
}
const pinches = [];
const stuck = { left: -1, right: -1 };
function notePinch(entry) {
  pinches.push(entry);
  if (pinches.length > 8) pinches.shift();
}
function noteStuck(side, finger) {
  if (finger >= 0 && finger !== stuck[side]) logEvent('stuck', { side, finger });
  if (finger >= 0 && finger !== stuck[side]) notePinch(`${words()[(side === 'left' ? 0 : 4) + finger] || finger + 1}✗上一指没松开`);
  stuck[side] = finger;
}
function drawDebug(now) {
  const f = footSpotter.last;
  const lines = [
    `脚 ${f.foot.toFixed(2)}/${f.other.toFixed(2)} 认出${f.seen ? 'Y' : 'n'} 保持${f.held ? 'Y' : 'n'} 可再响${f.armed ? 'Y' : 'n'} 静默${now < calmUntil ? 'Y' : 'n'} 黄块${f.blobs} 手${handCount} · 67:${seesaw.flips}`,
    `捏 ${pinches.join(' ') || '—'}`,
    `念(${settings.voiceMode}) L存记录 ${audio.history.join(' · ') || '—'}`,
  ];
  const size = 12 * scale;
  ctx.save();
  ctx.font = `600 ${size}px system-ui`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  lines.forEach((line, i) => {
    const y = canvas.height * 0.17 + i * size * 1.7;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(8 * scale, y - size * 0.3, Math.min(ctx.measureText(line).width + 12 * scale, canvas.width - 16 * scale), size * 1.5);
    ctx.fillStyle = '#fff';
    ctx.fillText(line, 14 * scale, y, canvas.width - 28 * scale);
  });
  ctx.restore();
}

// ---- drawing ----------------------------------------------------------------

function drawDemoBackground() {
  const { width: W, height: H } = canvas;
  const wall = ctx.createLinearGradient(0, 0, W, H);
  wall.addColorStop(0, '#f0e4e2');
  wall.addColorStop(1, '#c9b4bd');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, H);
  // A simple figure so filters and kisses have somewhere to land.
  const r = Math.min(W * 0.16, H * 0.13);
  ctx.fillStyle = '#4a2f3d';
  ctx.beginPath();
  ctx.ellipse(W / 2, H * 0.41, r * 1.12, r * 1.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(W / 2, H * 0.98, r * 2.4, H * 0.33, 0, Math.PI, 0);
  ctx.fillStyle = '#fbf4ee';
  ctx.fill();
  ctx.fillStyle = '#efc3ab';
  ctx.beginPath();
  ctx.ellipse(W / 2, H * 0.43, r * 0.82, r, 0, 0, Math.PI * 2);
  ctx.fill();
}

function demoFace() {
  const { width: W, height: H } = canvas;
  const r = Math.min(W * 0.16, H * 0.13);
  const cx = W / 2;
  const cy = H * 0.43;
  const at = (dx, dy) => ({ x: cx + dx * r, y: cy + dy * r });
  return [at(-0.34, -0.18), at(0.34, -0.18), at(0, 0.14), at(0, 0.46), at(-0.82, 0.02), at(0.82, 0.02)];
}

function drawBackground(view) {
  if (source === 'demo') return drawDemoBackground();
  ctx.fillStyle = '#1a0f16';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (!video.videoWidth) return;
  ctx.save();
  if (view.mirror) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, view.ox, view.oy, view.dw, view.dh);
  ctx.restore();
}

function drawLabels(mapped) {
  labels = Array(8).fill(null);
  SLOTS.forEach((slot, i) => {
    const points = mapped[slot.hand];
    const word = words()[i];
    const effect = effectsOf()[i];
    if (!points || (!word && !effect)) return;
    const hidden = received && word && !discovered.has(i);
    const text = hidden ? '♡' : word || EFFECT_ICON[effect];
    const at = renderer.labelAnchor(points, slot.tip, unit);
    labels[i] = at;
    ctx.save();
    ctx.fillStyle = slot.color;
    ctx.shadowColor = slot.color;
    ctx.shadowBlur = 8 * unit;
    ctx.beginPath();
    ctx.arc(points[slot.tip].x, points[slot.tip].y, 4.5 * unit, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    renderer.word(ctx, text, at.x, at.y, (word ? 25 : 23) * unit, slot.color, slot.ink);
  });
}

// ---- songs mode: five sets, each a line to say and then hear sung -------------

let songTimers = [];
function stopSong() {
  songTimers.forEach(clearTimeout);
  songTimers = [];
  player.stop();
  dj?.stop();
  calmUntil = 0;
}

/** The whole line was said in order: its song, then on to the next set. */
function playSet(now) {
  const set = settings.set;
  const length = player.length(set) * 1000;
  progress = 0;
  if (!length) return toast(t('songMissing'), 5000);
  stopSong();
  calm(now, 900 + length + 800);
  dj?.start(now, { delay: 900, duration: length, tail: 800, seed: set });
  songTimers = [
    // Lets the last piece be heard out.
    setTimeout(() => {
      if (player.play(set)) invite?.played(set);
    }, 900),
    setTimeout(() => chooseSet((set + 1) % SONGS), 900 + length + 800),
  ];
}

function chooseSet(set) {
  stopSong();
  settings.set = set;
  progress = 0;
  save();
  showSets();
  warmVoice();
}

function showSets() {
  $('sets').replaceChildren(...Array.from({ length: SONGS }, (_, i) => el('button', {
    type: 'button',
    textContent: String(i + 1),
    ariaLabel: t('songName', { n: i + 1 }),
    ariaPressed: String(i === settings.set),
    onclick: () => chooseSet(i),
  })));
}

/** Low on the picture, so a recording has it: the line, lit as far as it has been said. */
function drawSongLine(now) {
  const list = pieces();
  const lit = player.current(now) >= 0 || now < calmUntil ? list.length : progress;
  const size = 34 * unit;
  const font = (px) => `800 ${px}px Poppins, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
  ctx.save();
  ctx.font = font(size);
  const gap = size * 0.3;
  const total = list.reduce((sum, piece) => sum + ctx.measureText(piece).width, 0) + gap * (list.length - 1);
  const fit = Math.min(1, (canvas.width * 0.9) / total);
  ctx.font = font(size * fit);
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * fit * 0.18;
  ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  const y = canvas.height - 130 * scale;
  let x = (canvas.width - total * fit) / 2;
  list.forEach((piece, i) => {
    ctx.strokeText(piece, x, y);
    ctx.fillStyle = i < lit ? '#ffd84d' : '#fff';
    ctx.fillText(piece, x, y);
    x += ctx.measureText(piece).width + gap * fit;
  });
  ctx.font = font(24 * unit);
  const title = `${t('songName', { n: settings.set + 1 })} / ${SONGS}`;
  ctx.strokeText(title, 16 * scale, 92 * scale);
  ctx.fillStyle = '#fff';
  ctx.fillText(title, 16 * scale, 92 * scale);
  ctx.restore();
}

function drawHeading(now) {
  if (source === null || songsMode) return;
  const x = 16 * scale;
  const y = 82 * scale;
  const size = 40 * unit;
  const typing = document.activeElement === nameInput;
  const name = letter.to || (source === 'demo' && !typing ? t('demoName') : '');
  ctx.save();
  ctx.font = `700 ${size}px Poppins, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(50,30,60,0.45)';
  ctx.shadowBlur = 10 * unit;
  ctx.fillStyle = '#c9c2f5';
  ctx.fillText('to ', x, y);
  let end = x + ctx.measureText('to ').width;
  ctx.fillStyle = name ? '#f7f2e6' : 'rgba(247,242,230,0.55)';
  const shown = name || 'name';
  ctx.fillText(shown, end, y);
  end += name || !typing ? ctx.measureText(shown).width : 0;
  if (typing && Math.floor(now / 500) % 2 === 0) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(end + 2 * unit, y - size * 0.5, 2.5 * unit, size);
  }
  ctx.restore();
  $('headingHit').style.width = `${Math.max(120, (end - x) / scale + 16)}px`;
}

function updateStatus(now) {
  let text = '';
  if (source === 'camera') {
    if (!handTracker) text = modelsRequested ? t('loading') : '';
    else if (!handsSeenAt || now - handsSeenAt > 4000) text = t('showHands');
  }
  if (!text && received) {
    text = t('discovered', { n: discovered.size, total: received.words.filter(Boolean).length });
  }
  const status = $('status');
  if (status.textContent !== text) status.textContent = text;
}

function frame(now) {
  requestAnimationFrame(frame);
  if (source === null) return;
  resize();
  const fresh = track(now);
  expire(now);

  const view = viewport();
  const map = toCanvas(view);
  drawBackground(view);
  if (songsMode && dj?.active(now)) {
    const { energy, bars } = audio.levels(20);
    dj.draw(ctx, { now, energy, bars, unit });
  }
  const mapped = {
    left: hands.left.norm?.map(map) ?? null,
    right: hands.right.norm?.map(map) ?? null,
  };
  const visible = Object.values(mapped).filter((p) => p && palmLength(p) > 8);
  if (settings.gloss && visible.length) renderer.gloss(ctx, visible);
  const facePoints = source === 'demo' ? demoFace() : face.norm?.map(map);
  drawFilter(ctx, settings.filter, facePoints);
  if (settings.lines) for (const points of visible) renderer.lines(ctx, points, unit);
  // Big 6 and 7 ride on the palms, left one first.
  const duo = [mapped.left, mapped.right].filter(Boolean).map((p) => p[9]).sort((a, b) => a.x - b.x);
  effects.draw(ctx, { now, face: facePoints ?? null, unit, duo: duo.length === 2 ? duo : null });
  if (now < Math.max(sixSevenUntil, heartUntil) || footSpotter.showing(now)) labels = Array(8).fill(null);
  else drawLabels(mapped);
  drawHeading(now);
  if (songsMode) drawSongLine(now);
  // After drawing, so word pops start at this frame's label positions.
  if (fresh) readGestures(now);
  spotFoot(now);
  if (debug) drawDebug(now);
  updateStatus(now);
  if (invite?.due(now, player.current(now) >= 0 || recorder.recording || !$('panel').hidden || !$('overlay').hidden)) showInvite($('invite'));
}

// ---- screens ----------------------------------------------------------------

let toastTimer = 0;
function toast(text, ms = 2600) {
  const node = $('toast');
  node.textContent = text;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (node.hidden = true), ms);
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('copied'));
  } catch {
    window.prompt(t('copyFailed'), text);
  }
}

function showOverlay(...children) {
  const overlay = $('overlay');
  overlay.replaceChildren(el('div', { className: 'card' }, ...children));
  overlay.hidden = false;
  $('hud').hidden = true;
}

const button = (textContent, onclick, className = 'primary') => el('button', { type: 'button', className, textContent, onclick });

function showStart() {
  const inApp = isInAppBrowser();
  if (songsMode) return showSongStart(inApp);
  const go = button(received ? t('open') : t('start'), () => startCamera(go));
  const head = received
    ? [
        el('div', { className: 'envelope', textContent: '💌' }),
        el('h1', { textContent: received.to ? t('letterFor', { to: received.to }) : t('letterForYou') }),
        el('h2', { textContent: received.from ? t('letterFrom', { from: received.from }) : t('startHeading') }),
      ]
    : [el('h1', { textContent: t('title') }), el('h2', { textContent: t('startHeading') })];
  const nameField = received
    ? []
    : [
        el('label', { textContent: t('nameLabel'), htmlFor: 'startName' }),
        el('input', {
          id: 'startName',
          maxLength: LIMITS.name,
          value: letter.to,
          placeholder: t('namePlaceholder'),
          autocomplete: 'off',
          oninput: (e) => (letter.to = nameInput.value = e.target.value),
          // A block body on purpose: a handler that returns false cancels the key.
          onkeydown: (e) => {
            if (e.key === 'Enter' && !e.isComposing) go.click();
          },
        }),
      ];
  showOverlay(
    ...head,
    ...(inApp ? [el('p', { className: 'warn', textContent: t('inappHint') }), button(t('copyLink'), () => copy(location.href), 'quiet')] : []),
    ...nameField,
    go,
    button(t('demo'), startDemo, 'quiet'),
    el('p', { textContent: t('privacy') }),
  );
}

function showSongStart(inApp) {
  const go = button(t('start'), () => startCamera(go));
  player.load();
  // Asked for once: what was pasted stays in this browser.
  const lines = settings.songLines.some(Boolean) ? [] : [linesBox(settings, () => {
    save();
    warmVoice();
  })];
  if (!lines.length) warmVoice();
  showOverlay(
    el('h1', { textContent: t('songHeading') }),
    el('h2', { textContent: t('songSteps') }),
    ...(inApp ? [el('p', { className: 'warn', textContent: t('inappHint') }), button(t('copyLink'), () => copy(location.href), 'quiet')] : []),
    ...lines,
    go,
    button(t('demo'), startDemo, 'quiet'),
    el('p', { textContent: lines.length ? t('songPrivacy') : t('privacy') }),
  );
  $('overlay').append(dongbeiScene());
}

function showError(code) {
  source = null;
  camera.stop();
  const [title, detail] = t('errors')[code] ?? t('errors').unknown;
  const retry = button(t('retry'), () => startCamera(retry));
  showOverlay(
    el('h1', { textContent: title }),
    el('h2', { textContent: detail }),
    retry,
    button(t('copyLink'), () => copy(location.href), 'quiet'),
    button(t('demo'), startDemo, 'quiet'),
  );
}

function enter(next) {
  source = next;
  handsSeenAt = 0;
  lastVideoTime = -1;
  progress = 0;
  discovered.clear();
  effects.clear();
  calmUntil = 0;
  sixSevenUntil = 0;
  heartUntil = 0;
  for (const hand of Object.values(hands)) {
    hand.norm = null;
    hand.smoother.reset();
    hand.pinch.reset();
    hand.gate.reset();
    hand.guard.reset();
  }
  $('overlay').hidden = true;
  $('hud').hidden = false;
  if (songsMode) {
    player.load();
    stopSong();
    showSets();
    $('sets').hidden = false;
  }
  nameInput.value = letter.to;
  nameInput.disabled = Boolean(received);
  $('panelBtn').hidden = Boolean(received);
  $('replyBtn').hidden = next !== 'demo';
  $('replyBtn').textContent = t('start');
  warmVoice();
}

async function startCamera(trigger_) {
  audio.unlock();
  if (trigger_) {
    trigger_.disabled = true;
    trigger_.textContent = t('starting');
  }
  try {
    const info = await camera.start(settings.cameraId);
    settings.cameraId = info.deviceId;
    if (info.facing === 'environment') settings.mirror = false;
    save();
    enter('camera');
    loadModels();
  } catch (error) {
    console.error(error.cause ?? error);
    showError(error instanceof CameraError ? error.code : 'unknown');
  }
}

async function restartCamera() {
  try {
    await camera.start('');
    lastVideoTime = -1;
  } catch (error) {
    showError(error instanceof CameraError ? error.code : 'unknown');
  }
}

function startDemo() {
  if (!embed) audio.unlock();
  camera.stop();
  demo.reset();
  enter('demo');
}

// ---- controls ---------------------------------------------------------------

async function switchCamera() {
  if (source !== 'camera') return;
  const devices = await camera.list();
  if (devices.length < 2) return toast(t('oneCamera'));
  const current = devices.findIndex((d) => d.deviceId === settings.cameraId);
  const next = devices[(current + 1) % devices.length];
  try {
    const info = await camera.start(next.deviceId);
    settings.cameraId = info.deviceId || next.deviceId;
    settings.mirror = info.facing !== 'environment';
    save();
    lastVideoTime = -1;
    toast(next.label || t('switchCamera'));
  } catch (error) {
    showError(error instanceof CameraError ? error.code : 'unknown');
  }
}

function showRecording(on) {
  $('recBtn').classList.toggle('on', on);
  $('recBtn').querySelector('small').textContent = t(on ? 'toolStop' : 'toolRec');
}

function toggleRecording() {
  if (!recorder.supported) return toast(t('noRecorder'));
  if (recorder.recording) {
    recorder.stop();
    $('rec').hidden = true;
    showRecording(false);
    toast(t('recordingSaved'), 5000);
    invite?.recorded();
  } else {
    audio.unlock();
    $('invite').hidden = true;
    recorder.start();
    $('rec').hidden = false;
    showRecording(true);
  }
}

async function snapshot() {
  if (await recorder.snapshot()) toast(t('saved'));
}

function cycleFilter() {
  settings.filter = FILTERS[(FILTERS.indexOf(settings.filter) + 1) % FILTERS.length];
  save();
  toast(`${t('filter')}: ${t('filters')[settings.filter]}`, 1400);
}

const app = {
  settings,
  player,
  linesChanged() {
    progress = 0;
  },
  save,
  audio,
  letter,
  toast,
  ai: null,
  setName(value) {
    letter.to = nameInput.value = value.slice(0, LIMITS.name);
  },
  close() {
    if ($('panel').hidden) return;
    $('panel').hidden = true;
    warmVoice(); // the words may have changed
  },
  warmVoice,
  async copyLetter() {
    remember('pl-from', letter.from);
    const url = new URL(location.pathname, location.href);
    url.hash = `l=${encodeLetter({ ...letter, words: settings.words, effects: settings.effects })}`;
    await copy(url.href);
    if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) toast(t('localLink'), 6000);
  },
};

async function togglePanel() {
  const panel = $('panel');
  if (received) return;
  if (!panel.hidden) return app.close();
  nameInput.blur();
  if (songsMode) {
    renderSongPanel(panel, app);
    panel.hidden = false;
    return;
  }
  renderPanel(panel, app);
  panel.hidden = false;
  app.ai = await audio.remoteStatus();
  if (!panel.hidden && settings.voiceMode === 'ai') renderPanel(panel, app);
}

async function reply() {
  // In the demo the same button offers the camera until the letter is read.
  const read = received && discovered.size >= received.words.filter(Boolean).length;
  if (!read) return startCamera();
  // Switch from reading their letter to writing one back.
  Object.assign(letter, { to: received.from, from: received.to });
  received = null;
  history.replaceState(null, '', location.pathname + location.search);
  if (source === 'demo') await startCamera();
  else enter('camera');
  if (source === 'camera') togglePanel();
}

const actions = { e: togglePanel, f: cycleFilter, c: switchCamera, r: toggleRecording, s: snapshot };

document.addEventListener('keydown', (event) => {
  if (source === null || event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
  if (event.target === nameInput) {
    if (event.key === 'Enter' || event.key === 'Escape') nameInput.blur();
    return;
  }
  if (event.target.closest?.('input, select, textarea')) return;
  const key = event.key.toLowerCase();
  if (songsMode && (key === 'arrowleft' || key === 'arrowright')) chooseSet((settings.set + (key === 'arrowleft' ? SONGS - 1 : 1)) % SONGS);
  else if (key === 'escape') {
    $('invite').hidden = true;
    app.close();
  }
  else if (debug && key === 'l') saveLog();
  else if (key >= '1' && key <= '8') trigger(Number(key) - 1);
  else if (key === 'k' || key === 'm') {
    const name = key === 'k' ? 'lines' : 'mirror';
    settings[name] = !settings[name];
    save();
  } else if (actions[key]) actions[key]();
  else return;
  event.preventDefault();
});

// Tapping a finger word works too, for anyone who cannot pinch.
canvas.addEventListener('pointerdown', (event) => {
  const x = event.clientX * scale;
  const y = event.clientY * scale;
  const hit = labels.findIndex((l) => l && Math.hypot(l.x - x, l.y - y) < 36 * scale);
  nameInput.blur();
  if (hit >= 0) trigger(hit);
  else app.close();
});

const editName = () => !received && nameInput.focus();
nameInput.addEventListener('input', () => app.setName(nameInput.value));
$('toPill').addEventListener('click', editName);
$('headingHit').addEventListener('click', editName);
$('panelBtn').addEventListener('click', togglePanel);
$('filterBtn').addEventListener('click', cycleFilter);
$('switchBtn').addEventListener('click', switchCamera);
$('snapBtn').addEventListener('click', snapshot);
$('recBtn').addEventListener('click', toggleRecording);
$('replyBtn').addEventListener('click', reply);

document.addEventListener('visibilitychange', () => {
  if (document.hidden || source !== 'camera') return;
  if (camera.active) video.play().catch(() => {});
  else restartCamera();
});
navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  if (source === 'camera' && !camera.active) restartCamera();
});
window.addEventListener('hashchange', () => location.reload());

// ---- boot -------------------------------------------------------------------

document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
document.title = songsMode ? t('songHeading') : `${t('title')} · pinch-letter`;
if (songsMode) document.body.classList.add('songs');
$('moreApps').textContent = t('moreApps');
// The apps page is shared; this tells it where "back" leads.
if (songsMode) $('moreApps').href = '../apps/?from=songs';
$('legend').textContent = [t('legend1'), t('legend2'), t('legend3')].join('\n');
// Under each button its name; on hover also what it does and its key.
const caption = (id, key) => ($(id).querySelector('small').textContent = t(key));
for (const [id, short, long, key] of [
  ['filterBtn', 'toolFilter', 'filter', 'F'],
  ['switchBtn', 'toolSwitch', 'switchCamera', 'C'],
  ['snapBtn', 'toolSnap', 'snapshot', 'S'],
  ['recBtn', 'toolRec', 'recordVideo', 'R'],
  ['panelBtn', 'toolWords', 'toolWords', 'E'],
]) {
  caption(id, songsMode && id === 'panelBtn' ? 'songLines' : short);
  $(id).title = `${t(songsMode && id === 'panelBtn' ? 'songLines' : long)} (${key})`;
  $(id).setAttribute('aria-label', t(long));
}
window.speechSynthesis?.getVoices(); // warms up the async voice list
resize();
requestAnimationFrame(frame);

if (embed) document.body.classList.add('embed');
if (params.has('demo')) startDemo();
else showStart();
