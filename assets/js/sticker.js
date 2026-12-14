// Spots a yellow 🦶 shown to the camera (on a phone screen, say). The hand model
// cannot see it, so this compares colour blobs with the emoji's own outline,
// drawn with this device's emoji font. No model, no download.

const WIDTH = 320; // frame width used for the search
const GRID = 24; // silhouettes are compared at this size
const DECOYS = ['✋', '👍', '👌', '🤏', '✌️', '👏', '✊', '🙏', '💪', '🦵', '👂', '👃', '😀', '💛', '⭐'];
// Two tests, and passing either is enough. Near upright, against near-upright
// look-alikes. Turned any way round (a phone can be held any way), against
// look-alikes at every angle too: stricter, so it only ever adds matches.
const UPRIGHT = { foot: [-24, -12, 0, 12, 24], other: [-15, 0, 15] };
const EVERY = Array.from({ length: 24 }, (_, i) => i * 15);

/**
 * Bright, saturated emoji yellow. Skin and wood are usually redder or duller.
 * `washed` is for a phone screen the camera overexposes: paler and greener.
 */
export function isEmojiYellow(r, g, b, washed = false) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const spread = max - min;
  if (washed) {
    if (max < 220 || b !== min || spread < max * 0.3) return false;
  } else if (max < 140 || max !== r || spread < max * 0.45) return false;
  const hue = max === r ? (60 * (g - b)) / spread : 120 - (60 * (r - b)) / spread;
  return washed ? hue >= 34 && hue <= 66 : hue >= 29 && hue <= 56;
}

/** Connected yellow regions that do not touch the frame edge, largest first. */
export function yellowBlobs({ data, width, height }, minArea, washed = false) {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i++) {
    if (isEmojiYellow(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], washed) && data[i * 4 + 3] > 128) mask[i] = 1;
  }
  const blobs = [];
  const stack = [];
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue;
    const pixels = [];
    let [left, right, top, bottom] = [width, 0, height, 0];
    mask[start] = 2;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop();
      const x = i % width;
      const y = (i / width) | 0;
      pixels.push(i);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (const next of [x > 0 && i - 1, x < width - 1 && i + 1, y > 0 && i - width, y < height - 1 && i + width]) {
        if (next !== false && mask[next] === 1) {
          mask[next] = 2;
          stack.push(next);
        }
      }
    }
    const edge = left === 0 || top === 0 || right === width - 1 || bottom === height - 1;
    if (!edge && pixels.length >= minArea) blobs.push({ pixels, left, right, top, bottom, width });
  }
  return blobs.sort((a, b) => b.pixels.length - a.pixels.length);
}

/** The blob scaled into a GRID×GRID square, keeping its proportions. */
export function silhouette({ pixels, left, right, top, bottom, width }) {
  const w = right - left + 1;
  const h = bottom - top + 1;
  const side = Math.max(w, h);
  const filled = new Set(pixels);
  const grid = new Float32Array(GRID * GRID);
  for (let gy = 0; gy < GRID; gy++) {
    for (let gx = 0; gx < GRID; gx++) {
      const x = Math.floor(((gx + 0.5) / GRID) * side - (side - w) / 2);
      const y = Math.floor(((gy + 0.5) / GRID) * side - (side - h) / 2);
      if (x >= 0 && x < w && y >= 0 && y < h && filled.has((top + y) * width + left + x)) grid[gy * GRID + gx] = 1;
    }
  }
  return grid;
}

/** Intersection over union of two silhouettes, 0..1. */
export function overlap(a, b) {
  let both = 0;
  let either = 0;
  for (let i = 0; i < a.length; i++) {
    both += Math.min(a[i], b[i]);
    either += Math.max(a[i], b[i]);
  }
  return either ? both / either : 0;
}

function emojiSilhouette(emoji, degrees) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.translate(48, 48);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.font = '64px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, 0, 0);
  const [blob] = yellowBlobs(ctx.getImageData(0, 0, 96, 96), 40);
  return blob ? silhouette(blob) : null;
}

/** Share of the landmarks (normalised) that sit on emoji yellow. */
export function yellowShare(points, { data, width, height }) {
  let on = 0;
  for (const p of points) {
    const x = Math.min(width - 1, Math.max(0, Math.round(p.x * width)));
    const y = Math.min(height - 1, Math.max(0, Math.round(p.y * height)));
    const i = (y * width + x) * 4;
    const rgb = [data[i], data[i + 1], data[i + 2]];
    if (isEmojiYellow(...rgb) || isEmojiYellow(...rgb, true)) on++;
  }
  return on / points.length;
}

/** More than half of the landmarks within the box, allowing a small margin. */
export function mostlyInside(points, { left, right, top, bottom }) {
  const x = (right - left) * 0.15;
  const y = (bottom - top) * 0.15;
  const inside = points.filter((p) => p.x >= left - x && p.x <= right + x && p.y >= top - y && p.y <= bottom + y);
  return inside.length > points.length / 2;
}

const touching = (a, b) => a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;

export function createFootSpotter({ threshold = 0.8, margin = 0.06 } = {}) {
  const frame = document.createElement('canvas');
  const ctx = frame.getContext('2d', { willReadFrequently: true });
  let templates = null;
  let hits = 0;
  let missingSince = 0;
  let armed = true;
  const last = { foot: 0, other: 0, blobs: 0 };
  let picture = null; // where a foot-like emoji was just seen
  let toes = null; // where something roughly foot-shaped is, for phantom hands
  let since = 0;

  function prepare() {
    const make = (angles) => (emoji) => angles.map((a) => emojiSilhouette(emoji, a)).filter(Boolean);
    templates = [UPRIGHT, { foot: EVERY, other: EVERY }].map((angles) => ({
      foot: make(angles.foot)('🦶'),
      other: DECOYS.flatMap(make(angles.other)),
    }));
  }

  function snapshot(source, sourceWidth, sourceHeight) {
    frame.width = WIDTH;
    frame.height = Math.round((WIDTH * sourceHeight) / sourceWidth);
    ctx.drawImage(source, 0, 0, frame.width, frame.height);
    return ctx.getImageData(0, 0, frame.width, frame.height);
  }

  const best = (shape, list) => Math.max(0, ...list.map((t) => overlap(shape, t)));
  // Turned: the look-alikes get every angle too, so a smaller lead will do.
  const passes = (foot, other, way) => foot >= threshold && foot - other >= (way ? margin / 2 : margin);

  /**
   * The most foot-like yellow blob: `seen` if it passes either test. `near` is
   * the box of anything roughly foot-shaped and upright, seen or not.
   */
  function score(source, sourceWidth, sourceHeight) {
    templates ??= prepare() ?? templates;
    const image = snapshot(source, sourceWidth, sourceHeight);
    const strict = yellowBlobs(image, 120);
    const result = { foot: 0, other: 0, seen: false, box: null, near: null, blobs: strict.length };
    let nearest = 0.72;
    for (const blob of [...strict.slice(0, 4), ...yellowBlobs(image, 120, true).slice(0, 4)]) {
      const shape = silhouette(blob);
      const box = {
        left: blob.left / image.width,
        right: (blob.right + 1) / image.width,
        top: blob.top / image.height,
        bottom: (blob.bottom + 1) / image.height,
      };
      for (const [way, { foot: feet, other: others }] of templates.entries()) {
        const foot = best(shape, feet);
        if (way === 0 && foot >= nearest) {
          nearest = foot;
          result.near = box;
        }
        // Only worth comparing further if it can change the answer.
        if (result.seen ? foot <= result.foot : foot <= result.foot && foot < threshold) continue;
        const other = best(shape, others);
        const seen = passes(foot, other, way);
        if (seen || (!result.seen && foot > result.foot)) Object.assign(result, { foot, other, seen, box });
      }
    }
    return result;
  }

  return {
    last,
    score,
    /** Is a foot-like emoji on screen right now? */
    present: (now) => Boolean(picture && now - picture.at < 700),
    /**
     * Should the finger words step aside for it? Not for ever: something yellow
     * in the room that passes for a foot must not silence the letter.
     */
    showing(now) {
      return this.present(now) && now - since < 12000;
    },
    /**
     * Drops the "hands" the model sees in the emoji's toes. `hands` carry
     * normalised `points`; `source` is the frame they came from. Anything
     * roughly foot-shaped is enough for a hand lying right on it; a turned or
     * glaring one has to be recognised, and the hand has to be yellow too.
     */
    real(hands, source, sourceWidth, sourceHeight, now) {
      const onToes = toes && now - toes.at < 700;
      if (!hands.length || (!onToes && !this.present(now))) return hands;
      const image = this.present(now) ? snapshot(source, sourceWidth, sourceHeight) : null;
      return hands.filter(({ points }) => {
        if (onToes && mostlyInside(points, toes)) return false;
        // The hand holding the phone overlaps too, but it is not yellow.
        return !(image && mostlyInside(points, picture) && yellowShare(points, image) >= 0.3);
      });
    },
    /**
     * True once each time a foot appears (two looks in a row). It counts as a
     * new appearance after being gone for a moment. While not `ready` the sound
     * waits instead of being used up.
     */
    update(video, now, ready = true) {
      Object.assign(last, score(video, video.videoWidth, video.videoHeight));
      if (last.near) toes = { ...last.near, at: now };
      const { seen } = last;
      // Once seen, hold on through a tilt or a glare that lowers the score a bit.
      const held = this.present(now) && last.foot >= 0.72 && last.foot >= last.other - 0.05 && touching(last.box, picture);
      if (seen || held) {
        if (!this.present(now)) since = now;
        picture = { ...last.box, at: now };
      }
      // Gone for a moment makes the next one new. Half there (tilted, half out
      // of the picture) does too, only it takes longer.
      if (seen) missingSince = 0;
      else {
        missingSince ||= now;
        if (now - missingSince >= (held ? 1500 : 600)) armed = true;
      }
      Object.assign(last, { held: Boolean(held), armed });
      if (!seen) {
        hits = 0;
        return false;
      }
      if (++hits < 2 || !armed || !ready) return false;
      armed = false;
      return true;
    },
  };
}
