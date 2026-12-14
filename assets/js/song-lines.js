// A song's line, spread over the fingers. Pure, so it can be tested.

export const DEFAULT_SONG_LINES = [
  '我屋里一黑哈萨黑 我是废废以费费',
  '库奇玛奇已给给 玛奇已给给',
  '冷崩冷崩一冷崩 我这窝囊的前半生',
  '这冷崩一冷崩 冷崩妈咪呗呗哄',
  '急急那如律令 妈咪呗呗哄',
];

const glue = (tokens) => tokens.reduce((text, token) => text + (/[A-Za-z0-9']$/.test(text) && /^[A-Za-z0-9']/.test(token) ? ' ' : '') + token, '');

/**
 * Up to `max` pieces, one per finger. A "/" in the line says where to cut;
 * without one the characters (and whole Latin words) are shared out evenly.
 */
export function splitLine(line, max = 8) {
  const text = String(line ?? '').trim();
  if (!text) return [];
  // A Chinese line in two halves: one half for each hand.
  const halves = text.split(/\s+/);
  if (max >= 8 && halves.length === 2 && !/[/／|]/.test(text) && halves.every((half) => /[\u3400-\u9fff]{4}/.test(half))) {
    return halves.flatMap((half) => splitLine(half, max / 2));
  }
  if (/[/／|]/.test(text)) {
    const parts = text.split(/[/／|]+/).map((part) => part.trim()).filter(Boolean);
    return parts.length > max ? [...parts.slice(0, max - 1), glue(parts.slice(max - 1))] : parts;
  }
  const tokens = text.match(/[A-Za-z0-9']+|\p{L}/gu) ?? [];
  const count = Math.min(max, tokens.length);
  return Array.from({ length: count }, (_, i) => glue(tokens.slice(Math.round((i * tokens.length) / count), Math.round(((i + 1) * tokens.length) / count))));
}

/**
 * How far along the line a pinch of `word` leaves us. Only the next piece
 * counts; any other pinch is heard but loses nothing.
 */
export function nextStep(pieces, progress, word) {
  return word === pieces[progress] ? progress + 1 : progress;
}

/**
 * Fills in what an older or damaged save lacks. The five typed lines are
 * `songLines`: `lines` is already the switch for drawing lines on the hands.
 */
export function songSettings(merged, defaults) {
  const songs = defaults.songLines.length;
  const usable = (list) => Array.isArray(list) && list.length === songs && list.every((line) => typeof line === 'string');
  if (Array.isArray(merged.lines)) {
    if (usable(merged.lines) && merged.lines.some(Boolean)) merged.songLines = merged.lines;
    merged.lines = defaults.lines;
  }
  if (!usable(merged.songLines)) merged.songLines = [...defaults.songLines];
  // The first version kept a whole line on each of five fingers.
  if (!merged.songLines.some(Boolean)) {
    merged.songLines = defaults.songLines.map((fallback, i) => {
      const word = merged.words?.[i] ?? '';
      return /^(第 \d 首|Song \d)?$/.test(word) ? fallback : word;
    });
  }
  if (!(Number.isInteger(merged.set) && merged.set >= 0 && merged.set < songs)) merged.set = 0;
  return merged;
}
