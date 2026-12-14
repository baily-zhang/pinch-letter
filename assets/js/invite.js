// "Try our other apps": asked once someone has had their fun, never in the middle of it.
import { APPS, onIOS } from './apps-data.js';
import { lang, t } from './i18n.js';
import { el } from './panel.js';

export { createInviteGate } from './invite-gate.js';

const KEY = 'pl-invite';
export function lastShown() {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0;
  }
}

export function showInvite(root) {
  try {
    localStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* private mode */
  }
  const base = new URL('../../apps/', import.meta.url);
  const ios = onIOS();
  const close = () => (root.hidden = true);
  const card = (app) => el('a', { href: app.open ?? (ios ? app.store : app.site[lang]), target: '_blank', rel: 'noopener' },
    el('img', { src: new URL(app.icon, base).href, alt: '' }),
    el('b', { textContent: app[lang].name }),
    el('small', { textContent: app[lang].line }));
  root.replaceChildren(
    el('button', { type: 'button', className: 'x', textContent: '✕', ariaLabel: t('close'), onclick: close }),
    el('h2', { textContent: t('inviteTitle') }),
    el('div', { className: 'invite-apps' }, ...APPS.filter((app) => app.store || app.id === 'letter').map(card)),
    el('button', { type: 'button', className: 'quiet', textContent: t('inviteLater'), onclick: close }),
  );
  root.hidden = false;
}
