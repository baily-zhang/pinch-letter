// Sounds: a chime per finger, plus the word spoken in one of three voices:
//   system  the browser's speechSynthesis (offline, no setup)
//   mine    clips you recorded yourself, kept in IndexedDB on this device
//   ai      a voice server behind /api/tts (Qwen or any local OpenAI-style TTS)
import { isCJK } from './letter.js';

const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 987.77, 1046.5, 1174.66];
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|grandma|grandpa|rocko|shelley|sandy|flo\b|eddy|reed/i;
const TTS_URL = new URL('../../api/tts', import.meta.url).href;

function openStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('pinch-letter', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('clips');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store(mode, run) {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('clips', mode);
    const request = run(tx.objectStore('clips'));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
  }).finally(() => db.close());
}

export function scoreVoice(voice) {
  let score = 0;
  if (/premium|enhanced|neural|natural|siri|优化|高级/i.test(voice.name)) score += 6;
  if (/google|microsoft/i.test(voice.name)) score += 3;
  if (/samantha|ava|zoe|tingting|婷婷|meijia|xiaoxiao/i.test(voice.name)) score += 2;
  if (NOVELTY.test(voice.name)) score -= 10;
  if (voice.localService) score += 1;
  return score;
}

export function createAudio() {
  let ctx = null;
  let tap = null; // MediaStream destination so recordings include the sound
  const clips = new Map(); // word -> AudioBuffer
  const remote = new Map(); // word -> AudioBuffer
  let playing = null;

  function ensure() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      tap = ctx.createMediaStreamDestination?.() ?? null;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function output(node) {
    node.connect(ctx.destination);
    if (tap) node.connect(tap);
  }

  /** Call from a click so iOS and Chrome allow sound later. */
  function unlock() {
    ensure();
    if ('speechSynthesis' in window) {
      const silent = new SpeechSynthesisUtterance(' ');
      silent.volume = 0;
      speechSynthesis.speak(silent);
    }
  }

  function chime(index) {
    ensure();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = NOTES[index % NOTES.length];
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
    osc.connect(gain);
    output(gain);
    osc.start();
    osc.stop(ctx.currentTime + 0.55);
  }

  function play(buffer) {
    ensure();
    playing?.stop();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    output(source);
    // Skip the silence recordings usually start with.
    const samples = buffer.getChannelData(0);
    let start = 0;
    while (start < samples.length && Math.abs(samples[start]) < 0.02) start++;
    source.start(0, start < samples.length ? Math.max(0, start / buffer.sampleRate - 0.05) : 0);
    playing = source;
    return new Promise((resolve) => (source.onended = resolve));
  }

  const voices = () => window.speechSynthesis?.getVoices() ?? [];

  function voicesFor(text) {
    const lang = isCJK(text) ? 'zh' : 'en';
    return voices()
      .filter((v) => v.lang.toLowerCase().startsWith(lang))
      .sort((a, b) => scoreVoice(b) - scoreVoice(a));
  }

  function speakSystem(text, preferred) {
    if (!('speechSynthesis' in window)) return;
    const utterance = new SpeechSynthesisUtterance(text);
    const list = voicesFor(text);
    const voice = list.find((v) => v.name === preferred) ?? list[0];
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? (isCJK(text) ? 'zh-CN' : 'en-US');
    utterance.rate = 0.95;
    utterance.pitch = 1.05;
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
  }

  async function speakRemote(text) {
    let buffer = remote.get(text);
    if (!buffer) {
      const response = await fetch(TTS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (!response.ok) throw new Error(`tts ${response.status}`);
      buffer = await ensure().decodeAudioData(await response.arrayBuffer());
      remote.set(text, buffer);
    }
    await play(buffer);
  }

  async function clip(word) {
    if (clips.has(word)) return clips.get(word);
    const blob = await store('readonly', (s) => s.get(word)).catch(() => null);
    if (!blob) return null;
    const buffer = await ensure().decodeAudioData(await blob.arrayBuffer());
    clips.set(word, buffer);
    return buffer;
  }

  /** `words` lets "mine" mode read a whole sentence from single-word clips. */
  async function say(text, { mode, voice, words } = {}) {
    try {
      if (mode === 'mine') {
        const parts = await Promise.all((words ?? [text]).map(clip));
        if (parts.every(Boolean)) {
          for (const part of parts) await play(part);
          return;
        }
      } else if (mode === 'ai') {
        await speakRemote(text);
        return;
      }
    } catch (error) {
      console.warn('voice fallback', error);
    }
    speakSystem(text, voice);
  }

  /** Records one word from the microphone. Returns a function that stops it. */
  async function record(word, onDone) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const timer = setTimeout(() => stop(), 4000);
    function stop() {
      clearTimeout(timer);
      if (recorder.state !== 'inactive') recorder.stop();
    }
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: recorder.mimeType });
      await store('readwrite', (s) => s.put(blob, word));
      clips.delete(word);
      onDone?.();
    };
    recorder.start();
    return stop;
  }

  return {
    unlock,
    chime,
    say,
    record,
    voicesFor,
    hasClip: (word) => store('readonly', (s) => s.count(word)).then(Boolean, () => false),
    removeClip(word) {
      clips.delete(word);
      return store('readwrite', (s) => s.delete(word));
    },
    async remoteStatus() {
      try {
        const response = await fetch(TTS_URL, { headers: { Accept: 'application/json' } });
        const data = response.ok ? await response.json() : null;
        return data?.available ? data : null;
      } catch {
        return null;
      }
    },
    get stream() {
      ensure();
      return tap?.stream ?? null;
    },
  };
}
