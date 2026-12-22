/** Which sample picture shows an effect, filter or transition best (by category, taking turns). */

import type { SampleName } from './samples';

const FILTERS: Record<string, SampleName[]> = {
  cinematic: ['city', 'dunes', 'mountains', 'coffee'],
  mono: ['studio', 'mountains', 'city', 'dunes'],
  film: ['coffee', 'coast', 'studio', 'city'],
  mood: ['forest', 'city', 'dunes', 'coffee'],
  nature: ['mountains', 'coast', 'forest', 'dunes'],
  portrait: ['studio', 'coffee', 'dunes', 'coast'],
  retro: ['coast', 'coffee', 'city', 'studio'],
  vivid: ['coast', 'mountains', 'studio', 'city'],
};
const EFFECTS: Record<string, SampleName[]> = {
  blur: ['city', 'coffee', 'studio', 'coast'],
  color: ['coast', 'studio', 'mountains', 'dunes'],
  light: ['city', 'forest', 'dunes', 'studio'],
  stylize: ['studio', 'mountains', 'coast', 'city'],
  glitch: ['city', 'studio', 'dunes', 'coffee'],
  distort: ['coast', 'city', 'coffee', 'mountains'],
  motion: ['dunes', 'city', 'mountains', 'coast'],
  retro: ['coffee', 'coast', 'city', 'studio'],
};
const FALLBACK: SampleName[] = ['mountains', 'city', 'studio', 'coast'];

/** Pairs that differ in colour and brightness, so the change is easy to read. */
const CUTS: readonly (readonly [SampleName, SampleName])[] = [
  ['dunes', 'coast'],
  ['city', 'studio'],
  ['mountains', 'coffee'],
  ['coast', 'city'],
  ['studio', 'mountains'],
];

const pick = (table: Record<string, SampleName[]>, category: string, index: number): SampleName => {
  const list = table[category] ?? FALLBACK;
  return list[index % list.length];
};

/** `index`: the item's place in the library, so neighbours show different pictures. */
export const filterPicture = (category: string, index: number): SampleName => pick(FILTERS, category, index);
export const effectPicture = (category: string, index: number): SampleName => pick(EFFECTS, category, index);
export const transitionPictures = (index: number): readonly [SampleName, SampleName] => CUTS[index % CUTS.length];
