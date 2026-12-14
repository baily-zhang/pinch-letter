import { PRESETS } from './config.js';
import { lang, setLang } from './i18n.js';
import { encodeLetter } from './letter.js';

const STRINGS = {
  zh: {
    docTitle: '指尖情书 · 捏一下手指，说出那句话',
    description: '打开摄像头，拇指轻点手指，说出指尖上的话。写一封指尖情书，发个链接寄给 TA。画面只在你的设备上处理。',
    moreApps: '更多 App',
    brand: '指尖情书',
    heroHint: '点指尖上的词，听它念出来',
    eggsTitle: '藏了三个彩蛋',
    egg1Title: '颠一颠',
    egg1Text: '双手一上一下，颠出 6 7，左右手各喊一声。',
    egg2Title: '比个心',
    egg2Text: '两只手拼成爱心，漫天都是小心心。',
    egg3Title: '亮个脚丫',
    egg3Text: '用手机给摄像头看一个 🦶，听听会发生什么。',
    switchTo: 'EN',
    switchLabel: 'Switch to English',
    pitch: '伸出手捏一下，指尖上的话就蹦出来，还会念给你听。',
    ticker: '捏一下 ✦ 比个心 ✦ 颠个 6 7 ✦ 亮个脚丫 🦶 ✦ 寄给 TA ✦ ',
    tryIt: '打开摄像头试试',
    writeOne: '写一封寄给 TA',
    heroNote: '画面不上传 · 不用注册 · 开源免费',
    howTitle: '怎么玩',
    step1Title: '伸出双手',
    step1Text: '打开摄像头，把两只手放进画面。指尖上会浮起一个个词。',
    step2Title: '捏一下手指',
    step2Text: '拇指点哪根手指，就念出哪个词，还会冒爱心、开花、印上唇印。',
    step3Title: '寄给 TA',
    step3Text: '发一个链接。TA 一根手指一根手指地拆开你的话，再回你一封。',
    extraFilters: '腮红 · 爱心眼镜 · 花环',
    extraWords: '每根手指的词都能改',
    extraRecord: '拍照和录制',
    extraVoice: '系统声音、自己录音，本地运行还能用 AI 声音',
    writeTitle: '写一封信',
    writeSub: '生成链接，你自己发给 TA。TA 用 Safari 或 Chrome 打开（微信里开不了摄像头），用自己的摄像头一点一点拆开。',
    toLabel: '写给谁',
    toPlaceholder: 'TA 的名字',
    fromLabel: '你是谁',
    fromPlaceholder: '你的名字',
    lineLabel: '想说的话',
    generate: '生成情书链接',
    linkLabel: '情书链接',
    copy: '复制',
    copied: '已复制',
    copyFailed: '复制不了，已选中文字，请手动复制',
    previewLink: '预览 TA 会看到的样子',
    linkNote: '信的内容都在链接里（# 后面那段），不会发给服务器。拿到链接的人都能读到。',
    customNote: '想自己写每根手指的词？打开应用，在“词和声音”里改好后寄出。',
    careLabel: '隐私与摄像头',
    privacyTitle: '只在你的设备上',
    privacyText: '画面在本机处理，不上传；没有账号，没有追踪。只有当你自己开启 AI 声音时，要念的词才会发给你配置的语音服务。',
    cameraTitle: '摄像头小提示',
    tipSecure: '需要 https 或 localhost',
    tipBrowser: '用 Safari 或 Chrome 打开，别在微信、抖音里打开',
    tipLight: '光线亮一点，双手完整入镜',
    deployTitle: '开源，让你的 agent 帮你部署',
    deploySub: '把这句话发给你的编程助手：',
    prompt: '帮我部署 https://github.com/baily-zhang/pinch-letter ，按仓库里的 AGENTS.md 做，部署后把 HTTPS 链接给我',
    localSub: '或者在自己电脑上跑（需要 Node 20.12 以上）：',
  },
  en: {
    docTitle: 'Pinch Letter · Pinch a finger, say the words',
    description: 'Turn on your camera and tap a finger with your thumb to speak the word on it. Write a fingertip love letter and send it as a link. Video stays on your device.',
    moreApps: 'More apps',
    brand: 'Pinch Letter',
    heroHint: 'Tap a word on a fingertip to hear it',
    eggsTitle: 'Three easter eggs',
    egg1Title: 'Do the 6 7',
    egg1Text: 'Seesaw both hands. Each one calls out as it reaches the top.',
    egg2Title: 'Make a heart',
    egg2Text: 'Join both hands into a heart and it rains hearts.',
    egg3Title: 'Show a foot',
    egg3Text: 'Hold a phone with a 🦶 up to the camera and listen.',
    switchTo: '中文',
    switchLabel: '切换到中文',
    pitch: 'Pinch your fingers and the words pop out of the tips, read aloud.',
    ticker: 'Pinch it ✦ Make a heart ✦ Do the 6 7 ✦ Show a foot 🦶 ✦ Send it ✦ ',
    tryIt: 'Try it with your camera',
    writeOne: 'Write them a letter',
    heroNote: 'Nothing uploaded · No account · Open source',
    howTitle: 'How it works',
    step1Title: 'Show your hands',
    step1Text: 'Turn on the camera and bring both hands into view. Words float on your fingertips.',
    step2Title: 'Pinch a finger',
    step2Text: 'Your thumb picks the word and it is spoken, with hearts, flowers or a kiss print.',
    step3Title: 'Send it',
    step3Text: 'Share a link. They reveal your words one finger at a time, then write back.',
    extraFilters: 'Blush · heart glasses · flower crown',
    extraWords: 'Your own word on every finger',
    extraRecord: 'Snapshot and record',
    extraVoice: 'System voice or your recordings, plus AI voice when run locally',
    writeTitle: 'Write a letter',
    writeSub: 'Make a link and send it yourself. They open it in Safari or Chrome (in-app browsers block the camera) and unwrap your words with their own camera.',
    toLabel: 'To',
    toPlaceholder: 'their name',
    fromLabel: 'From',
    fromPlaceholder: 'your name',
    lineLabel: 'What to say',
    generate: 'Make the letter link',
    linkLabel: 'Letter link',
    copy: 'Copy',
    copied: 'Copied',
    copyFailed: 'Could not copy. The text is selected, copy it by hand.',
    previewLink: 'Preview what they will see',
    linkNote: 'The letter lives inside the link (after the #) and is never sent to a server. Anyone with the link can read it.',
    customNote: 'Want to write each finger yourself? Open the app, edit “Words & voice”, and send it from there.',
    careLabel: 'Privacy and camera',
    privacyTitle: 'Stays on your device',
    privacyText: 'Video is processed locally and never uploaded. No account, no tracking. Only if you turn on AI voice are the spoken words sent to the voice service you set up.',
    cameraTitle: 'Camera tips',
    tipSecure: 'Needs https or localhost',
    tipBrowser: 'Open in Safari or Chrome, not inside WeChat or Douyin',
    tipLight: 'Use good light and keep both hands fully in frame',
    deployTitle: 'Open source. Let your agent deploy it',
    deploySub: 'Send this to your coding agent:',
    prompt: 'Deploy https://github.com/baily-zhang/pinch-letter for me. Follow the AGENTS.md in the repo, then give me the HTTPS link.',
    localSub: 'Or run it on your own computer (Node 20.12 or newer):',
  },
};

const strings = STRINGS[lang];
const byId = (id) => document.getElementById(id);

function translate() {
  document.documentElement.lang = lang;
  document.title = strings.docTitle;
  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = strings[el.dataset.i18n];
  }
  for (const attribute of ['content', 'title', 'placeholder', 'aria-label']) {
    for (const el of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
      el.setAttribute(attribute, strings[el.getAttribute(`data-i18n-${attribute}`)]);
    }
  }
}

let toastTimer = 0;

function toast(message) {
  const el = byId('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

function select(el) {
  if (el instanceof HTMLInputElement) {
    el.select();
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(el);
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

/** navigator.clipboard is missing outside https and localhost. */
async function copy(el) {
  try {
    await navigator.clipboard.writeText(el instanceof HTMLInputElement ? el.value : el.textContent);
    toast(strings.copied);
  } catch {
    select(el);
    toast(strings.copyFailed);
  }
}

function setUpComposer() {
  const form = byId('composer');
  const presets = byId('preset');
  const result = byId('result');

  for (const preset of PRESETS) {
    const option = document.createElement('option');
    option.value = preset.id;
    option.textContent = preset.name;
    presets.append(option);
  }
  const preferred = lang === 'zh' ? 'like-zh' : 'love-en';
  if (PRESETS.some((preset) => preset.id === preferred)) presets.value = preferred;

  // A link shown on screen must never be out of date with the fields.
  form.addEventListener('input', () => {
    result.hidden = true;
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const preset = PRESETS.find((item) => item.id === presets.value) ?? PRESETS[0];
    const code = encodeLetter({
      to: byId('to').value,
      from: byId('from').value,
      words: preset.words,
      effects: preset.effects,
    });
    const link = new URL('app/#l=' + code, location.href).href;
    byId('link').value = link;
    byId('preview-link').href = link;
    result.hidden = false;
  });
}

translate();
setUpComposer();

byId('lang-toggle').addEventListener('click', () => setLang(lang === 'zh' ? 'en' : 'zh'));

for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', () => copy(byId(button.dataset.copy)));
}
