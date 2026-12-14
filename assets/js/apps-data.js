// Our apps: names, lines and links are taken from each app's own site.
// Icon paths are relative to the apps/ page.
const STORE = 'https://apps.apple.com/app/id';

// iPadOS says it is a Mac, so touch points tell them apart.
export const onIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export const APPS = [
  {
    icon: '../assets/apps/snugby.png',
    site: { zh: 'https://snugby.app/zh/', en: 'https://snugby.app/' },
    store: `${STORE}6840861994`,
    zh: { name: '有你陪', line: '桌面宠物 77：你用哪台设备，ta 就走到哪台，还提醒你起身、喝水、拉伸。', on: 'Mac · Windows · iPhone · Apple Watch' },
    en: { name: 'Snugby', line: 'A desktop pet, 77, that walks to the screen you use and reminds you to stand, drink water and stretch.', on: 'Mac · Windows · iPhone · Apple Watch' },
  },
  {
    icon: '../assets/apps/picloom.png',
    site: { zh: 'https://picloom.app/zh/', en: 'https://picloom.app/' },
    store: `${STORE}6812507597`,
    zh: { name: '拾缕', line: '每天整理几张照片，把留下的摊在手帐纸上，寄给想念的人。', on: 'iPhone · iPad · Mac' },
    en: { name: 'PicLoom', line: 'Tidy a few photos a day, lay the ones you keep on a journal page, mail it to someone.', on: 'iPhone · iPad · Mac' },
  },
  {
    icon: '../assets/apps/riproll.png',
    site: { zh: 'https://riproll.app/zh/', en: 'https://riproll.app/' },
    store: `${STORE}6816567622`,
    zh: { name: '碎影', line: '好玩的照片清理：上滑保留，下滑撕掉、烧掉、碎掉。确认之前什么都不删。', on: 'iPhone' },
    en: { name: 'RipRoll', line: 'Photo cleanup for fun: swipe up to keep, down to shred, burn or tear. Nothing is deleted until you confirm.', on: 'iPhone' },
  },
  {
    id: 'letter',
    icon: '../assets/favicon.svg',
    open: 'https://letter.snugby.app/',
    zh: { name: '指尖情书', line: '打开摄像头，捏一下手指说出那句话，发个链接寄给 TA。', on: '网页 · 免费开源' },
    en: { name: 'Pinch Letter', line: 'Pinch a finger to say the words, then send the letter as a link.', on: 'Web · free and open source' },
  },
  {
    id: 'songs',
    icon: '../assets/dongbei/kid.svg',
    open: 'https://songs.snugby.app/',
    zh: { name: '东北小调神曲', line: '按顺序捏完东北神曲歌词，拼对瞬间 DJ 灯光炸场。', on: '网页 · 免费整活' },
    en: { name: 'Pinch to sing', line: 'Pinch each lyric in order, then watch the DJ lights drop.', on: 'Web · free toy' },
  },
];
