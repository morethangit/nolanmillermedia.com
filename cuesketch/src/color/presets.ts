// Starting palettes and themes. Names describe the colour, and a few borrow common lighting-gel terms.
import type { Palette, PaletteRole, Theme } from '../model/types';

type C = [hex: string, role?: PaletteRole, name?: string];
const p = (id: string, name: string, colors: C[]): Palette => ({
  id: `preset:${id}`,
  name,
  source: 'preset',
  colors: colors.map(([hex, role, n]) => ({ hex, ...(role ? { role } : {}), ...(n ? { name: n } : {}) })),
});

export const PRESET_PALETTES: Palette[] = [
  p('warm-worship', 'Warm worship', [['#ffb347', 'back', 'amber'], ['#ff7a1a', 'accent', 'deep orange'], ['#fff1d6', 'front', 'warm white'], ['#7a2e0e', 'audience', 'ember']]),
  p('congo-amber', 'Congo + amber', [['#2b1b8f', 'back', 'congo blue'], ['#ffa62b', 'accent', 'amber'], ['#f4f1ff', 'front', 'cool white']]),
  p('cold-steel', 'Cold steel', [['#1f6fff', 'back', 'blue'], ['#7fe7ff', 'accent', 'ice cyan'], ['#eef6ff', 'front', 'cold white']]),
  p('sunrise', 'Sunrise', [['#ff5e62', 'back', 'coral'], ['#ff9966', 'accent', 'peach'], ['#ffe29a', 'front', 'pale gold'], ['#6a3093', 'audience', 'dawn violet']]),
  p('deep-sea', 'Deep sea', [['#003b73', 'back', 'navy'], ['#00a8b5', 'accent', 'teal'], ['#bff4f0', 'front', 'aqua white']]),
  p('royal', 'Royal', [['#5b1fa6', 'back', 'purple'], ['#ffc93c', 'accent', 'gold'], ['#fff6e0', 'front', 'warm white']]),
  p('fire', 'Fire', [['#d00000', 'back', 'red'], ['#ff7b00', 'accent', 'orange'], ['#ffd000', 'audience', 'yellow'], ['#fff0d0', 'front', 'warm white']]),
  p('ice', 'Ice', [['#a6e3ff', 'back', 'ice blue'], ['#ffffff', 'accent', 'white'], ['#d8f3ff', 'front', 'pale blue']]),
  p('magenta-teal', 'Magenta + teal', [['#e0218a', 'back', 'magenta'], ['#00c2a8', 'accent', 'teal'], ['#f5f0ff', 'front', 'white']]),
  p('forest', 'Forest', [['#1b5e20', 'back', 'deep green'], ['#9ccc65', 'accent', 'lime'], ['#fff7e0', 'front', 'warm white']]),
  p('lavender', 'Lavender haze', [['#8e7cc3', 'back', 'lavender'], ['#f4b6d2', 'accent', 'pink'], ['#f6f0ff', 'front', 'soft white']]),
  p('white-out', 'All white', [['#ffffff', 'back', 'white'], ['#ffffff', 'accent', 'white'], ['#fff4e0', 'front', 'warm white']]),
  p('blackout', 'Blackout', [['#000000', 'back', 'off'], ['#000000', 'front', 'off']]),
];

const t = (id: string, name: string, tags: string[], motion?: Theme['motion'], description?: string): Theme => ({
  id: `preset:${id}`,
  name,
  tags,
  ...(motion ? { motion } : {}),
  ...(description ? { description } : {}),
});

/** Mood and motion tags from the plan. */
export const PRESET_THEMES: Theme[] = [
  t('warm', 'Warm', ['mood']),
  t('cold', 'Cold', ['mood']),
  t('intimate', 'Intimate', ['mood'], undefined, 'Tight, low, few fixtures'),
  t('huge', 'Huge', ['mood'], undefined, 'Everything on, wide, big beams'),
  t('chaotic', 'Chaotic', ['mood'], undefined, 'Fast, random, high contrast'),
  t('still', 'Still', ['motion'], 'still'),
  t('slow', 'Slow', ['motion'], 'slow', 'Slow fades and drifts'),
  t('pulse', 'Pulse', ['motion'], 'pulse', 'Breathing on the beat'),
  t('chase', 'Chase', ['motion'], 'chase'),
  t('strobe', 'Strobe', ['motion'], 'strobe'),
];

export function isPreset(id: string) {
  return id.startsWith('preset:');
}
