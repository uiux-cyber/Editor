/**
 * Generated designs: an endless supply of structurally different templates.
 *
 * Each design is an archetype (a composition idea: film title card, Swiss poster, cut-out
 * collage…) applied to one of a category's content sets, in one of the archetype's main layouts.
 * The variation seed makes the smaller choices (which devices decorate it, how it moves). Designs
 * are described by their id alone (`gen-<archetype>-<category>-<n>`), so they are rebuilt on
 * demand, in any aspect ratio, and are stable across sessions.
 */

import { hashString, seededRandom } from '@/core/easing';
import type { TemplateCategory, TemplateDef } from '../../types';
import type { Archetype } from './archetype';
import { cinema, collage, editorial, product, stack, swiss } from './arch-a';
import { cards, glowMinimal, orbit, quote, splitScreen, technical } from './arch-b';
import { band, endcard, outline, polaroid, retro } from './arch-c';
import { COPY, copyFor } from './copy';
import { context } from './parts';

export const ARCHETYPES: Archetype[] = [cinema, swiss, editorial, collage, product, stack, glowMinimal, technical, splitScreen, cards, orbit, quote, outline, retro, polaroid, band, endcard];

const byId = new Map(ARCHETYPES.map((a) => [a.id, a]));

export const GEN_PREFIX = 'gen-';

/** Id of a generated design. */
export const generatedId = (a: Archetype, category: TemplateCategory, n: number): string => `${GEN_PREFIX}${a.id}-${category}-${n.toString(36)}`;

export const isGeneratedId = (id: string): boolean => id.startsWith(GEN_PREFIX);

const cache = new Map<string, TemplateDef>();

const ROMAN = ['', ' II', ' III', ' IV', ' V'];

/** How many layouts of one archetype use the same content set (each a different main structure). */
const roundsOf = (a: Archetype): number => Math.max(1, a.variants ?? 3);

/** The generated design with this id (undefined for other ids or unknown archetypes). */
export function generatedTemplate(id: string): TemplateDef | undefined {
  if (!isGeneratedId(id)) return undefined;
  const hit = cache.get(id);
  if (hit) return hit;
  const m = /^gen-([a-z]+)-([a-z-]+)-([0-9a-z]+)$/.exec(id);
  if (!m) return undefined;
  const a = byId.get(m[1]);
  const category = m[2] as TemplateCategory;
  const n = parseInt(m[3], 36);
  const copies = COPY[category];
  if (!a || !a.categories.includes(category) || !copies || !Number.isFinite(n)) return undefined;
  // `n` is the content set, and beyond the last one the round: the same content in another layout.
  const index = n % copies.length;
  const round = Math.floor(n / copies.length);
  const k = copyFor(category, index);
  const base = hashString(`${a.id}/${category}/${index}`);
  const def: TemplateDef = {
    id,
    name: `${a.name} · ${k.label}${ROMAN[round] ?? ''}`,
    category,
    tags: [...a.tags, 'generated', k.label.toLowerCase()],
    duration: a.duration ?? 6,
    poster: a.poster ?? 0.6,
    style: { ...(a.fonts ? { fonts: a.fonts } : {}), ...(a.palettes ? { palettes: a.palettes } : {}) },
    build: (env) => {
      const x = context(env, base + round);
      a.build(x, k, category);
      return x.out;
    },
  };
  if (cache.size > 2000) cache.clear();
  cache.set(id, def);
  return def;
}

/** Categories with generated designs. */
export const generatedCategories = (): TemplateCategory[] => [...new Set(ARCHETYPES.flatMap((a) => a.categories))].filter((c) => !!COPY[c]);

// ---------------------------------------------------------------------------------------------
// The feed
// ---------------------------------------------------------------------------------------------

/** One archetype in one category: the content sets it may still use. */
interface Lane {
  a: Archetype;
  c: TemplateCategory;
  /** Content sets that match the search (all of them without one). */
  copies: number[];
  /** Where this lane starts in its content sets, so neighbours in the feed say different things. */
  offset: number;
  used: number;
  capacity: number;
}

interface Feed {
  ids: string[];
  /** Appends the next design; false when every design has been shown. */
  next: () => boolean;
}

const feeds = new Map<string, Feed>();

/**
 * The feed for a set of categories and a search: every archetype in turn (shuffled, never the
 * same twice in a row), each time with a content set it has not used yet. When an archetype has
 * used them all it starts over in its next main layout, up to its number of variants; after
 * that the feed ends. Nothing is ever shown twice.
 */
function feedFor(cats: TemplateCategory[], term: string): Feed {
  const key = `${cats.join(',')}|${term}`;
  const hit = feeds.get(key);
  if (hit) return hit;
  const lanes = new Map<string, Lane[]>();
  for (const a of ARCHETYPES) {
    const whole = !term || a.name.toLowerCase().includes(term) || a.tags.some((t) => t.includes(term)) || 'generated'.includes(term);
    const mine: Lane[] = [];
    for (const c of a.categories) {
      const list = COPY[c];
      if (!list || !cats.includes(c)) continue;
      const copies = list.map((_, i) => i).filter((i) => whole || c.includes(term) || list[i].label.toLowerCase().includes(term));
      if (copies.length) mine.push({ a, c, copies, offset: 0, used: 0, capacity: copies.length * roundsOf(a) });
    }
    if (mine.length) lanes.set(a.id, mine);
  }
  // Archetypes sharing a category start at different content sets, spread evenly.
  const perCategory = new Map<TemplateCategory, Lane[]>();
  for (const list of lanes.values()) for (const l of list) perCategory.set(l.c, [...(perCategory.get(l.c) ?? []), l]);
  for (const group of perCategory.values()) group.forEach((l, i) => (l.offset = Math.floor((i * l.copies.length) / group.length) % l.copies.length));
  const rnd = seededRandom(0x6e1 ^ hashString(key));
  const ids: string[] = [];
  let order: Archetype[] = [];
  let last = '';
  const open = (a: Archetype): Lane[] => (lanes.get(a.id) ?? []).filter((l) => l.used < l.capacity);
  const next = (): boolean => {
    if (!order.length) {
      order = ARCHETYPES.filter((a) => open(a).length > 0);
      if (!order.length) return false;
      for (let j = order.length - 1; j > 0; j--) {
        const r = Math.floor(rnd() * (j + 1));
        [order[j], order[r]] = [order[r], order[j]];
      }
      if (order.length > 1 && order[0].id === last) order.push(order.shift()!);
    }
    const a = order.shift()!;
    // Its least used category first, so all of them advance together.
    const lane = open(a).sort((p, q) => p.used / p.capacity - q.used / q.capacity)[0];
    if (!lane) return next();
    const k = lane.used++;
    const index = lane.copies[(k + lane.offset) % lane.copies.length];
    const round = Math.floor(k / lane.copies.length);
    ids.push(generatedId(a, lane.c, index + round * COPY[lane.c]!.length));
    last = a.id;
    return true;
  };
  const feed: Feed = { ids, next };
  if (feeds.size > 32) feeds.clear();
  feeds.set(key, feed);
  return feed;
}

/**
 * Generated designs for one page of the gallery (`count` per page). Pages past the end of the
 * feed are empty.
 */
export function generatedPage(o: { categories: TemplateCategory[]; page: number; count: number; search?: string }): TemplateDef[] {
  const cats = o.categories.filter((c) => !!COPY[c]);
  if (!cats.length) return [];
  const feed = feedFor(cats, o.search?.trim().toLowerCase() ?? '');
  const end = (o.page + 1) * o.count;
  while (feed.ids.length < end && feed.next());
  return feed.ids
    .slice(o.page * o.count, end)
    .map((id) => generatedTemplate(id))
    .filter((d): d is TemplateDef => !!d);
}

let catalogue: TemplateDef[] | null = null;

/** Every generated design in its first layout: each archetype with each content set of its categories. */
export function generatedCatalogue(): TemplateDef[] {
  catalogue ??= ARCHETYPES.flatMap((a) => a.categories.flatMap((c) => (COPY[c] ?? []).map((_, i) => generatedTemplate(generatedId(a, c, i))))).filter((d): d is TemplateDef => !!d);
  return catalogue;
}
