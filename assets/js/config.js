// Everything you might want to change lives here.

/**
 * Eight finger slots. "L" is the hand that appears on the left of a mirrored
 * selfie view (your own left hand). Index → pinky, thumb is the "pen".
 */
export const SLOTS = [
  { id: 'L1', hand: 'left', tip: 8, color: '#ffffff', ink: 'dark' },
  { id: 'L2', hand: 'left', tip: 12, color: '#c31f45', ink: 'light' },
  { id: 'L3', hand: 'left', tip: 16, color: '#6cc6f5', ink: 'light' },
  { id: 'L4', hand: 'left', tip: 20, color: '#e0314f', ink: 'light' },
  { id: 'R1', hand: 'right', tip: 8, color: '#ffffff', ink: 'dark' },
  { id: 'R2', hand: 'right', tip: 12, color: '#62d889', ink: 'light' },
  { id: 'R3', hand: 'right', tip: 16, color: '#f37fb8', ink: 'light' },
  { id: 'R4', hand: 'right', tip: 20, color: '#f6a5d3', ink: 'light' },
];

export const EFFECTS = ['', 'kiss', 'hearts', 'flowers'];

/** Icon drawn on a finger that has an effect but no word. */
export const EFFECT_ICON = { kiss: '💋', hearts: '♥︎', flowers: '✿' };

export const PRESETS = [
  {
    id: 'love-en',
    name: 'I love you so much',
    words: ['I', 'love', 'you', '', 'so', 'much', '', ''],
    effects: ['', '', '', 'kiss', '', '', 'hearts', 'flowers'],
  },
  {
    id: 'like-zh',
    name: '我喜欢你好久了',
    words: ['我', '喜欢', '你', '', '好久', '了', '', ''],
    effects: ['', '', '', 'kiss', '', '', 'hearts', 'flowers'],
  },
  {
    id: 'birthday',
    name: '祝你生日快乐',
    words: ['祝', '你', '生日', '', '快', '乐', '', ''],
    effects: ['', '', '', 'kiss', '', '', 'hearts', 'flowers'],
  },
  {
    id: 'thanks',
    name: '谢谢你一直都在',
    words: ['谢谢', '你', '一直', '', '都', '在', '', ''],
    effects: ['', '', '', 'kiss', '', '', 'hearts', 'flowers'],
  },
];

export const FILTERS = ['none', 'blush', 'glasses', 'crown'];

export const LIMITS = { name: 24, word: 16 };

export const DEFAULTS = {
  preset: 'love-en',
  words: PRESETS[0].words,
  effects: PRESETS[0].effects,
  filter: 'none',
  lines: true,
  gloss: true,
  speak: true,
  voiceMode: 'system', // 'system' | 'mine' | 'ai'
  systemVoice: '',
  cameraId: '',
  mirror: null, // null = decide from the camera that opens
};
