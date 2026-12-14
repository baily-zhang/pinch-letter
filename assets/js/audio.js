// Sounds: a chime per finger, plus the word spoken in one of three voices:
//   system  the browser's speechSynthesis (offline, no setup)
//   mine    clips you recorded yourself, kept in IndexedDB on this device
//   ai      a voice server behind /api/tts (Qwen or any local OpenAI-style TTS)
import { isCJK, sentenceOf, speakable } from './letter.js';
import { createSpeechQueue, createVoiceCache, speakOnce } from './speech.js';

const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 987.77, 1046.5, 1174.66];
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|grandma|grandpa|rocko|shelley|sandy|flo\b|eddy|reed/i;
const TTS_URL = new URL('../../api/tts', import.meta.url).href;
const SAY_URL = new URL('../../api/say', import.meta.url).href;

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

/**
 * Voices for a language, best first. The region matters: the browser lists the
 * Taiwanese "Meijia" before "Tingting", and it cuts simplified Chinese short.
 */
export function rankVoices(voices, lang) {
  const home = lang === 'zh' ? 'zh-cn' : 'en-us';
  const rank = (voice) => {
    const region = voice.lang.toLowerCase().replace('_', '-');
    return scoreVoice(voice) + (region === home ? 3 : 0) - (region === 'zh-hk' ? 5 : 0);
  };
  return voices.filter((v) => v.lang.toLowerCase().startsWith(lang)).sort((a, b) => rank(b) - rank(a));
}

export function createAudio() {
  let ctx = null;
  let tap = null; // MediaStream destination so recordings include the sound
  let analyser = null;
  let spectrum = null;
  const clips = new Map(); // word -> AudioBuffer
  // What became of the last few words, for ?debug.
  const history = [];
  const notes = []; // the same entries, timed and kept longer, for the debug log
  function note(entry) {
    history.push(entry);
    notes.push({ t: Math.round(performance.now()), entry });
    if (notes.length > 1000) notes.shift();
    if (history.length > 6) history.shift();
  }
  const enqueue = createSpeechQueue({ max: 8, join: sentenceOf, onDrop: (word) => note(`${word}(跳过)`) });

  function ensure() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      tap = ctx.createMediaStreamDestination?.() ?? null;
      // With nothing connected Chrome records no audio at all, so the quiet parts
      // went missing and every sound in a recording ran ahead of the picture.
      const silence = tap && ctx.createConstantSource?.();
      if (silence) {
        silence.offset.value = 0;
        silence.connect(tap);
        silence.start();
      }
    }
    // 'suspended', or Safari's 'interrupted' after a call or a tab switch.
    if (ctx.state !== 'running') ctx.resume()?.catch(() => {});
    return ctx;
  }

  function output(node) {
    node.connect(ctx.destination);
    if (tap) node.connect(tap);
  }

  // Optional clips for the easter eggs (assets/sounds, not in git). Without
  // one, a sound is synthesised instead.
  const loaded = new Map();
  function loadClip(name) {
    if (!loaded.has(name)) {
      loaded.set(name, fetch(new URL(`../sounds/${name}.wav`, import.meta.url))
        .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error('no clip'))))
        .then((data) => ensure().decodeAudioData(data))
        .catch(() => null));
    }
    return loaded.get(name);
  }

  function playClip(buffer, volume = 1) {
    ensure();
    const node = ctx.createBufferSource();
    const gain = ctx.createGain();
    node.buffer = buffer;
    gain.gain.value = volume;
    node.connect(gain);
    output(gain);
    node.start();
    return node;
  }

  let noise = null;
  /** The "ss" at the end of a synthesised "huss". */
  function hiss(delay, length, volume) {
    ensure();
    if (!noise) {
      noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const at = ctx.currentTime + delay;
    const node = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    node.buffer = noise;
    filter.type = 'highpass';
    filter.frequency.value = 4500;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    node.connect(filter).connect(gain);
    output(gain);
    node.start(at);
    node.stop(at + length + 0.02);
  }

  /** Call from a click so iOS and Chrome allow sound later. */
  function unlock() {
    ensure();
    loadClip('foot');
    loadClip('huss-left');
    loadClip('huss-right');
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

  let clipsEnd = 0; // when the clips now sounding will be over, on the audio clock
  function play(buffer, at = 0) {
    ensure();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    output(source);
    // Skip the silence recordings usually start with.
    const samples = buffer.getChannelData(0);
    let start = 0;
    while (start < samples.length && Math.abs(samples[start]) < 0.02) start++;
    clipsEnd = Math.max(clipsEnd, (at || ctx.currentTime) + buffer.duration - start / buffer.sampleRate);
    source.start(at, start < samples.length ? Math.max(0, start / buffer.sampleRate - 0.05) : 0);
    return new Promise((resolve) => {
      source.onended = resolve;
      // A suspended context never ends a clip; do not hold up the next word.
      setTimeout(resolve, buffer.duration * 1000 + 1000);
    });
  }

  /** One swept note: [time, frequency] points, played through the recorder too. */
  function sweep(type, points, { delay = 0, volume = 0.18, wobble = 0 } = {}) {
    ensure();
    const start = ctx.currentTime + delay;
    const end = start + points.at(-1)[0];
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(points[0][1], start);
    for (const [at, hz] of points.slice(1)) osc.frequency.exponentialRampToValueAtTime(hz, start + at);
    if (wobble) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = wobble;
      depth.gain.value = points[0][1] * 0.08;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(start);
      lfo.stop(end);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
    gain.gain.setValueAtTime(volume, Math.max(start + 0.02, end - 0.08));
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain);
    output(gain);
    osc.start(start);
    osc.stop(end + 0.02);
  }

  /** The easter-egg sounds. */
  let beatNode = null;
  const funny = {
    /** One "huss" for one hand: 0 is the left one, 1 the right, a little higher. */
    async huss(side) {
      const buffer = await loadClip(side ? 'huss-right' : 'huss-left');
      if (buffer) {
        beatNode?.stop();
        beatNode = playClip(buffer, 0.6); // it repeats, so keep it gentle
        return;
      }
      const pitch = side ? 250 : 190;
      sweep('sawtooth', [[0, pitch * 1.25], [0.11, pitch]], { volume: 0.13 });
      hiss(0.09, 0.1, 0.12);
    },
    /** The clip, once; failing that, a rubber squeak twice and a boing. */
    async foot() {
      const buffer = await loadClip('foot');
      if (buffer) {
        playClip(buffer);
        return;
      }
      [0, 0.2].forEach((delay) => sweep('square', [[0, 700], [0.07, 1700], [0.16, 900]], { delay, volume: 0.09 }));
      sweep('sine', [[0, 420], [0.6, 90]], { delay: 0.44, wobble: 18, volume: 0.25 });
    },
  };

  const voices = () => window.speechSynthesis?.getVoices() ?? [];

  const voicesFor = (text) => rankVoices(voices(), isCJK(text) ? 'zh' : 'en');

  async function speakSystem(text, preferred, asked = performance.now()) {
    if (!('speechSynthesis' in window)) return;
    const list = voicesFor(text);
    const voice = list.find((v) => v.name === preferred) ?? list[0];
    const began = performance.now();
    const heard = await speakOnce(speechSynthesis, () => {
      const utterance = new SpeechSynthesisUtterance(speakable(text));
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang ?? (isCJK(text) ? 'zh-CN' : 'en-US');
      utterance.rate = 0.95;
      utterance.pitch = 1.05;
      return utterance;
    });
    note(`${text}${heard ? '✓' : '✗'} +${((began - asked) / 1000).toFixed(1)}s ${voice?.name ?? ''}`);
  }

  async function fetchRemote(text) {
    const response = await fetch(TTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(35_000),
    });
    if (!response.ok) throw Object.assign(new Error(`tts ${response.status}`), { status: response.status });
    return ensure().decodeAudioData(await response.arrayBuffer());
  }
  const remote = createVoiceCache(fetchRemote);

  // The Mac's voice by way of the local server: unlike speechSynthesis, it can be recorded.
  const spoken = new Map();
  let sayProbe = null;
  function hasSay() {
    sayProbe ??= fetch(SAY_URL, { signal: AbortSignal.timeout(3000) })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => Boolean(data?.available))
      .catch(() => false);
    return sayProbe;
  }
  async function robot(text) {
    if (!(await hasSay())) return null;
    if (!spoken.has(text)) {
      spoken.set(text, fetch(SAY_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(20_000) })
        .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`say ${response.status}`))))
        .then((data) => ensure().decodeAudioData(data))
        .catch(() => {
          spoken.delete(text); // the server may be there next time
          return null;
        }));
    }
    return spoken.get(text);
  }
  /** Ahead of the pinches, one at a time: eight at once took the Mac 5 s each. */
  async function prepareRobot(words) {
    if (!(await hasSay())) return;
    for (const word of words) await robot(word);
  }

  async function sayRobot(text, voice) {
    const asked = performance.now();
    const buffer = await robot(text);
    if (!buffer) return saySystem(text, voice, asked);
    ensure();
    const at = Math.max(ctx.currentTime, Math.min(clipsEnd - 0.1, ctx.currentTime + 0.25));
    play(buffer, at);
    note(`${text}✓ +${((performance.now() - asked) / 1000 + at - ctx.currentTime).toFixed(1)}s say`);
  }

  /** Two soft falling notes: not that one. */
  function wrong() {
    sweep('sine', [[0, 392], [0.13, 370]], { volume: 0.11 });
    sweep('sine', [[0, 294], [0.22, 262]], { delay: 0.16, volume: 0.11 });
  }

  /**
   * Makes the cloned voice for `words` ahead of the pinches, one at a time.
   * Returns the ones the voice refused.
   */
  let round = 0;
  async function prepare(words) {
    const mine = ++round;
    const refused = [];
    for (const word of words) {
      if (mine !== round) return [];
      if (!(await remote.get(speakable(word))) && remote.refused(speakable(word))) refused.push(word);
    }
    return refused;
  }

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // The fetch goes on after giving up on it, so the word is there next time.
  const cloned = (text, wait) => Promise.race([remote.get(speakable(text)), pause(wait).then(() => null)]);

  function saySystem(text, voice, asked = performance.now()) {
    enqueue((merged) => speakSystem(merged, voice, asked), { word: text, label: text });
  }

  /**
   * A pinched word sounds at once. If the last one is still going it gets a
   * short head start and then they overlap: the voice must not trail the hand.
   */
  async function sayClip(text, { mode, voice }) {
    const asked = performance.now();
    let buffer = null;
    try {
      if (mode === 'mine') buffer = await clip(text);
      else if (!remote.refused(speakable(text))) buffer = await cloned(text, 600);
    } catch (error) {
      console.warn('voice fallback', error);
    }
    if (!buffer) {
      if (mode === 'ai') note(`${text}(没有克隆声音,用系统声音)`);
      return saySystem(text, voice, asked);
    }
    ensure();
    const at = Math.max(ctx.currentTime, Math.min(clipsEnd - 0.1, ctx.currentTime + 0.25));
    play(buffer, at);
    note(`${text}✓ +${((performance.now() - asked) / 1000 + at - ctx.currentTime).toFixed(1)}s ${mode === 'ai' ? 'AI' : '录音'}`);
  }

  /** The whole line, after the last word has been heard out. */
  async function saySentence(text, { mode, voice, words }) {
    let parts = null;
    try {
      if (mode === 'mine') parts = await Promise.all(words.map(clip));
      else if (mode === 'ai') parts = [await cloned(text, 8000)];
    } catch (error) {
      console.warn('voice fallback', error);
    }
    const tail = () => Math.max(0, clipsEnd - (ctx?.currentTime ?? 0)) * 1000;
    if (parts?.every(Boolean)) {
      await pause(tail() + 350);
      for (const part of parts) await play(part);
      note(`${text}✓ ${mode === 'ai' ? 'AI' : '录音'}`);
      return;
    }
    enqueue(async () => {
      await pause(tail() + 350);
      await speakSystem(text, voice);
    }, { keep: true, label: text });
  }

  /**
   * Says a pinched word, or with `words` the whole line they make ("mine" mode
   * reads it from the single-word clips).
   */
  function say(text, options = {}) {
    if (options.words) saySentence(text, options);
    else if (options.mode === 'mine' || options.mode === 'ai') sayClip(text, options);
    else if (options.mode === 'robot') sayRobot(text, options.voice);
    else saySystem(text, options.voice);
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

  /** Decodes the sound of an audio or video file. */
  const decode = (data) => ensure().decodeAudioData(data);

  /** Plays `start`..`end` seconds of `buffer`. Returns a function that stops it. */
  function segment(buffer, start, end) {
    ensure();
    if (!analyser && ctx.createAnalyser) {
      analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.72;
      spectrum = new Uint8Array(analyser.frequencyBinCount);
    }
    const node = ctx.createBufferSource();
    const gain = ctx.createGain();
    const length = Math.max(0.1, Math.min(end, buffer.duration) - start);
    const now = ctx.currentTime;
    node.buffer = buffer;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.02);
    gain.gain.setValueAtTime(1, now + length - 0.08);
    gain.gain.linearRampToValueAtTime(0, now + length);
    node.connect(gain);
    if (analyser) gain.connect(analyser);
    output(gain);
    node.start(now, start, length);
    return () => node.stop();
  }

  /** Live level (0..1) and frequency bars of the song clip currently sounding. */
  function levels(count = 20) {
    if (!analyser || !spectrum) return { energy: 0, bars: null };
    analyser.getByteFrequencyData(spectrum);
    const usable = Math.min(spectrum.length, 48);
    let bass = 0;
    const bassBins = Math.min(8, usable);
    for (let i = 0; i < bassBins; i++) bass += spectrum[i];
    const energy = bassBins ? bass / (bassBins * 255) : 0;
    const bars = Array.from({ length: count }, (_, i) => {
      const from = Math.floor((i * usable) / count);
      const to = Math.max(from + 1, Math.floor(((i + 1) * usable) / count));
      let sum = 0;
      for (let j = from; j < to; j++) sum += spectrum[j];
      return sum / ((to - from) * 255);
    });
    return { energy, bars };
  }

  return {
    unlock,
    decode,
    segment,
    levels,
    chime,
    funny,
    say,
    prepare,
    prepareRobot,
    wrong,
    note,
    history,
    notes,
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
