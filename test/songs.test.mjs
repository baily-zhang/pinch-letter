import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInviteGate } from '../assets/js/invite-gate.js';

const gate = (more = {}) => createInviteGate({ songs: 3, quietMs: 1000, lastShown: 0, wallClock: () => 1e12, ...more });

test('popup: only after every song, and only once things are quiet', () => {
  const g = gate();
  g.played(0);
  g.played(1);
  assert.equal(g.due(0, false), false);
  assert.equal(g.due(5000, false), false);
  g.played(2);
  assert.equal(g.due(6000, true), false); // still sounding
  assert.equal(g.due(6500, false), false);
  g.played(0); // another pinch starts the wait again
  assert.equal(g.due(7000, false), false);
  assert.equal(g.due(7999, false), false);
  assert.equal(g.due(8000, false), true);
  assert.equal(g.due(20000, false), false);
});

test('popup: a saved recording earns it, and it rests for a few days', () => {
  const g = gate();
  g.recorded();
  assert.equal(g.due(0, false), false);
  assert.equal(g.due(1000, false), true);
  const soon = gate({ lastShown: 1e12 - 3600e3 });
  soon.recorded();
  assert.equal(soon.due(0, false), false);
  assert.equal(soon.due(5000, false), false);
});

test('a line is shared over the fingers, or cut where "/" says', async () => {
  const { splitLine } = await import('../assets/js/song-lines.js');
  assert.deepEqual(splitLine('一二三四'), ['一', '二', '三', '四']);
  const long = splitLine('一二三四五六七八九十key 甲乙');
  assert.equal(long.length, 8);
  assert.equal(long.join(''), '一二三四五六七八九十key甲乙');
  assert.ok(long.some((piece) => piece.includes('key')));
  assert.deepEqual(splitLine('I love you so much'), ['I', 'love', 'you', 'so', 'much']);
  // two halves: four pieces on each hand
  const halves = splitLine('甲乙丙丁戊己庚辛 子丑寅卯');
  assert.deepEqual(halves, ['甲乙', '丙丁', '戊己', '庚辛', '子', '丑', '寅', '卯']);
  assert.deepEqual(splitLine('甲乙 / 丙 ／ 丁戊'), ['甲乙', '丙', '丁戊']);
  assert.equal(splitLine('1/2/3/4/5/6/7/8/9/10').length, 8);
  assert.deepEqual(splitLine('  '), []);
});

test('only the next piece moves the line on, and repeats count in turn', async () => {
  const { nextStep } = await import('../assets/js/song-lines.js');
  const pieces = ['废', '废', '一', '费'];
  let at = 0;
  for (const word of ['废', '一', '废', '费', '一', '费']) at = nextStep(pieces, at, word);
  assert.equal(at, pieces.length);
});

test('saves from earlier versions load: `lines` is the hand-lines switch, not the lyrics', async () => {
  const { songSettings } = await import('../assets/js/song-lines.js');
  const defaults = { lines: true, words: Array(8).fill(''), songLines: ['', '', '', '', ''], set: 0 };
  // as merged by loadSettings: defaults first, the save on top
  const first = songSettings({ ...structuredClone(defaults), lines: true, words: ['第 1 首', '甲乙', '', '', '', '', '', ''] }, defaults);
  assert.deepEqual(first.songLines, ['', '甲乙', '', '', '']);
  assert.equal(first.lines, true);
  const second = songSettings({ ...structuredClone(defaults), lines: ['丙', '', '', '', ''], set: 3 }, defaults);
  assert.deepEqual(second.songLines, ['丙', '', '', '', '']);
  assert.equal(second.lines, true);
  assert.equal(second.set, 3);
  const broken = songSettings({ ...structuredClone(defaults), songLines: 7, set: 'x', lines: false }, defaults);
  assert.deepEqual(broken.songLines, defaults.songLines);
  assert.equal(broken.set, 0);
  assert.equal(broken.lines, false);
});

test('default song lines match the five songs and fill empty saves', async () => {
  const { DEFAULT_SONG_LINES, songSettings, splitLine } = await import('../assets/js/song-lines.js');
  assert.equal(DEFAULT_SONG_LINES.length, 5);
  for (const line of DEFAULT_SONG_LINES) {
    const pieces = splitLine(line);
    assert.equal(pieces.length, 8);
    assert.ok(pieces.every(Boolean));
  }
  const defaults = { lines: true, words: Array(8).fill(''), songLines: [...DEFAULT_SONG_LINES], set: 0 };
  const emptySave = songSettings({ ...structuredClone(defaults), songLines: ['', '', '', '', ''] }, defaults);
  assert.deepEqual(emptySave.songLines, DEFAULT_SONG_LINES);
  const custom = ['自定义1', '自定义2', '自定义3', '自定义4', '自定义5'];
  const customSave = songSettings({ ...structuredClone(defaults), songLines: [...custom] }, defaults);
  assert.deepEqual(customSave.songLines, custom);
});

test('dj lights: build up before the drop, peak during the song, and fade out cleanly', async () => {
  const { djEnvelope } = await import('../assets/js/render/dj.js');
  const show = { born: 1000, dropAt: 1900, endAt: 5900 };
  assert.equal(djEnvelope(999, show).active, false);
  const build = djEnvelope(1450, show);
  assert.equal(build.active, true);
  assert.ok(build.env > 0 && build.env < 0.6);
  assert.equal(build.drop, 0);
  const atDrop = djEnvelope(1910, show);
  assert.equal(atDrop.active, true);
  assert.equal(atDrop.drop, 1);
  assert.ok(atDrop.flash > 0.8);
  const mid = djEnvelope(3500, show);
  assert.equal(mid.drop, 1);
  assert.equal(mid.flash, 0);
  const fading = djEnvelope(5700, show);
  assert.equal(fading.active, true);
  assert.ok(fading.env > 0 && fading.env < 0.6);
  assert.equal(djEnvelope(5900, show).active, false);
});
