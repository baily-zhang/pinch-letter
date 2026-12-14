// A "letter" is carried entirely in the URL hash (#l=...). The hash is never
// sent to any server, so there is no backend and nothing to store.
import { EFFECTS, LIMITS } from './config.js';

const clip = (value, max) =>
  typeof value === 'string' ? Array.from(value.trim()).slice(0, max).join('').trim() : '';

function toBase64Url(text) {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code) {
  const binary = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

export function normalizeLetter(raw) {
  const list = Array.isArray(raw?.words) ? raw.words : [];
  const words = Array.from({ length: 8 }, (_, i) => clip(list[i], LIMITS.word));
  const effects = Array.from({ length: 8 }, (_, i) => {
    const effect = raw?.effects?.[i];
    return EFFECTS.includes(effect) ? effect : '';
  });
  return { to: clip(raw?.to, LIMITS.name), from: clip(raw?.from, LIMITS.name), words, effects };
}

export function encodeLetter(letter) {
  const { to, from, words, effects } = normalizeLetter(letter);
  return toBase64Url(JSON.stringify({ v: 1, t: to, f: from, w: words, e: effects }));
}

/** Returns a normalized letter, or null if the hash holds no readable letter. */
export function decodeLetter(hash) {
  const match = /[#&]l=([A-Za-z0-9_-]{1,2000})/.exec(hash || '');
  if (!match) return null;
  try {
    const data = JSON.parse(fromBase64Url(match[1]));
    if (data?.v !== 1) return null;
    const letter = normalizeLetter({ to: data.t, from: data.f, words: data.w, effects: data.e });
    return letter.words.some(Boolean) ? letter : null;
  } catch {
    return null;
  }
}

const CJK = /[぀-ヿ㐀-鿿가-힯]/;

export const isCJK = (text) => CJK.test(text);

/** A lone "I" is read out as "capital I"; in lower case it sounds right. */
export const speakable = (text) => (text.trim() === 'I' ? 'i' : text);

// CJK characters and full-width punctuation sit together without a space.
const WIDE = /[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/;
const CLOSING = /^[,.!?;:…~\u3001\u3002\uff01\uff0c\uff1f\uff1a\uff1b\uff5e]/;

/** Joins finger words into the sentence they spell (no spaces between CJK). */
export function sentenceOf(words) {
  return words
    .filter(Boolean)
    .reduce((out, word) => {
      if (!out) return word;
      const glue = CLOSING.test(word) || (WIDE.test(out.slice(-1)) && WIDE.test(word[0])) ? '' : ' ';
      return out + glue + word;
    }, '');
}
