// Words take turns. Cutting the current one with speechSynthesis.cancel() lost
// sounds: the word in progress stopped short, and Chrome often swallows an
// utterance that follows cancel() too closely.

/** Runs one speaking job at a time, in order. `keep` jobs (a whole sentence) are never dropped. */
export function createSpeechQueue({ max = 3, onDrop, join = (words) => words.join(' ') } = {}) {
  const waiting = [];
  let busy = false;

  async function pump() {
    if (busy) return;
    busy = true;
    while (waiting.length) {
      const job = waiting.shift();
      // Words that piled up are said in one breath, so the voice catches up.
      const words = job.word === undefined ? null : [job.word];
      while (words && waiting[0]?.word !== undefined) words.push(waiting.shift().word);
      try {
        await job.run(words && join(words));
      } catch (error) {
        console.warn('speech', error);
      }
    }
    busy = false;
  }

  return (run, { keep = false, label, word } = {}) => {
    waiting.push({ run, keep, label, word });
    // A flurry of pinches: drop the oldest word still waiting.
    while (waiting.filter((job) => !job.keep).length > max) {
      const [old] = waiting.splice(waiting.findIndex((job) => !job.keep), 1);
      onDrop?.(old.label);
    }
    pump();
  };
}

/**
 * Speaks `make()` and resolves when it is over: true if it was spoken. If the
 * browser never starts it, or fails, it is tried once more.
 */
export function speakOnce(synth, make, { startMs = 2000, endMs, gapMs = 120 } = {}) {
  return new Promise((resolve) => {
    let attempt = 0;
    const go = () => {
      const first = ++attempt === 1;
      const utterance = make();
      const limit = endMs ?? 2500 + 500 * utterance.text.length;
      let over = false;
      let timer = 0;
      let waits = 0;
      const finish = () => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        resolve(true);
      };
      const fail = () => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        synth.cancel();
        if (first) setTimeout(go, gapMs);
        else resolve(false);
      };
      const started = () => {
        clearTimeout(timer);
        timer = setTimeout(finish, limit); // "end" sometimes never comes
      };
      utterance.onstart = started;
      utterance.onend = finish;
      utterance.onerror = fail;
      // Some engines never say "start": speaking counts too. While something
      // else is still being said, wait rather than cut it off.
      const check = () => {
        if (synth.speaking && !synth.pending) started();
        else if (synth.speaking && waits++ < 3) timer = setTimeout(check, startMs);
        else fail();
      };
      timer = setTimeout(check, first ? startMs : startMs * 2);
      synth.resume(); // Chrome can be left paused, which mutes everything after
      synth.speak(utterance);
    };
    go();
  });
}

/**
 * Ways to write a single word. A voice server that checks its own pronunciation,
 * and remembers a failure, gets a fresh try with each.
 */
export function voiceVariants(text) {
  const cjk = /[\u3400-\u9fff]/.test(text);
  if (cjk ? [...text].length > 2 : /\s/.test(text.trim())) return [text];
  const [stop, bang, comma] = cjk ? ['。', '！', '，'] : ['.', '!', ','];
  return [...new Set([text, text + stop, text.toUpperCase(), text + bang, text + comma])];
}

/**
 * Cloned-voice audio by word, fetched once. `fetchOne(text)` rejects with a
 * `status`; only 502 (the voice refused or failed) is worth another spelling.
 * `get` resolves null when there is no audio; a refusal is kept for `retryMs`.
 */
export function createVoiceCache(fetchOne, { retryMs = 60_000, now = Date.now } = {}) {
  const made = new Map();
  async function make(word, entry) {
    for (const text of voiceVariants(word)) {
      try {
        return await fetchOne(text);
      } catch (error) {
        if (error.status === 502) continue;
        made.delete(word); // busy or unreachable: ask again next time
        return null;
      }
    }
    entry.refused = now();
    return null;
  }
  return {
    get(word) {
      let entry = made.get(word);
      if (!entry || (entry.refused !== undefined && now() - entry.refused > retryMs)) {
        entry = {};
        made.set(word, entry);
        entry.audio = make(word, entry);
      }
      return entry.audio;
    },
    refused: (word) => made.get(word)?.refused !== undefined,
  };
}
