import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LIMITS } from '../assets/js/config.js';
import { decodeLetter, encodeLetter, isCJK, normalizeLetter, sentenceOf } from '../assets/js/letter.js';

const hashOf = (value) =>
  `#l=${Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')}`;
const blank = ['', '', '', '', '', '', '', ''];

const sample = {
  to: '小雨',
  from: 'Baily',
  words: ['我', '喜欢', '你', '', '好久', '了', '', '💖'],
  effects: ['', '', '', 'kiss', '', '', 'hearts', 'flowers'],
};

describe('encode and decode', () => {
  test('round-trips CJK and emoji through a URL-safe code', () => {
    const code = encodeLetter(sample);
    assert.match(code, /^[A-Za-z0-9_-]+$/);
    assert.deepEqual(decodeLetter(`#l=${code}`), sample);
  });

  test('finds l= in a full URL or after another hash parameter', () => {
    const code = encodeLetter(sample);
    assert.deepEqual(decodeLetter(`https://example.com/app/?demo#l=${code}`), sample);
    assert.deepEqual(decodeLetter(`#x=1&l=${code}`), sample);
  });

  test('returns null when there is no letter', () => {
    for (const hash of [undefined, null, '', '#', '#l=', '#write', `?l=${encodeLetter(sample)}`]) {
      assert.equal(decodeLetter(hash), null, String(hash));
    }
  });

  test('returns null, without throwing, for malformed input', () => {
    const cases = {
      'not base64': '#l=!!!',
      'impossible base64 length': '#l=A',
      'not JSON': hashOf('hello'),
      'truncated JSON': hashOf('{"v":1,"w":["a"'),
      'JSON null': hashOf('null'),
      'JSON number': hashOf('42'),
      'no version': hashOf({ w: ['a'] }),
      'other version': hashOf({ v: 2, w: ['a'] }),
      'version as text': hashOf({ v: '1', w: ['a'] }),
      'no words': hashOf({ v: 1, t: 'x' }),
      'words not a list': hashOf({ v: 1, w: 5 }),
      'all words blank': hashOf({ v: 1, w: ['', '   '] }),
      'very long garbage': `#l=${'A'.repeat(5000)}`,
    };
    for (const [name, hash] of Object.entries(cases)) assert.equal(decodeLetter(hash), null, name);
  });

  test('drops unknown effects and extra slots from a crafted link', () => {
    const letter = decodeLetter(
      hashOf({ v: 1, w: Array(20).fill('a'), e: ['kiss', 'explode', '<img>', 7, null, 'hearts'] }),
    );
    assert.equal(letter.words.length, 8);
    assert.deepEqual(letter.effects, ['kiss', '', '', '', '', 'hearts', '', '']);
    assert.equal(letter.to, '');
    assert.equal(letter.from, '');
  });
});

describe('limits', () => {
  test('normalizeLetter fills in a complete letter from nothing', () => {
    for (const raw of [undefined, null, {}]) {
      assert.deepEqual(normalizeLetter(raw), { to: '', from: '', words: blank, effects: blank });
    }
  });

  test('truncates names and words by characters, never splitting an emoji', () => {
    const letter = normalizeLetter({
      to: '💖'.repeat(LIMITS.name + 5),
      from: 'f'.repeat(LIMITS.name + 5),
      words: ['汉'.repeat(LIMITS.word + 5), '👍'.repeat(LIMITS.word + 5)],
    });
    assert.equal(letter.to, '💖'.repeat(LIMITS.name));
    assert.equal(letter.from, 'f'.repeat(LIMITS.name));
    assert.equal(letter.words[0], '汉'.repeat(LIMITS.word));
    assert.equal(letter.words[1], '👍'.repeat(LIMITS.word));
  });

  test('trims surrounding spaces', () => {
    const letter = normalizeLetter({ to: '  Sam  ', words: [' hi '] });
    assert.equal(letter.to, 'Sam');
    assert.equal(letter.words[0], 'hi');
  });

  test('truncation also applies to words read from a link', () => {
    const letter = decodeLetter(hashOf({ v: 1, t: 'n'.repeat(100), w: ['w'.repeat(100)] }));
    assert.equal(letter.to.length, LIMITS.name);
    assert.equal(letter.words[0].length, LIMITS.word);
  });

  test('the largest possible letter still fits in a link and decodes', () => {
    const full = {
      to: '💖'.repeat(LIMITS.name),
      from: '💖'.repeat(LIMITS.name),
      words: Array(8).fill('💖'.repeat(LIMITS.word)),
      effects: Array(8).fill('flowers'),
    };
    const code = encodeLetter(full);
    assert.ok(code.length <= 2000, `code is ${code.length} characters`);
    assert.deepEqual(decodeLetter(`#l=${code}`), full);
  });
});

describe('sentences', () => {
  test('separates Latin words with spaces and skips empty fingers', () => {
    assert.equal(sentenceOf(['I', 'love', 'you', '', 'so', 'much', '', '']), 'I love you so much');
    assert.equal(sentenceOf(blank), '');
    assert.equal(sentenceOf([]), '');
  });

  test('joins CJK words without spaces', () => {
    assert.equal(sentenceOf(['我', '喜欢', '你', '', '好久', '了']), '我喜欢你好久了');
    assert.equal(sentenceOf(['だい', 'すき']), 'だいすき');
  });

  test('keeps a space where CJK meets Latin', () => {
    assert.equal(sentenceOf(['我', 'love', '你']), '我 love 你');
  });

  test('isCJK spots Chinese, Japanese and Korean only', () => {
    for (const text of ['你', 'か', 'カ', '한', 'love 你']) assert.ok(isCJK(text), text);
    for (const text of ['', 'love', 'été', '123', '💖']) assert.ok(!isCJK(text), text);
  });
});

test('a lone I is spoken as a word, not as a capital letter', async () => {
  const { speakable } = await import('../assets/js/letter.js');
  assert.equal(speakable('I'), 'i');
  assert.equal(speakable('I love you'), 'I love you');
  assert.equal(speakable('A'), 'A');
});
