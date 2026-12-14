// The "our apps" page. Names, lines and links are taken from each app's own site.
import { APPS, onIOS } from './apps-data.js';
import { lang, setLang } from './i18n.js';

const STRINGS = {
  zh: {
    docTitle: '我们做的 App',
    description: '有你陪、拾缕、碎影、指尖情书：让日常有点好玩的小应用。',
    back: '← 指尖情书',
    songsBack: '← 东北小调神曲',
    songsHome: '回东北小调神曲',
    home: '指尖情书首页',
    switchTo: 'EN',
    switchLabel: 'Switch to English',
    heading: '我们做的 App',
    sub: '几个小应用，让日常多一点好玩。',
    store: 'App Store',
    site: '官网',
    open: '打开试试',
  },
  en: {
    docTitle: 'Our apps',
    description: 'Snugby, PicLoom, RipRoll and Pinch Letter: small apps that make the everyday more fun.',
    back: '← Pinch Letter',
    songsBack: '← Pinch to sing',
    songsHome: 'Back to Pinch to sing',
    home: 'Pinch Letter home',
    switchTo: '中文',
    switchLabel: '切换到中文',
    heading: 'Our apps',
    sub: 'Small apps that make the everyday a bit more fun.',
    store: 'App Store',
    site: 'Website',
    open: 'Try it',
  },
};

const strings = STRINGS[lang];

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const link = (href, textContent, style) => el('a', { href, textContent, className: `btn small-link ${style}`, rel: 'noopener' });

function card(app) {
  const { name, line, on } = app[lang];
  // A phone gets one choice: the App Store on iOS, the website where there is none.
  const links = app.open
    ? [link(app.open, strings.open, 'primary')]
    : onIOS()
      ? [link(app.store, strings.store, 'primary')]
      : /Android/.test(navigator.userAgent)
        ? [link(app.site[lang], strings.site, 'primary')]
        : [link(app.store, strings.store, 'primary'), link(app.site[lang], strings.site, 'ghost')];
  const item = el(
    'li',
    { className: 'app-card' },
    el('img', { src: app.icon, alt: '', width: 72, height: 72 }),
    el('div', { className: 'app-text' }, el('h3', { textContent: name }), el('p', { textContent: line }), el('p', { className: 'app-on', textContent: on })),
    el('div', { className: 'app-links' }, ...links),
  );
  // The whole card is the button on a phone.
  if (links.length === 1) {
    item.classList.add('one');
    item.addEventListener('click', (event) => {
      if (!event.target.closest('a')) location.assign(links[0].href);
    });
  }
  return item;
}

document.documentElement.lang = lang;
document.title = strings.docTitle;
for (const node of document.querySelectorAll('[data-i18n]')) node.textContent = strings[node.dataset.i18n];
for (const attribute of ['content', 'aria-label']) {
  for (const node of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
    node.setAttribute(attribute, strings[node.getAttribute(`data-i18n-${attribute}`)]);
  }
}
// Opened from the songs page: both ways back lead there, not to the letter.
const fromSongs = new URLSearchParams(location.search).get('from') === 'songs';
if (fromSongs) {
  for (const [key, text] of [['back', strings.songsBack], ['home', strings.songsHome]]) {
    const node = document.querySelector(`[data-i18n="${key}"]`);
    node.textContent = text;
    node.href = '../app/?songs';
  }
}
const shown = APPS.filter((app) => (fromSongs ? app.id !== 'songs' : app.id !== 'letter'));
document.getElementById('apps').append(...shown.map(card));
document.getElementById('lang-toggle').addEventListener('click', () => setLang(lang === 'zh' ? 'en' : 'zh'));
