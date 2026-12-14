// The songs page's start screen, dressed the Northeast way: flower cloth, snow,
// dumplings and a padded jacket. All art is drawn for this project.
import { el } from './panel.js';

const art = (name, className) => el('img', { src: new URL(`../dongbei/${name}.svg`, import.meta.url).href, alt: '', className });

/** Everything that floats around the start card. */
export function dongbeiScene() {
  // Spread by a fixed rule, so it looks the same each time and needs no dice.
  const flakes = Array.from({ length: 46 }, (_, i) => {
    const flake = el('i', { className: 'flake', textContent: i % 3 ? '•' : '❄' });
    flake.style.left = `${(i * 37) % 100}%`;
    flake.style.fontSize = `${10 + ((i * 7) % 16)}px`;
    flake.style.animationDuration = `${6 + ((i * 5) % 8)}s`;
    flake.style.animationDelay = `${-((i * 1.7) % 13)}s`;
    return flake;
  });
  const floating = [['🥟', 8, 20], ['🥟', 86, 30], ['🌽', 14, 46], ['🏮', 4, 4], ['🏮', 92, 4], ['🥟', 78, 58]].map(([face, left, top], i) => {
    const item = el('span', { className: 'float', textContent: face });
    item.style.left = `${left}%`;
    item.style.top = `${top}%`;
    item.style.animationDelay = `${-i * 0.6}s`;
    return item;
  });
  return el('div', { className: 'dongbei', ariaHidden: 'true' }, ...floating, art('kid', 'kid'), art('dumplings', 'plate'), el('div', { className: 'drift' }), ...flakes);
}
