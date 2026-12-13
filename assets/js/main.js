// App controller: camera → tracker → gestures → one canvas.
import { createAudio } from './audio.js';
import { CameraError, createCamera, isInAppBrowser } from './camera.js';
import { DEFAULTS, EFFECT_ICON, FILTERS, LIMITS, SLOTS } from './config.js';
import { createDemo } from './demo.js';
import { createHeartDetector, createPinchDetector, isHeartShape } from './gestures.js';
import { lang, t } from './i18n.js';
import { decodeLetter, encodeLetter, sentenceOf } from './letter.js';
import { el, renderPanel } from './panel.js';
import { createRecorder } from './recorder.js';
import { createEffects } from './render/effects.js';
import { drawFilter } from './render/filters.js';
import { createHandRenderer, palmLength } from './render/hands.js';
import { createPointSmoother } from './smoothing.js';

const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const ctx = canvas.getContext('2d');
const video = $('video');
const nameInput = $('nameInput');
const params = new URLSearchParams(location.search);
const embed = params.has('embed');

// ---- state ------------------------------------------------------------------

function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('pl-settings')) ?? {};
  } catch {
    /* private mode or bad data */
  }
  const merged = { ...structuredClone(DEFAULTS), ...saved };
  for (const key of ['words', 'effects']) {
    if (!Array.isArray(merged[key]) || merged[key].length !== 8) merged[key] = [...DEFAULTS[key]];
  }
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

const settings = embed ? { ...structuredClone(DEFAULTS), mirror: true } : loadSettings();
const save = () => !embed && remember('pl-settings', JSON.stringify(settings));

let received = decodeLetter(location.hash); // a letter someone sent us
const letter = { to: '', from: '' };
try {
  letter.from = localStorage.getItem('pl-from') ?? '';
} catch {
  /* private mode */
}
if (received) Object.assign(letter, { to: received.to, from: received.from });

const words = () => (received ? received.words : settings.words);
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

const newHand = () => ({ norm: null, raw: null, world: null, seen: 0, smoother: createPointSmoother(), pinch: createPinchDetector() });
const hands = { left: newHand(), right: newHand() };
const heart = createHeartDetector();
const face = { norm: null, seen: 0, smoother: createPointSmoother({ minCutoff: 1.2, beta: 6 }) };

const audio = createAudio();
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
    found = assignSides(handTracker.detect(video, now), now);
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
    }
  }
  if (face.norm && now - face.seen > 400) {
    face.norm = null;
    face.smoother.reset();
  }
}

function readGestures(now) {
  const view = viewport();
  const w = source === 'camera' ? video.videoWidth : canvas.width;
  const h = source === 'camera' ? video.videoHeight : canvas.height;
  for (const [side, hand] of Object.entries(hands)) {
    if (!hand.norm || hand.seen !== now) continue;
    // Unsmoothed, undistorted frame pixels: smoothing would delay quick pinches.
    const flat = hand.raw.map((p) => ({ x: p.x * w, y: p.y * h }));
    const finger = hand.pinch.update(flat, now, hand.world);
    if (finger >= 0) trigger((side === 'left' ? 0 : 4) + finger, now);
  }
  const { left, right } = hands;
  const shape = Boolean(left.norm && right.norm) &&
    isHeartShape(left.norm.map(toCanvas(view)), right.norm.map(toCanvas(view)));
  if (heart(shape, now)) {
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
  if (audible()) audio.chime(index);
  if (word) {
    effects.pop({ text: word, x: at.x, y: at.y, color: slot.color, ink: slot.ink, born: now });
    if (settings.speak && audible()) audio.say(word, speakOptions());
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

function drawHeading(now) {
  if (source === null) return;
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
  const mapped = {
    left: hands.left.norm?.map(map) ?? null,
    right: hands.right.norm?.map(map) ?? null,
  };
  const visible = Object.values(mapped).filter((p) => p && palmLength(p) > 8);
  if (settings.gloss && visible.length) renderer.gloss(ctx, visible);
  const facePoints = source === 'demo' ? demoFace() : face.norm?.map(map);
  drawFilter(ctx, settings.filter, facePoints);
  if (settings.lines) for (const points of visible) renderer.lines(ctx, points, unit);
  effects.draw(ctx, { now, face: facePoints ?? null, unit });
  drawLabels(mapped);
  drawHeading(now);
  // After drawing, so word pops start at this frame's label positions.
  if (fresh) readGestures(now);
  updateStatus(now);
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
          onkeydown: (e) => e.key === 'Enter' && !e.isComposing && go.click(),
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
  for (const hand of Object.values(hands)) {
    hand.norm = null;
    hand.smoother.reset();
    hand.pinch.reset();
  }
  $('overlay').hidden = true;
  $('hud').hidden = false;
  nameInput.value = letter.to;
  nameInput.disabled = Boolean(received);
  $('panelBtn').hidden = Boolean(received);
  $('replyBtn').hidden = next !== 'demo';
  $('replyBtn').textContent = t('start');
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

function toggleRecording() {
  if (!recorder.supported) return toast(t('noRecorder'));
  if (recorder.recording) {
    recorder.stop();
    $('rec').hidden = true;
    toast(t('recordingSaved'), 5000);
  } else {
    audio.unlock();
    recorder.start();
    $('rec').hidden = false;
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
  save,
  audio,
  letter,
  toast,
  ai: null,
  setName(value) {
    letter.to = nameInput.value = value.slice(0, LIMITS.name);
  },
  close: () => ($('panel').hidden = true),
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
  if (key === 'escape') app.close();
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
document.title = `${t('title')} · pinch-letter`;
$('panelBtn').textContent = t('words');
$('legend').textContent = [t('legend1'), t('legend2'), t('legend3')].join('\n');
for (const [id, key] of [['filterBtn', 'filter'], ['switchBtn', 'switchCamera'], ['snapBtn', 'snapshot'], ['recBtn', 'recordVideo']]) {
  $(id).title = t(key);
  $(id).setAttribute('aria-label', t(key));
}
window.speechSynthesis?.getVoices(); // warms up the async voice list
resize();
requestAnimationFrame(frame);

if (embed) document.body.classList.add('embed');
if (params.has('demo')) startDemo();
else showStart();
