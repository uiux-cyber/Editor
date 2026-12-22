import { Ban, ChevronRight } from 'lucide-react';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { makeEffect } from '@/core/factory';
import { EFFECTS, FILTERS, TRANSITIONS } from '@/library';
import type { EffectDef, FilterDef, TransitionDef } from '@/library/types';
import { addTransition, applyEffect, applyFilter } from '../actions';
import { startDrag } from '../dnd';
import { useT } from '../i18n';
import { useLibraryVersion } from '../templates/hooks';
import { Chips, SearchBox, labelOf, unique, useIncremental } from './common';
import { effectPicture, filterPicture, transitionPictures } from './demoPictures';
import { LiveThumb, demoLayerProject, transitionDemoProject, type ThumbSpec } from './thumbs';

const W = 224;
const H = 126;

// ---------------------------------------------------------------------------------------------
// Gallery
// ---------------------------------------------------------------------------------------------

interface FxItem {
  id: string;
  name: string;
  category: string;
}

/** Tiles per category in the overview: two rows. */
const PREVIEW_TILES = 6;

/** Search, categories and tiles. "All" is an overview: a few of each category, then "See all". */
function FxGallery<T extends FxItem>({ title, hint, none, items, tile, action }: { title: string; hint: string; none: string; items: T[]; tile: (def: T) => ReactNode; action?: ReactNode }): ReactNode {
  const tr = useT();
  const libraryVersion = useLibraryVersion();
  const [category, setCategory] = useState<string>('all');
  const [search, setSearch] = useState('');
  const scroll = useRef<HTMLDivElement>(null);
  const term = search.trim().toLowerCase();
  // Content packs add items while the app runs: the version tells when.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const categories = useMemo(() => unique(items.map((i) => i.category)), [items, libraryVersion]);
  const list = useMemo(
    () => items.filter((i) => (category === 'all' || i.category === category) && (!term || i.name.toLowerCase().includes(term) || i.category.includes(term))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, category, term, libraryVersion],
  );
  const overview = category === 'all' && !term;
  const { count, sentinel } = useIncremental(overview ? 0 : list.length, 30, `${category}|${term}`);
  const show = (c: string): void => {
    setCategory(c);
    scroll.current?.scrollTo({ top: 0 });
  };
  return (
    <div className="lib">
      <header className="lib__head">
        <h3>{title}</h3>
        {action}
      </header>
      <div className="lib__search">
        <SearchBox value={search} onChange={setSearch} placeholder={hint} />
      </div>
      <Chips value={category} onChange={show} options={[{ value: 'all', label: tr('All') }, ...categories.map((c) => ({ value: c, label: labelOf(c) }))]} />
      <div className="lib__scroll" ref={scroll}>
        {overview ? (
          categories.map((c) => {
            const all = items.filter((i) => i.category === c);
            return (
              <section key={c} className="lib__group">
                <button type="button" className="lib__grouphead" onClick={() => show(c)}>
                  <span>{labelOf(c)}</span>
                  {all.length > PREVIEW_TILES && (
                    <small>
                      {tr('See all')} <ChevronRight size={12} aria-hidden="true" />
                    </small>
                  )}
                </button>
                <div className="grid grid--3">{all.slice(0, PREVIEW_TILES).map(tile)}</div>
              </section>
            );
          })
        ) : (
          <div className="grid grid--3">{list.slice(0, count).map(tile)}</div>
        )}
        {list.length === 0 && (
          <div className="empty">
            <div className="empty__title">{none}</div>
          </div>
        )}
        {sentinel}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------------------------

function TransitionTile({ def }: { def: TransitionDef }): ReactNode {
  const tr = useT();
  // The poster sits a little before the midpoint: dips and flashes are fully opaque at 50%.
  const build = useCallback((): ThumbSpec => ({ project: transitionDemoProject(def.id, W, H, transitionPictures(TRANSITIONS.indexOf(def))), poster: 1.36, from: 0.75, to: 2.25 }), [def]);
  return (
    <div
      className="tile"
      title={`${def.name}\n${tr('Click to add at the nearest cut, or drag between two clips')}`}
      onPointerDown={(e) => startDrag(e, { kind: 'transition', type: def.id }, def.name, () => addTransition(def.id))}
    >
      <div className="tile__thumb" style={{ aspectRatio: `${W} / ${H}` }}>
        <LiveThumb id={`tr:${def.id}`} width={W} height={H} build={build} />
      </div>
      <div className="tile__label truncate">{def.name}</div>
    </div>
  );
}

export function TransitionsTab(): ReactNode {
  const tr = useT();
  return <FxGallery title={tr('Transitions')} hint={tr('Search transitions')} none={tr('No transitions found')} items={TRANSITIONS} tile={(def) => <TransitionTile key={def.id} def={def} />} />;
}

// ---------------------------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------------------------

function EffectTile({ def }: { def: EffectDef }): ReactNode {
  const tr = useT();
  const build = useCallback((): ThumbSpec => {
    const project = demoLayerProject(effectPicture(def.category, EFFECTS.indexOf(def)), W, H, 4, (layer) => (layer.effects = [makeEffect(def.id)]));
    return { project, poster: 1.2, from: 0, to: 4 };
  }, [def]);
  return (
    <div
      className="tile"
      title={`${def.name}\n${tr('Click to apply to the selected clip, or drag onto a clip')}`}
      onPointerDown={(e) => startDrag(e, { kind: 'effect', effectId: def.id }, def.name, () => applyEffect(def.id))}
    >
      <div className="tile__thumb" style={{ aspectRatio: `${W} / ${H}` }}>
        <LiveThumb id={`fx:${def.id}`} width={W} height={H} build={build} animate={!!def.animated} />
      </div>
      <div className="tile__label truncate">{def.name}</div>
    </div>
  );
}

export function EffectsTab(): ReactNode {
  const tr = useT();
  return <FxGallery title={tr('Effects')} hint={tr('Search effects')} none={tr('No effects found')} items={EFFECTS} tile={(def) => <EffectTile key={def.id} def={def} />} />;
}

// ---------------------------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------------------------

function FilterTile({ def }: { def: FilterDef }): ReactNode {
  const tr = useT();
  const build = useCallback((): ThumbSpec => {
    const project = demoLayerProject(filterPicture(def.category, FILTERS.indexOf(def)), W, H, 1, (layer) => (layer.filter = { id: def.id, intensity: 1 }));
    return { project, poster: 0, from: 0, to: 1 };
  }, [def]);
  return (
    <div
      className="tile"
      title={`${def.name}\n${tr('Click to apply to the selected clip, or drag onto a clip')}`}
      onPointerDown={(e) => startDrag(e, { kind: 'filter', filterId: def.id }, def.name, () => applyFilter(def.id))}
    >
      <div className="tile__thumb" style={{ aspectRatio: `${W} / ${H}` }}>
        <LiveThumb id={`flt:${def.id}`} width={W} height={H} build={build} animate={false} />
      </div>
      <div className="tile__label truncate">{def.name}</div>
    </div>
  );
}

export function FiltersTab(): ReactNode {
  const tr = useT();
  return (
    <FxGallery
      title={tr('Filters')}
      hint={tr('Search filters')}
      none={tr('No filters found')}
      items={FILTERS}
      tile={(def) => <FilterTile key={def.id} def={def} />}
      action={
        <button type="button" className="btn btn--ghost btn--sm" title={tr('Remove the filter from the selected clip')} onClick={() => applyFilter(null)}>
          <Ban size={13} /> {tr('None')}
        </button>
      }
    />
  );
}
