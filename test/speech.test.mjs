import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSpeechQueue, createVoiceCache, speakOnce, voiceVariants } from '../assets/js/speech.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A stand-in for speechSynthesis; `swallow` utterances never start. */
function fakeSynth({ swallow = 0, ms = 15 } = {}) {
  const synth = {
    heard: [],
    speaking: false,
    pending: false,
    resume() {},
    cancel() {},
    speak(u) {
      if (swallow-- > 0) return;
      setTimeout(() => {
        u.onstart?.();
        setTimeout(() => {
          synth.heard.push(u.text);
          u.onend?.();
        }, ms);
      }, 1);
    },
  };
  return synth;
}

test('words and then the sentence are all heard, in order, none cut off', async () => {
  const synth = fakeSynth();
  const enqueue = createSpeechQueue();
  const say = (text, options) => enqueue(() => speakOnce(synth, () => ({ text })), options);
  say('好久');
  say('了');
  say('我喜欢你好久了', { keep: true });
  await wait(150);
  assert.deepEqual(synth.heard, ['好久', '了', '我喜欢你好久了']);
});

test('a flurry drops the oldest waiting word, never the sentence', async () => {
  const synth = fakeSynth();
  const enqueue = createSpeechQueue({ max: 2 });
  const say = (text, options) => enqueue(() => speakOnce(synth, () => ({ text })), options);
  say('a');
  say('all', { keep: true });
  for (const word of ['b', 'c', 'd']) say(word);
  await wait(200);
  assert.deepEqual(synth.heard, ['a', 'all', 'c', 'd']);
});

test('an utterance the browser swallows is tried once more', async () => {
  const synth = fakeSynth({ swallow: 1 });
  await speakOnce(synth, () => ({ text: '了' }), { startMs: 30, gapMs: 5 });
  await wait(40);
  assert.deepEqual(synth.heard, ['了']);
});

test('one that never starts does not block the next', async () => {
  const synth = fakeSynth({ swallow: 2 });
  const enqueue = createSpeechQueue();
  for (const text of ['lost', 'next']) enqueue(() => speakOnce(synth, () => ({ text }), { startMs: 20, gapMs: 5 }));
  await wait(200);
  assert.deepEqual(synth.heard, ['next']);
});

test('simplified Chinese gets the mainland voice, though the Taiwanese one is listed first', async () => {
  const { rankVoices } = await import('../assets/js/audio.js');
  const voice = (name, lang) => ({ name, lang, localService: true });
  const list = [voice('Meijia', 'zh-TW'), voice('Sinji', 'zh-HK'), voice('Grandma', 'zh-CN'), voice('Tingting', 'zh-CN'), voice('Samantha', 'en-US')];
  assert.deepEqual(rankVoices(list, 'zh').map((v) => v.name), ['Tingting', 'Meijia', 'Sinji', 'Grandma']);
  assert.equal(rankVoices(list, 'en')[0].name, 'Samantha');
});

test('it says whether the word was spoken, and names the ones it had to skip', async () => {
  assert.equal(await speakOnce(fakeSynth(), () => ({ text: '快' }), { startMs: 30, gapMs: 5 }), true);
  assert.equal(await speakOnce(fakeSynth({ swallow: 2 }), () => ({ text: '乐' }), { startMs: 20, gapMs: 5 }), false);
  const skipped = [];
  const enqueue = createSpeechQueue({ max: 1, onDrop: (word) => skipped.push(word) });
  for (const word of ['a', 'b', 'c']) enqueue(() => wait(10), { label: word });
  await wait(60);
  assert.deepEqual(skipped, ['b']);
});

test('a single word gets several spellings, a sentence only one', () => {
  assert.deepEqual(voiceVariants('much'), ['much', 'much.', 'MUCH', 'much!', 'much,']);
  assert.deepEqual(voiceVariants('都'), ['都', '都。', '都！', '都，']);
  assert.deepEqual(voiceVariants('I love you'), ['I love you']);
  assert.deepEqual(voiceVariants('谢谢你一直都在'), ['谢谢你一直都在']);
});

test('the voice cache retries a refused word with another spelling, and fetches it once', async () => {
  const asked = [];
  const fail = (status) => Promise.reject(Object.assign(new Error('tts'), { status }));
  let time = 0;
  const cache = createVoiceCache((text) => {
    asked.push(text);
    return text === 'MUCH' ? Promise.resolve('audio') : fail(502);
  }, { now: () => time });
  assert.equal(await cache.get('much'), 'audio');
  assert.equal(await cache.get('much'), 'audio');
  assert.deepEqual(asked, ['much', 'much.', 'MUCH']);

  asked.length = 0;
  assert.equal(await cache.get('so'), null);
  assert.equal(await cache.get('so'), null);
  assert.equal(cache.refused('so'), true);
  assert.equal(asked.length, 5);
  time = 61_000;
  await cache.get('so');
  assert.equal(asked.length, 10);

  const busy = createVoiceCache(() => fail(429));
  assert.equal(await busy.get('you'), null);
  assert.equal(busy.refused('you'), false);
});

test('words that pile up are said in one go, and a sentence stays on its own', async () => {
  const said = [];
  const enqueue = createSpeechQueue({ join: (words) => words.join('') });
  const word = (text) => enqueue(async (merged) => { said.push(merged); await wait(20); }, { word: text });
  for (const text of ['谢', '你', '一直']) word(text);
  enqueue(async () => said.push('line'), { keep: true });
  word('在');
  await wait(120);
  assert.deepEqual(said, ['谢', '你一直', 'line', '在']);
});
