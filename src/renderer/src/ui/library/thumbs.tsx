/**
 * Live thumbnails for the library. One hidden compositor (its own WebGL context) renders small
 * demo projects; tiles copy the result into plain 2D canvases. Posters are rendered lazily when
 * a tile scrolls into view and cached; hovering a tile plays its animation.
 */

import { memo, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { makeImage, makeTrack, uid } from '@/core/factory';
import { createProject, fillSlot } from '@/core/project';
import { fillLogoSlots, isLogoSlot } from '@/library/templateEngine';
import {
  DEMO_H,
  DEMO_W,
  SAMPLE_COUNT,
  SAMPLE_LOGO_ID,
  SAMPLE_SIZE,
  demoAsset,
  demoFrame,
  demoName,
  loadSamples,
  sampleAsset,
  sampleIndex,
  sampleLogoPicture,
  samplePersonAsset,
  samplePersonIndex,
  samplePersonPicture,
  samplePicture,
  samplesLoaded,
  type SampleName,
} from './samples';
import type { Clip, ID, ImageClip, MediaAsset, Project, ShapeClip } from '@/core/types';
import { Compositor, type FrameImage, type MediaProvider } from '@/engine/compositor';
import { animationFrame, ensureAnimationFrame, forgetAnimation } from '@/engine/media/animated';

// Other pictures thumbnails may show (brand logos, media embedded in user templates) are
// provided by the templates feature (ui/templates/thumbImages.ts).
let extraImages: ((assetId: ID) => FrameImage | null) | null = null;
export function setExtraThumbImages(fn: ((assetId: ID) => FrameImage | null) | null): void {
  extraImages = fn;
}

// Motion clips held in memory (template layers) that thumbnails are showing right now.
const motionAssets = new Map<ID, MediaAsset>();

export const demoProvider: MediaProvider = {
  videoFrame: (clip) => extraImages?.(clip.assetId) ?? null,
  image: (assetId, time, hint) => {
    const demo = demoName(assetId);
    if (demo) return { ...demoFrame(demo), width: DEMO_W, height: DEMO_H };
    const motion = motionAssets.get(assetId);
    if (motion) return animationFrame(motion, time ?? 0, hint, 'thumb');
    if (assetId === SAMPLE_LOGO_ID) return { source: sampleLogoPicture(), width: SAMPLE_SIZE, height: SAMPLE_SIZE, version: 99 };
    const person = samplePersonIndex(assetId);
    if (person !== null) return { source: samplePersonPicture(person), width: SAMPLE_SIZE, height: SAMPLE_SIZE, version: 90 + person };
    const sample = sampleIndex(assetId);
    if (sample !== null) return { source: samplePicture(sample), width: SAMPLE_SIZE, height: SAMPLE_SIZE, version: (samplesLoaded() ? 100 : 1100) + sample };
    return extraImages?.(assetId) ?? null;
  },
};

/** A Motion layer of a thumbnail project and when its clip starts. */
export interface ThumbMotion {
  asset: MediaAsset;
  start: number;
}

const clipTime = (m: ThumbMotion, t: number): number => Math.min(Math.max(0, t - m.start), Math.max(0, m.asset.duration - 1 / 60));

/** Start the Motion layers of a thumbnail and wait (bounded) for their frames at `time`. */
export async function prepareMotion(list: ThumbMotion[], time: number): Promise<void> {
  for (const m of list) motionAssets.set(m.asset.id, m.asset);
  const wait = Promise.all(list.map((m) => ensureAnimationFrame(m.asset, clipTime(m, time)).catch(() => undefined)));
  await Promise.race([wait, new Promise((r) => setTimeout(r, 12000))]);
}

/** Close the Motion layers of a thumbnail (their sandboxes are heavy). */
export function releaseMotion(list: ThumbMotion[]): void {
  for (const m of list) {
    motionAssets.delete(m.asset.id);
    forgetAnimation(m.asset.id);
  }
}

// Posters with Motion layers start sandboxes: a couple at a time, newest request first.
const motionJobs: Array<() => Promise<void>> = [];
let motionRunning = 0;
function pumpMotion(): void {
  while (motionRunning < 2 && motionJobs.length) {
    const job = motionJobs.pop()!;
    motionRunning++;
    void job().finally(() => {
      motionRunning--;
      pumpMotion();
    });
  }
}
function enqueueMotion(job: () => Promise<void>): () => void {
  motionJobs.push(job);
  pumpMotion();
  return () => {
    const i = motionJobs.indexOf(job);
    if (i >= 0) motionJobs.splice(i, 1);
  };
}

// ---------------------------------------------------------------------------------------------
// Demo projects
// ---------------------------------------------------------------------------------------------

/** Wrap layers (bottom → top) into a throw-away project of the given pixel size. */
export function projectFromLayers(layers: Clip[], width: number, height: number, background = '#101216', assets: MediaAsset[] = []): Project {
  const project = createProject({ width, height, fps: 30, background });
  project.tracks = [];
  for (const a of assets) project.assets[a.id] = a;
  // Layers that never overlap can share a track; keeping one track per layer is simplest and
  // always preserves the stacking order.
  for (let i = layers.length - 1; i >= 0; i--) {
    const track = makeTrack('visual', `L${i}`);
    project.tracks.push(track);
    const layer = layers[i];
    project.clips[layer.id] = { ...layer, trackId: track.id };
  }
  if (project.tracks.length === 0) project.tracks.push(makeTrack('visual', 'L0'));
  return project;
}

/** Two demo pictures back to back on one track, for previewing a transition. */
export function transitionDemoProject(type: string, width: number, height: number, [from, to]: readonly [SampleName, SampleName]): Project {
  const project = createProject({ width, height, fps: 30, background: '#000000' });
  const [assetA, assetB] = [demoAsset(from), demoAsset(to)];
  project.assets[assetA.id] = assetA;
  project.assets[assetB.id] = assetB;
  const track = project.tracks[0];
  const a = { ...makeImage(assetA, { duration: 1.5, start: 0 }), trackId: track.id };
  const b = { ...makeImage(assetB, { duration: 1.5, start: 1.5 }), trackId: track.id };
  // Fill the tile regardless of its aspect ratio.
  const cover = Math.max(1, (width / height) / (DEMO_W / DEMO_H), (DEMO_W / DEMO_H) / (width / height));
  a.transform.scaleX = a.transform.scaleY = cover;
  b.transform.scaleX = b.transform.scaleY = cover;
  project.clips[a.id] = a;
  project.clips[b.id] = b;
  const id = uid('tn_');
  project.transitions[id] = { id, type, duration: 1.2, fromId: a.id, toId: b.id, params: {} };
  return project;
}

/**
 * True when a template has no full-frame background of its own (lower-thirds, tickers, stream
 * overlays…). Such designs are meant to sit on footage, so their thumbnails get a backdrop.
 */
export function isOverlayDesign(clips: Clip[], cw: number, ch: number): boolean {
  for (const c of clips) {
    if (c.type === 'generator') return false;
    if (c.type === 'shape') {
      const w = c.shape.width * Math.abs(c.transform.scaleX);
      const h = c.shape.height * Math.abs(c.transform.scaleY);
      if (w >= cw * 0.95 && h >= ch * 0.95 && Math.abs(c.transform.x) < cw * 0.05 && Math.abs(c.transform.y) < ch * 0.05) return false;
    }
  }
  return true;
}

/** Placeholders that ask for background removal (or are named for a person) show a cut-out person. */
const isPersonSlot = (c: ShapeClip): boolean => !!c.cutout?.enabled || /\b(person|face|host|guest|you|me)\b/i.test(c.name);

/**
 * Media placeholders of a thumbnail show sample pictures (and a sample logo), so the gallery shows
 * finished designs; the placeholders stay in the template the user applies.
 */
function withSamples(project: Project, seed: number): Project {
  const slots = Object.values(project.clips).filter((c): c is ShapeClip => c.type === 'shape' && !!c.shape.slot && !isLogoSlot(c));
  slots.sort((a, b) => a.start - b.start || a.transform.x - b.transform.x);
  let people = 0;
  slots.forEach((slot, i) => {
    const person = isPersonSlot(slot);
    const asset = person ? samplePersonAsset(seed + people++) : sampleAsset((seed + i * 3) % SAMPLE_COUNT);
    project.assets[asset.id] = asset;
    const id = fillSlot(project, slot.id, asset);
    // The sample person is already cut out.
    const filled = id ? project.clips[id] : null;
    if (filled && 'cutout' in filled) delete filled.cutout;
  });
  return project;
}

/** Thumbnail project for a built template; overlays are shown on a sample picture. */
export function templateThumbProject(clips: Clip[], width: number, height: number, cw: number, ch: number, seed = 0): Project {
  let layers = clips;
  let logo: MediaAsset | null = null;
  if (layers.some(isLogoSlot)) {
    logo = sampleAsset(-1);
    layers = fillLogoSlots(layers, logo, cw, ch);
  }
  let project: Project;
  if (!isOverlayDesign(layers, cw, ch)) project = projectFromLayers(layers, width, height, '#0d0f13');
  else {
    // Overlays sit on footage: show them over one of the sample pictures.
    const frame = cw / ch;
    const picture = sampleAsset(Math.abs(seed) % SAMPLE_COUNT);
    const backdrop = makeImage(picture, { duration: Math.max(1, ...layers.map((c) => c.start + c.duration)), scale: Math.max(frame, 1 / frame), adjust: { brightness: -0.1, saturation: -0.15 } });
    project = projectFromLayers([backdrop, ...layers], width, height, '#0d0f13', [picture]);
  }
  if (logo) project.assets[logo.id] = logo;
  return withSamples(project, Math.abs(seed));
}

/** A sample picture as a full-frame layer, in a project of its own. */
export function demoLayerProject(name: SampleName, width: number, height: number, duration: number, change: (layer: ImageClip) => unknown): Project {
  const asset = demoAsset(name);
  const layer = makeImage(asset, { duration });
  change(layer);
  return projectFromLayers([layer], width, height, '#000000', [asset]);
}

// ---------------------------------------------------------------------------------------------
// Renderer + job queue
// ---------------------------------------------------------------------------------------------

let compositor: Compositor | null = null;
let failed = false;

function render(project: Project, time: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (failed) return null;
  if (!compositor) {
    try {
      compositor = new Compositor(document.createElement('canvas'), { preserveDrawingBuffer: true });
    } catch (err) {
      console.warn('[thumbs] unavailable', err);
      failed = true;
      return null;
    }
  }
  compositor.setSize(project.settings.width, project.settings.height);
  compositor.render(project, time, demoProvider);
  return compositor.canvas;
}

/** Render one frame of a project straight into a 2D canvas. */
export function renderInto(target: HTMLCanvasElement, project: Project, time: number): boolean {
  const out = render(project, time);
  if (!out) return false;
  const ctx = target.getContext('2d');
  if (!ctx) return false;
  ctx.drawImage(out as CanvasImageSource, 0, 0, target.width, target.height);
  return true;
}

type Job = () => void;
const jobs: Job[] = [];
let pumping = false;
let samplesReady = false;

function pump(): void {
  pumping = true;
  // Posters are cached, so the first ones wait for the sample pictures.
  if (!samplesReady) {
    void loadSamples().then(() => {
      samplesReady = true;
      pump();
    });
    return;
  }
  requestAnimationFrame(() => {
    const start = performance.now();
    while (jobs.length && performance.now() - start < 7) jobs.shift()!();
    if (jobs.length) pump();
    else pumping = false;
  });
}

function enqueue(job: Job): () => void {
  jobs.push(job);
  if (!pumping) pump();
  return () => {
    const i = jobs.indexOf(job);
    if (i >= 0) jobs.splice(i, 1);
  };
}

const posterCache = new Map<string, ImageBitmap>();
const POSTER_CACHE_LIMIT = 600;

// ---------------------------------------------------------------------------------------------
// Tile component
// ---------------------------------------------------------------------------------------------

export interface ThumbSpec {
  project: Project;
  /** Time shown while idle. */
  poster: number;
  /** Hover playback range (seconds). */
  from: number;
  to: number;
  /** Motion layers (in-memory clips) the project shows: started on demand, closed afterwards. */
  motion?: ThumbMotion[];
}

interface LiveThumbProps {
  /** Cache key; also identifies the content, so the tile re-renders when it changes. */
  id: string;
  /** Pixel size of the thumbnail canvas. */
  width: number;
  height: number;
  /** Built lazily, the first time the tile becomes visible. */
  build: () => ThumbSpec | null;
  /** Play on hover (default true). */
  animate?: boolean;
  /** Play continuously while visible. */
  autoplay?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** A canvas showing a poster frame of a demo project, animating on hover. */
export const LiveThumb = memo(function LiveThumb({ id, width, height, build, animate = true, autoplay = false, className, style }: LiveThumbProps): ReactNode {
  const ref = useRef<HTMLCanvasElement>(null);
  const buildRef = useRef(build);
  buildRef.current = build;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let spec: ThumbSpec | null | undefined;
    let cancelJob: (() => void) | null = null;
    let raf = 0;
    let visible = false;
    let hovering = false;
    let disposed = false;
    const getSpec = (): ThumbSpec | null => (spec === undefined ? (spec = buildRef.current()) : spec);

    const keep = (): void => {
      if (posterCache.size < POSTER_CACHE_LIMIT) {
        void createImageBitmap(canvas).then((bmp) => {
          if (!posterCache.has(id)) posterCache.set(id, bmp);
          else bmp.close();
        });
      }
    };

    const drawPoster = (): void => {
      const cached = posterCache.get(id);
      const ctx = canvas.getContext('2d');
      if (cached && ctx) {
        ctx.drawImage(cached, 0, 0, canvas.width, canvas.height);
        if (!hovering && spec?.motion?.length) releaseMotion(spec.motion);
        return;
      }
      cancelJob?.();
      const withMotion = getSpec()?.motion;
      if (withMotion?.length) {
        // Motion layers render in their own sandboxes: wait for their frames, then draw.
        cancelJob = enqueueMotion(async () => {
          cancelJob = null;
          const s = getSpec();
          if (disposed || !s) return;
          await Promise.all([loadSamples(), prepareMotion(withMotion, s.poster)]);
          if (!disposed && renderInto(canvas, s.project, s.poster)) keep();
          if (disposed || !hovering) releaseMotion(withMotion);
        });
        return;
      }
      cancelJob = enqueue(() => {
        cancelJob = null;
        if (disposed) return;
        const s = getSpec();
        if (!s || !renderInto(canvas, s.project, s.poster)) return;
        keep();
      });
    };

    const play = (): void => {
      if (raf) return;
      const s = getSpec();
      if (!s) return;
      if (s.motion?.length) for (const m of s.motion) motionAssets.set(m.asset.id, m.asset);
      const t0 = performance.now();
      const span = Math.max(0.1, s.to - s.from);
      const step = (): void => {
        if (disposed || !(hovering || (autoplay && visible))) {
          raf = 0;
          drawPoster();
          return;
        }
        const t = s.from + (((performance.now() - t0) / 1000) % span);
        renderInto(canvas, s.project, t);
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.some((e) => e.isIntersecting);
        if (visible) {
          if (autoplay) play();
          else drawPoster();
        } else {
          cancelJob?.();
          cancelJob = null;
        }
      },
      { rootMargin: '120px' },
    );
    io.observe(canvas);

    const onEnter = (): void => {
      if (!animate) return;
      hovering = true;
      play();
    };
    const onLeave = (): void => {
      hovering = false;
    };
    const host = canvas.parentElement ?? canvas;
    host.addEventListener('pointerenter', onEnter);
    host.addEventListener('pointerleave', onLeave);

    return () => {
      disposed = true;
      io.disconnect();
      cancelJob?.();
      if (spec?.motion?.length) releaseMotion(spec.motion);
      cancelAnimationFrame(raf);
      host.removeEventListener('pointerenter', onEnter);
      host.removeEventListener('pointerleave', onLeave);
    };
  }, [id, animate, autoplay, width, height]);

  return <canvas ref={ref} width={width} height={height} className={className} style={style} />;
});
