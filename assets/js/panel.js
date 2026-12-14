// The "E · words & voice" panel.
import { DEFAULTS, EFFECTS, FILTERS, LIMITS, PRESETS, SLOTS } from './config.js';
import { lang, setLang, t } from './i18n.js';

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

const option = (value, label, selected) => el('option', { value, textContent: label, selected: value === selected });

/**
 * app: { settings, save(), audio, ai, letter: {from, to}, setName(to),
 *        copyLetter(), toast(text), close() }
 */
export function renderPanel(root, app) {
  const { settings, audio } = app;
  const redraw = () => {
    const top = root.scrollTop;
    renderPanel(root, app);
    root.scrollTop = top;
  };
  const commit = () => {
    app.save();
    redraw();
  };

  const presets = el('div', { className: 'chips' }, ...PRESETS.map((preset) =>
    el('button', {
      type: 'button',
      textContent: preset.name,
      onclick: () => {
        settings.words = [...preset.words];
        settings.effects = [...preset.effects];
        commit();
      },
    })));

  let recording = null;
  const micControls = (index) => {
    const word = settings.words[index];
    if (settings.voiceMode !== 'mine' || !word) return el('span');
    const record = el('button', { type: 'button', textContent: '●', title: t('record'), ariaLabel: t('record') });
    const remove = el('button', { type: 'button', textContent: '✕', title: t('deleteClip'), ariaLabel: t('deleteClip'), hidden: true });
    audio.hasClip(word).then((has) => {
      record.classList.toggle('has', has);
      remove.hidden = !has;
    });
    record.onclick = async () => {
      if (recording) {
        recording();
        recording = null;
        return;
      }
      try {
        audio.unlock();
        record.classList.add('on');
        record.textContent = '■';
        recording = await audio.record(word, () => {
          recording = null;
          redraw();
          audio.say(word, { mode: 'mine' });
        });
      } catch {
        app.toast(t('micDenied'));
        redraw();
      }
    };
    remove.onclick = () => audio.removeClip(word).then(redraw);
    return el('span', { className: 'mic' }, record, remove);
  };

  const finger = (slot, index) => {
    const dot = el('span', { className: 'dot' });
    dot.style.background = slot.color;
    return el('div', { className: 'finger' },
      dot,
      el('small', { textContent: t('fingers')[index % 4] }),
      el('input', {
        type: 'text',
        value: settings.words[index],
        maxLength: LIMITS.word,
        placeholder: t('wordPlaceholder'),
        ariaLabel: `${t(slot.hand === 'left' ? 'leftHand' : 'rightHand')} ${t('fingers')[index % 4]}`,
        onchange: (e) => {
          settings.words[index] = e.target.value.trim();
          commit();
        },
      }),
      el('select', {
        ariaLabel: t('effect'),
        onchange: (e) => {
          settings.effects[index] = e.target.value;
          app.save();
        },
      }, ...EFFECTS.map((id) => option(id, t('effects')[id], settings.effects[index]))),
      micControls(index));
  };

  const voiceMode = el('select', {
    ariaLabel: t('voice'),
    onchange: (e) => {
      settings.voiceMode = e.target.value;
      commit();
      app.warmVoice();
    },
  },
  option('system', t('voiceSystem'), settings.voiceMode),
  option('mine', t('voiceMine'), settings.voiceMode),
  option('ai', t('voiceAI'), settings.voiceMode));

  let voiceDetail;
  if (settings.voiceMode === 'system') {
    const sample = settings.words.filter(Boolean).join(' ') || 'I love you';
    voiceDetail = el('div', { className: 'row' }, el('select', {
      ariaLabel: t('voiceSystem'),
      onchange: (e) => {
        settings.systemVoice = e.target.value;
        app.save();
        audio.say(sample, { mode: 'system', voice: settings.systemVoice });
      },
    }, option('', t('autoVoice'), settings.systemVoice),
    ...audio.voicesFor(sample).map((v) => option(v.name, `${v.name} (${v.lang})`, settings.systemVoice))));
  } else if (settings.voiceMode === 'mine') {
    voiceDetail = el('p', { className: 'hint', textContent: t('voiceMineHint') });
  } else {
    voiceDetail = el('p', { className: 'hint', textContent: app.ai ? t('voiceAIOn', app.ai) : t('voiceAIOff') });
  }

  const check = (key, label) => el('label', {},
    el('input', {
      type: 'checkbox',
      checked: Boolean(settings[key]),
      onchange: (e) => {
        settings[key] = e.target.checked;
        app.save();
      },
    }), ` ${label}`);

  const fromInput = el('input', {
    type: 'text', maxLength: LIMITS.name, value: app.letter.from, placeholder: t('fromPlaceholder'),
    oninput: (e) => (app.letter.from = e.target.value),
  });
  const toInput = el('input', {
    type: 'text', maxLength: LIMITS.name, value: app.letter.to, placeholder: t('namePlaceholder'),
    oninput: (e) => app.setName(e.target.value),
  });

  root.replaceChildren(
    el('header', {},
      el('h3', { textContent: t('panelTitle') }),
      el('span', { className: 'chips' },
        el('button', { type: 'button', textContent: lang === 'zh' ? 'EN' : '中文', onclick: () => setLang(lang === 'zh' ? 'en' : 'zh') }),
        el('button', { type: 'button', textContent: '✕', ariaLabel: t('close'), onclick: app.close }))),
    el('h3', { textContent: t('presets') }), presets,
    el('h3', { textContent: t('leftHand') }), ...SLOTS.slice(0, 4).map(finger),
    el('h3', { textContent: t('rightHand') }), ...SLOTS.slice(4).map((slot, i) => finger(slot, i + 4)),
    el('h3', { textContent: t('voice') }),
    el('div', { className: 'row' }, voiceMode), voiceDetail,
    el('div', { className: 'checks' }, check('speak', t('speak')), check('gloss', t('gloss')), check('lines', t('lines')), check('mirror', t('mirror'))),
    el('h3', { textContent: t('filter') }),
    el('div', { className: 'row' }, el('select', {
      ariaLabel: t('filter'),
      onchange: (e) => {
        settings.filter = e.target.value;
        app.save();
      },
    }, ...FILTERS.map((id) => option(id, t('filters')[id], settings.filter)))),
    el('h3', { textContent: t('send') }),
    el('div', { className: 'row' }, toInput, fromInput),
    el('button', { type: 'button', className: 'send', textContent: t('makeLink'), onclick: app.copyLetter }),
    el('button', {
      type: 'button', className: 'quiet', textContent: t('reset'),
      onclick: () => {
        Object.assign(settings, structuredClone(DEFAULTS), { cameraId: settings.cameraId, mirror: settings.mirror });
        commit();
      },
    }),
  );
}
