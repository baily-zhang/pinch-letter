// "Songs" mode (app/?songs): five songs, each a line to say finger by finger and
// then hear sung. The clips are assets/songs/1.wav to 5.wav; they and the
// lyrics are not under the MIT license (see THIRD_PARTY_NOTICES.md). Default lines are built in and editable in the panel.
import { DEFAULT_SONG_LINES, splitLine } from './song-lines.js';
import { el } from './panel.js';
import { t } from './i18n.js';

export const SONGS = DEFAULT_SONG_LINES.length;
export const LINE_LIMIT = 80;
// Until a line is pasted, numbers stand in so the set can still be tried.
export const PLACEHOLDER = ['1', '2', '3', '4'];

export function songDefaults(base) {
  return { ...structuredClone(base), words: Array(8).fill(''), effects: Array(8).fill(''), songLines: [...DEFAULT_SONG_LINES], set: 0, voiceMode: 'system' };
}

export function createSongPlayer(audio) {
  const clips = Array(SONGS).fill(null);
  let stop = null;
  let playing = null; // { index, until }
  let loading = null;

  const fetchClip = (i) => fetch(new URL(`../songs/${i + 1}.wav`, import.meta.url))
    .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error('no clip'))))
    .then((data) => audio.decode(data))
    .then((buffer) => (clips[i] = buffer))
    .catch(() => null);

  return {
    load() {
      loading ??= Promise.all(clips.map((_, i) => fetchClip(i)));
      return loading;
    },
    /** Seconds of song `index`, 0 if this computer has no clip for it. */
    length: (index) => clips[index]?.duration ?? 0,
    play(index, now = performance.now()) {
      const buffer = clips[index];
      if (!buffer) return false;
      this.stop();
      stop = audio.segment(buffer, 0, buffer.duration);
      playing = { index, until: now + buffer.duration * 1000 };
      return true;
    },
    stop() {
      stop?.();
      stop = null;
      playing = null;
    },
    /** Which song is sounding, or -1. */
    current(now) {
      return playing && now < playing.until ? playing.index : -1;
    },
  };
}

/** One box for all five lines: paste them in one go. */
export function linesBox(settings, onChange) {
  return el('textarea', {
    rows: 6,
    className: 'lines-box',
    placeholder: t('songPaste'),
    ariaLabel: t('songPaste'),
    value: settings.songLines.join('\n').trimEnd(),
    // Saved as it is typed: closing the panel must not lose a line.
    oninput: (e) => {
      const rows = e.target.value.split('\n').map((row) => row.trim().slice(0, LINE_LIMIT)).filter(Boolean);
      settings.songLines = Array.from({ length: SONGS }, (_, i) => rows[i] ?? '');
      onChange();
    },
  });
}

/** The songs version of the settings panel: the lines, how they split, the voice. */
export function renderSongPanel(root, app) {
  const { settings, player } = app;
  const redraw = () => renderSongPanel(root, app);
  const split = el('div');
  const showSplit = () => split.replaceChildren(...settings.songLines.map((line, i) => el('div', { className: 'song' },
    el('button', { type: 'button', textContent: `▶ ${i + 1}`, ariaLabel: t('songPlay'), onclick: () => player.play(i) }),
    el('small', { textContent: splitLine(line).join(' · ') || t('songName', { n: i + 1 }) }))));
  showSplit();
  const voice = el('select', {
    ariaLabel: t('voice'),
    onchange: (e) => {
      settings.voiceMode = e.target.value;
      app.save();
      app.linesChanged();
      redraw();
    },
  },
  el('option', { value: 'system', textContent: t('songRobot'), selected: settings.voiceMode !== 'ai' }),
  el('option', { value: 'ai', textContent: t('voiceAI'), selected: settings.voiceMode === 'ai' }));
  root.replaceChildren(
    el('div', { className: 'row' }, el('h2', { textContent: t('songHeading') }), el('button', { type: 'button', textContent: '✕', ariaLabel: t('close'), onclick: app.close })),
    el('p', { className: 'hint', textContent: t('songHint') }),
    linesBox(settings, () => {
      app.save();
      app.linesChanged();
      showSplit();
    }),
    split,
    el('div', { className: 'row' }, voice),
    el('p', { className: 'hint', textContent: t(settings.voiceMode === 'ai' ? 'songVoiceAI' : 'songVoiceRobot') }),
  );
}
