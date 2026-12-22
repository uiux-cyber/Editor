/** The animated properties of a clip as rows of the curve editor, and edits to their keyframes. */

import { curveOf } from '@/core/bezier';
import { baseProp } from '@/core/keyframes';
import type { Clip, EaseCurve, ID, Keyframe, KeyframeProp } from '@/core/types';
import { updateProject } from '@/store/project';
import { tk } from '../i18n';

export interface Channel {
  /** The first property of the channel. */
  id: KeyframeProp;
  /** Properties that move together (width and height while they are in step). */
  props: KeyframeProp[];
  label: string;
  color: string;
  /** Shown value = stored value × scale. */
  scale: number;
  suffix: string;
  precision: number;
  min: number;
  max: number;
  /** Smallest value range the graph shows. */
  span: number;
}

const inStep = (clip: Clip): boolean => {
  const w = clip.keyframes?.scaleX ?? [];
  const h = clip.keyframes?.scaleY ?? [];
  return w.length === h.length && w.every((k, i) => Math.abs(k.t - h[i].t) < 1e-6);
};

export function channelsOf(clip: Clip): Channel[] {
  const position = { scale: 1, suffix: '', precision: 0, min: -20000, max: 20000, span: 40 };
  const size = { scale: 100, suffix: '%', precision: 1, min: 0.01, max: 20, span: 0.1 };
  const out: Channel[] = [];
  if (clip.type !== 'audio') {
    out.push({ id: 'x', props: ['x'], label: tk('Position X'), color: 'var(--cyan)', ...position }, { id: 'y', props: ['y'], label: tk('Position Y'), color: 'var(--green)', ...position });
    if (inStep(clip)) out.push({ id: 'scaleX', props: ['scaleX', 'scaleY'], label: tk('Scale'), color: 'var(--amber)', ...size });
    else out.push({ id: 'scaleX', props: ['scaleX'], label: tk('Width'), color: 'var(--amber)', ...size }, { id: 'scaleY', props: ['scaleY'], label: tk('Height'), color: 'var(--orange)', ...size });
    out.push(
      { id: 'rotation', props: ['rotation'], label: tk('Rotation'), color: 'var(--pink)', scale: 1, suffix: '°', precision: 1, min: -36000, max: 36000, span: 10 },
      { id: 'opacity', props: ['opacity'], label: tk('Opacity'), color: 'var(--accent-hi)', scale: 100, suffix: '%', precision: 0, min: 0, max: 1, span: 0.2 },
    );
  }
  if (clip.type === 'audio' || clip.type === 'video' || clip.type === 'compound') out.push({ id: 'volume', props: ['volume'], label: tk('Volume'), color: 'var(--green)', scale: 100, suffix: '%', precision: 0, min: 0, max: 2, span: 0.2 });
  return out;
}

/** Change the keyframes of a channel. `change` runs once per linked property. */
export function editChannel(clipId: ID, channel: Channel, change: (frames: Keyframe[], prop: KeyframeProp) => Keyframe[], label: string): void {
  updateProject(
    (p) => {
      const clip = p.clips[clipId];
      if (!clip) return;
      for (const prop of channel.props) {
        const frames = clip.keyframes?.[prop] ?? [];
        const next = change(
          frames.map((k) => ({ ...k })),
          prop,
        );
        if (next.length) (clip.keyframes ??= {})[prop] = next;
        else if (clip.keyframes?.[prop]) {
          // The last keyframe is gone: keep the picture as it was.
          if (frames.length && prop !== 'volume' && clip.type !== 'audio') clip.transform[prop] = frames[0].v;
          else if (frames.length && prop === 'volume' && 'volume' in clip) clip.volume = frames[0].v;
          delete clip.keyframes[prop];
        }
      }
    },
    { label },
  );
}

/** A linked property follows the first one in proportion (a stretched layer stays stretched). */
export const follow = (lead0: number, lead1: number, own: number): number => (Math.abs(lead0) > 1e-9 ? own * (lead1 / lead0) : lead1);

export const staticValue = (clip: Clip, channel: Channel): number => baseProp(clip, channel.id);

// ---------------------------------------------------------------------------------------------
// Handles
// ---------------------------------------------------------------------------------------------

/** Value change per second as a segment leaves its first (`out`) or reaches its second keyframe (`in`). */
export function handleSlope(a: Keyframe, b: Keyframe, side: 'out' | 'in'): number | null {
  const c = curveOf(a);
  const span = b.t - a.t;
  if (!c || span <= 0) return null;
  const run = side === 'out' ? c[0] : 1 - c[2];
  const rise = side === 'out' ? c[1] : 1 - c[3];
  return run > 1e-4 ? (rise * (b.v - a.v)) / (run * span) : null;
}

/** True when the line passes through keyframe `i` without a corner. */
export function isSmooth(frames: Keyframe[], i: number): boolean {
  if (i <= 0 || i >= frames.length - 1) return false;
  const before = handleSlope(frames[i - 1], frames[i], 'in');
  const after = handleSlope(frames[i], frames[i + 1], 'out');
  if (before === null || after === null) return false;
  return Math.abs(before - after) <= 0.02 * Math.max(Math.abs(before), Math.abs(after)) + 1e-6;
}

/** Turn a segment's handle to a slope, keeping how far it reaches in time. */
export function withSlope(a: Keyframe, b: Keyframe, side: 'out' | 'in', slope: number): EaseCurve | null {
  const c = curveOf(a);
  const span = b.t - a.t;
  const dv = b.v - a.v;
  if (!c || span <= 0 || Math.abs(dv) < 1e-9) return null;
  const next: EaseCurve = [...c];
  if (side === 'out') next[1] = (slope * c[0] * span) / dv;
  else next[3] = 1 - (slope * (1 - c[2]) * span) / dv;
  return next;
}
