/**
 * Curve editor: the selected clip's animation as graphs over time. Keyframes are dragged in time
 * and value, the line between two of them is shaped with Bézier handles or a ready-made easing.
 * It lies over the tracks, which stay mounted underneath.
 */

import { ChevronDown, Maximize2, TrendingUp, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CURVE_Y_MAX, CURVE_Y_MIN, curveOf, easeSegment } from '@/core/bezier';
import { EASE_IDS, EASE_LABELS, applyEase, clamp, clamp01 } from '@/core/easing';
import { evalKeyframes, insertKeyframe } from '@/core/keyframes';
import { formatTimecode, snapToFrame } from '@/core/time';
import type { Clip, EaseCurve, EaseId, Keyframe } from '@/core/types';
import { engine, usePlayback } from '@/engine/engine';
import { useProjectStore } from '@/store/project';
import { useUI } from '@/store/ui';
import { NumberInput, useElementSize } from '../common/controls';
import { openContextMenu, openMenuBelow, type MenuItem } from '../common/overlays';
import { tk, tMaybe, useT } from '../i18n';
import { KeyframeButton, useLiveProp } from '../inspector/shared';
import { trackPointer } from '../timeline/gestureUtils';
import { rulerStep } from '../timeline/geometry';
import { channelsOf, editChannel, follow, handleSlope, isSmooth, staticValue, withSlope, type Channel } from './channels';
import { useGraph } from './store';
import './graph.css';

const RULER = 22;
/** Space left of the clip's start (for the value labels) and right of its end. */
const PAD_L = 48;
const PAD_R = 24;
const PAD_Y = 18;
const SNAP = 6;

/** The easings offered as buttons; the rest are in the menu next to them. */
const QUICK: EaseId[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'easeOutBack', 'hold'];

function EaseIcon({ id }: { id: EaseId }): ReactNode {
  const d = useMemo(() => {
    const pts = Array.from({ length: 21 }, (_, i) => `${(2 + (i / 20) * 14).toFixed(2)} ${(13 - applyEase(id, i / 20) * 9).toFixed(2)}`);
    return id === 'hold' ? 'M2 13H16V4' : `M${pts.join('L')}`;
  }, [id]);
  return (
    <svg width={18} height={16} viewBox="0 0 18 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** 1, 2 or 5 × 10ⁿ: about `count` lines over `range`. */
function niceStep(range: number, count: number): number {
  const raw = range / Math.max(1, count);
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / pow;
  return pow * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10);
}

interface View {
  t0: number;
  t1: number;
}

/** Playhead line and the current value, redrawn on their own while playing. */
function Playhead({ clip, frames, base, x, y, height, color }: { clip: Clip; frames: Keyframe[]; base: number; x: (t: number) => number; y: (v: number) => number; height: number; color: string }): ReactNode {
  const time = usePlayback((s) => s.time) - clip.start;
  const px = x(time);
  return (
    <g className="graph__playhead" pointerEvents="none">
      <path d={`M${px - 5} 1h10v8l-5 5-5-5z`} />
      <line x1={px} x2={px} y1={10} y2={height} />
      {time >= 0 && time <= clip.duration && <circle cx={px} cy={y(evalKeyframes(frames, time, base))} r={3.5} style={{ stroke: color }} />}
    </g>
  );
}

function ChannelRow({ clip, channel, active, onPick }: { clip: Clip; channel: Channel; active: boolean; onPick: () => void }): ReactNode {
  const value = useLiveProp(clip, channel.id) * channel.scale;
  const count = clip.keyframes?.[channel.id]?.length ?? 0;
  return (
    <div className={`graph__row ${active ? 'is-active' : ''} ${count ? 'is-animated' : ''}`} data-channel={channel.id}>
      <button type="button" className="graph__pick" aria-pressed={active} onClick={onPick}>
        <i style={{ background: channel.color }} />
        <span className="truncate">{tMaybe(channel.label)}</span>
        <span className="mono">
          {(Math.abs(value) < 0.05 ? 0 : value).toFixed(channel.precision)}
          {channel.suffix}
        </span>
      </button>
      <KeyframeButton clip={clip} ids={[clip.id]} props={channel.props} />
    </div>
  );
}

function Graph({ clip, channel }: { clip: Clip; channel: Channel }): ReactNode {
  const t = useT();
  const fps = useProjectStore((s) => s.project.settings.fps);
  const showSpeed = useGraph((s) => s.speed);
  const [box, size] = useElementSize<HTMLDivElement>();
  const svg = useRef<SVGSVGElement>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [view, setView] = useState<View>({ t0: 0, t1: clip.duration });
  /** Value range kept still while something is dragged. */
  const [held, setHeld] = useState<[number, number] | null>(null);
  const base = staticValue(clip, channel);
  const frames = useMemo(() => clip.keyframes?.[channel.id] ?? [], [clip.keyframes, channel.id]);
  const sel = selected.filter((i) => i < frames.length);

  useEffect(() => setSelected([]), [clip.id, channel.id]);
  useEffect(() => setView({ t0: 0, t1: clip.duration }), [clip.id, clip.duration]);

  // ---- Geometry ---------------------------------------------------------------------------------
  const w = Math.max(80, size.width);
  const h = Math.max(60, size.height);
  const auto = useMemo((): [number, number] => {
    const values = frames.length ? frames.map((k) => k.v) : [base];
    for (let i = 0; i + 1 < frames.length; i++) {
      for (let s = 1; s < 24; s++) values.push(frames[i].v + (frames[i + 1].v - frames[i].v) * easeSegment(frames[i], s / 24));
    }
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    const missing = channel.span - (hi - lo);
    if (missing > 0) {
      lo -= missing / 2;
      hi += missing / 2;
    }
    return [lo, hi];
  }, [frames, base, channel.span]);
  const [lo, hi] = held ?? auto;
  const pps = (w - PAD_L - PAD_R) / Math.max(1e-3, view.t1 - view.t0);
  const inner = h - RULER - PAD_Y * 2;
  const x = useCallback((time: number): number => PAD_L + (time - view.t0) * pps, [view.t0, pps]);
  const y = useCallback((v: number): number => RULER + PAD_Y + ((hi - v) / (hi - lo)) * inner, [hi, lo, inner]);
  const toTime = (px: number): number => view.t0 + (px - PAD_L) / pps;
  const toValue = (py: number): number => hi - ((py - RULER - PAD_Y) / inner) * (hi - lo);
  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onFrame = (time: number): number => clamp(snapToFrame(clip.start + time, fps) - clip.start, 0, clip.duration);

  // Ctrl + scroll zooms around the pointer, scrolling moves along the clip.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const px = e.clientX - el.getBoundingClientRect().left;
      setView((v) => {
        const range = v.t1 - v.t0;
        const place = (start: number, length: number): View => {
          const len = Math.min(clip.duration, Math.max(4 / fps, length));
          const t0 = clamp(start, 0, clip.duration - len);
          return { t0, t1: t0 + len };
        };
        if (e.ctrlKey || e.metaKey) {
          const at = clamp01((px - PAD_L) / (el.clientWidth - PAD_L - PAD_R));
          const len = range * Math.exp(e.deltaY * 0.0016);
          return place(v.t0 + at * (range - Math.min(clip.duration, len)), len);
        }
        return place(v.t0 + ((e.deltaY || e.deltaX) / 600) * range, range);
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [clip.duration, fps]);

  // ---- Edits ------------------------------------------------------------------------------------
  /** Segments an easing applies to: those starting at the selected keyframes, or all of them. */
  const segments = useMemo(() => {
    const last = frames.length - 2;
    if (last < 0) return [];
    if (!sel.length) return Array.from({ length: last + 1 }, (_, i) => i);
    return [...new Set(sel.map((i) => Math.min(i, last)))];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames.length, sel.join()]);

  const setEase = (ease: EaseId, curve?: EaseCurve): void =>
    editChannel(
      clip.id,
      channel,
      (list) =>
        list.map((k, i) => {
          if (!segments.includes(i)) return k;
          const { curve: _old, ...rest } = k;
          return { ...rest, ease, ...(curve ? { curve } : {}) };
        }),
      tk('Change easing'),
    );

  const addAt = (time: number, value?: number): void => {
    const at = onFrame(time);
    editChannel(clip.id, channel, (list, prop) => (list.length ? insertKeyframe(list, at) : [{ t: at, v: value ?? (prop === channel.id ? base : clip.type === 'audio' || prop === 'volume' ? base : clip.transform[prop]), ease: 'easeInOut' }]), tk('Add keyframe'));
    const next = frames.filter((k) => k.t < at - 1e-6).length;
    setSelected([next]);
  };

  const remove = (which: number[]): void => {
    if (!which.length) return;
    editChannel(clip.id, channel, (list) => list.filter((_, i) => !which.includes(i)), tk('Delete keyframe'));
    setSelected([]);
  };

  /** Set one keyframe's value; linked properties follow in proportion. */
  const setValue = (i: number, v: number): void =>
    editChannel(clip.id, channel, (list) => list.map((k, j) => (j === i ? { ...k, v: follow(frames[i].v, clamp(v, channel.min, channel.max), k.v) } : k)), tk('Change keyframe'));

  const setTime = (i: number, time: number): void => {
    const min = i > 0 ? frames[i - 1].t + 1 / fps : 0;
    const max = i < frames.length - 1 ? frames[i + 1].t - 1 / fps : clip.duration;
    editChannel(clip.id, channel, (list) => list.map((k, j) => (j === i ? { ...k, t: clamp(onFrame(time), min, Math.max(min, max)) } : k)), tk('Move keyframe'));
  };

  // ---- Drags ------------------------------------------------------------------------------------
  const drag = (e: React.PointerEvent, label: string, move: (ev: PointerEvent) => void, click?: () => void): void => {
    const store = useProjectStore.getState();
    store.begin(label);
    setHeld([lo, hi]);
    trackPointer(e, {
      move: (ev, moved) => moved && move(ev),
      end: (_ev, moved, cancelled) => {
        setHeld(null);
        if (cancelled || !moved) useProjectStore.getState().cancel();
        else useProjectStore.getState().commit();
        if (!moved && !cancelled) click?.();
      },
    });
  };

  const dragKeyframe = (e: React.PointerEvent, i: number): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const had = sel.includes(i);
    const group = e.shiftKey ? (had ? sel : [...sel, i]) : had ? sel : [i];
    setSelected(group);
    const from = local(e);
    // Linked properties start from their own values.
    const start = Object.fromEntries(channel.props.map((p) => [p, clip.keyframes?.[p] ?? []]));
    const frame = 1 / fps;
    // How far the group can go before it meets a neighbour or the clip's ends.
    let minDt = -Infinity;
    let maxDt = Infinity;
    for (const j of group) {
      const k = frames[j];
      if (!group.includes(j - 1)) minDt = Math.max(minDt, (j > 0 ? frames[j - 1].t + frame : 0) - k.t);
      if (!group.includes(j + 1)) maxDt = Math.min(maxDt, (j < frames.length - 1 ? frames[j + 1].t - frame : clip.duration) - k.t);
    }
    drag(
      e,
      tk('Move keyframe'),
      (ev) => {
        const at = local(ev);
        let dx = at.x - from.x;
        let dy = at.y - from.y;
        if (ev.shiftKey) {
          if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        let time = onFrame(frames[i].t + dx / pps);
        const playhead = engine.time - clip.start;
        if (dx && useUI.getState().snapping && !ev.altKey && Math.abs(frames[i].t + dx / pps - playhead) * pps < SNAP) time = clamp(playhead, 0, clip.duration);
        const dt = clamp(dx ? time - frames[i].t : 0, minDt, Math.max(minDt, maxDt));
        const dv = (-dy / inner) * (hi - lo);
        editChannel(
          clip.id,
          channel,
          (_list, prop) =>
            start[prop].map((k, j) => (group.includes(j) ? { ...k, t: k.t + dt, v: follow(frames[j].v, clamp(frames[j].v + dv, channel.min, channel.max), k.v) } : { ...k })),
          tk('Move keyframe'),
        );
      },
      () => setSelected(e.shiftKey ? (had ? sel.filter((j) => j !== i) : group) : [i]),
    );
  };

  /** Drag a handle of keyframe `i`: `out` shapes the segment after it, `in` the one before. */
  const dragHandle = (e: React.PointerEvent, i: number, side: 'out' | 'in'): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const s = side === 'out' ? i : i - 1;
    const a = frames[s];
    const b = frames[s + 1];
    const start = curveOf(a)!;
    const smooth = isSmooth(frames, i);
    drag(e, tk('Shape the curve'), (ev) => {
      const at = local(ev);
      const u = clamp01((toTime(at.x) - a.t) / (b.t - a.t));
      const dv = b.v - a.v;
      const p = Math.abs(dv) > 1e-9 ? clamp((toValue(at.y) - a.v) / dv, CURVE_Y_MIN, CURVE_Y_MAX) : side === 'out' ? start[1] : start[3];
      const curve: EaseCurve = side === 'out' ? [u, p, start[2], start[3]] : [start[0], start[1], u, p];
      // The other handle turns with this one so the line stays smooth; Alt moves one side only.
      let other: { index: number; curve: EaseCurve } | null = null;
      if (smooth && !ev.altKey) {
        const slope = handleSlope({ ...a, curve }, b, side);
        const o = side === 'out' ? i - 1 : i;
        const turned = slope === null ? null : withSlope(frames[o], frames[o + 1], side === 'out' ? 'in' : 'out', slope);
        if (turned) other = { index: o, curve: turned.map((v, n) => (n % 2 ? clamp(v, CURVE_Y_MIN, CURVE_Y_MAX) : v)) as EaseCurve };
      }
      editChannel(clip.id, channel, (list) => list.map((k, j) => (j === s ? { ...k, curve } : j === other?.index ? { ...k, curve: other.curve } : k)), tk('Shape the curve'));
    });
  };

  const scrub = (e: React.PointerEvent): void => {
    const seek = (ev: { clientX: number; clientY: number }): void => engine.seek(clip.start + onFrame(toTime(local(ev).x)));
    seek(e);
    trackPointer(e, { move: seek, end: () => undefined, threshold: 0 });
  };

  const onBackground = (e: React.PointerEvent): void => {
    if (e.button !== 0) return;
    if (local(e).y < RULER) scrub(e);
    else if (!e.shiftKey) setSelected([]);
  };

  const easeMenu = (): MenuItem[] => EASE_IDS.map((id) => ({ label: tMaybe(EASE_LABELS[id]), icon: <EaseIcon id={id} />, checked: segments.length > 0 && segments.every((i) => frames[i].ease === id && !frames[i].curve), run: () => setEase(id) }));

  const onMenu = (e: React.MouseEvent, i: number | null): void => {
    e.preventDefault();
    e.stopPropagation();
    const at = toTime(local(e).x);
    const which = i === null ? sel : sel.includes(i) ? sel : [i];
    if (i !== null) setSelected(which);
    const copied = useGraph.getState().clipboard;
    const k = i === null ? null : frames[Math.min(i, frames.length - 2)];
    openContextMenu(e, [
      { label: t('Add keyframe here'), run: () => addAt(at) },
      { type: 'separator' },
      { label: t('Copy easing'), disabled: !k, run: () => k && useGraph.setState({ clipboard: { ease: k.ease, curve: k.curve } }) },
      { label: t('Paste easing'), disabled: !copied || frames.length < 2, run: () => copied && setEase(copied.ease, copied.curve) },
      { type: 'separator' },
      { label: t('Delete keyframe'), danger: true, shortcut: 'Del', disabled: !which.length, run: () => remove(which) },
    ]);
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    const done = (): void => {
      e.preventDefault();
      e.stopPropagation();
    };
    if ((e.key === 'Delete' || e.key === 'Backspace') && !e.shiftKey) {
      // Never the clip, while the graph has the focus.
      done();
      remove(sel);
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
      done();
      setSelected(frames.map((_, i) => i));
    } else if (e.key === 'F9') {
      done();
      setEase('easeInOut');
    } else if (e.key === 'Escape') {
      done();
      if (sel.length) setSelected([]);
      else useGraph.setState({ open: false });
    }
  };

  // ---- Drawing ----------------------------------------------------------------------------------
  const linePath = (i: number): string => {
    const a = frames[i];
    const b = frames[i + 1];
    const c = a.curve;
    const dt = b.t - a.t;
    const dv = b.v - a.v;
    if (c) return `M${x(a.t)} ${y(a.v)}C${x(a.t + c[0] * dt)} ${y(a.v + c[1] * dv)} ${x(a.t + c[2] * dt)} ${y(a.v + c[3] * dv)} ${x(b.t)} ${y(b.v)}`;
    if (a.ease === 'hold') return `M${x(a.t)} ${y(a.v)}H${x(b.t)}V${y(b.v)}`;
    const n = a.ease === 'linear' ? 1 : 64;
    return `M${Array.from({ length: n + 1 }, (_, s) => `${x(a.t + (s / n) * dt).toFixed(2)} ${y(a.v + easeSegment(a, s / n) * dv).toFixed(2)}`).join('L')}`;
  };

  const speedPath = useMemo(() => {
    if (!showSpeed || frames.length < 2) return '';
    const from = Math.max(view.t0, frames[0].t);
    const to = Math.min(view.t1, frames[frames.length - 1].t);
    if (to <= from) return '';
    const n = Math.max(2, Math.round(((to - from) * pps) / 3));
    const step = (to - from) / n;
    const speeds = Array.from({ length: n }, (_, i) => Math.abs(evalKeyframes(frames, from + (i + 1) * step, base) - evalKeyframes(frames, from + i * step, base)) / step);
    const max = Math.max(...speeds, 1e-9);
    const top = (v: number): number => h - (v / max) * (h - RULER) * 0.34;
    return `M${x(from)} ${h}${speeds.map((v, i) => `L${x(from + (i + 0.5) * step).toFixed(1)} ${top(v).toFixed(1)}`).join('')}L${x(to)} ${h}Z`;
  }, [showSpeed, frames, base, view, pps, h, x]);

  const values: number[] = [];
  const stepV = niceStep((hi - lo) * channel.scale, inner / 34) / channel.scale;
  for (let v = Math.ceil((lo - (PAD_Y / inner) * (hi - lo)) / stepV) * stepV; v <= hi + (PAD_Y / inner) * (hi - lo) + 1e-9; v += stepV) values.push(v);
  const { major } = rulerStep(pps, fps);
  const times: number[] = [];
  for (let i = Math.ceil((clip.start + toTime(0)) / major); i * major <= clip.start + toTime(w); i++) times.push(i * major - clip.start);
  const digits = Math.max(0, -Math.floor(Math.log10(stepV * channel.scale) + 1e-9));
  const one = sel.length === 1 ? frames[sel[0]] : null;

  return (
    <div className="graph__graph" onKeyDown={onKeyDown} data-graph-area>
      <div className="graph__bar">
        <div className="graph__eases" role="group" aria-label={t('Easing')}>
          {QUICK.map((id) => (
            <button
              key={id}
              type="button"
              data-ease={id}
              className={`icon-btn ${segments.length && segments.every((i) => frames[i].ease === id && !frames[i].curve) ? 'is-active' : ''}`}
              disabled={frames.length < 2}
              title={`${tMaybe(EASE_LABELS[id])}${id === 'easeInOut' ? ' (F9)' : ''}`}
              onClick={() => setEase(id)}
            >
              <EaseIcon id={id} />
            </button>
          ))}
          <button type="button" className="icon-btn" disabled={frames.length < 2} title={t('More easings')} aria-haspopup="menu" onClick={(e) => openMenuBelow(e.currentTarget, easeMenu(), { minWidth: 180 })}>
            <ChevronDown size={14} />
          </button>
        </div>
        {one && (
          <div className="graph__fields">
            <NumberInput prefix="T" title={t('Keyframe time')} value={one.t} min={0} max={clip.duration} step={1 / fps} precision={2} suffix="s" onChange={(v) => setTime(sel[0], v)} />
            <NumberInput prefix="V" title={t('Keyframe value')} value={one.v} min={channel.min} max={channel.max} step={channel.scale === 100 ? 0.01 : 1} scale={channel.scale} precision={channel.precision} suffix={channel.suffix} onChange={(v) => setValue(sel[0], v)} />
          </div>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" className={`icon-btn ${showSpeed ? 'is-active' : ''}`} aria-pressed={showSpeed} title={t('Show how fast the value changes')} onClick={() => useGraph.setState({ speed: !showSpeed })}>
          <TrendingUp size={15} />
        </button>
        <button type="button" className="icon-btn" title={t('Show the whole clip')} disabled={view.t0 <= 0 && view.t1 >= clip.duration} onClick={() => setView({ t0: 0, t1: clip.duration })}>
          <Maximize2 size={14} />
        </button>
      </div>
      <div className="graph__canvas" ref={box}>
        <svg
          ref={svg}
          width={w}
          height={h}
          tabIndex={0}
          role="application"
          aria-label={t('Animation curve of {name}', { name: tMaybe(channel.label) })}
          onPointerDown={onBackground}
          onDoubleClick={(e) => local(e).y > RULER && addAt(toTime(local(e).x), channel.props.length === 1 && !frames.length ? clamp(toValue(local(e).y), channel.min, channel.max) : undefined)}
          onContextMenu={(e) => onMenu(e, null)}
        >
          <rect className="graph__outside" x={0} y={RULER} width={Math.max(0, x(0))} height={h} />
          <rect className="graph__outside" x={x(clip.duration)} y={RULER} width={Math.max(0, w - x(clip.duration))} height={h} />
          <g className="graph__grid" pointerEvents="none">
            <rect width={w} height={RULER} />
            {times.map((time) => (
              <g key={time.toFixed(4)}>
                <line x1={x(time)} x2={x(time)} y1={RULER - 6} y2={h} />
                <text x={x(time) + 4} y={14}>
                  {formatTimecode(clip.start + time, fps).replace(/:\d+$/, major < 1 ? '$&' : '')}
                </text>
              </g>
            ))}
            {values.map((v) => (
              <g key={v.toFixed(6)}>
                <line x1={0} x2={w} y1={y(v)} y2={y(v)} />
                <text x={5} y={y(v) - 3}>
                  {(v * channel.scale + 0).toFixed(digits).replace(/^-0(\.0+)?$/, '0$1')}
                  {channel.suffix}
                </text>
              </g>
            ))}
          </g>
          {speedPath && <path className="graph__speed" d={speedPath} style={{ fill: channel.color }} pointerEvents="none" />}
          <g style={{ color: channel.color }}>
            {frames.length === 0 ? (
              <line className="graph__flat" x1={x(0)} x2={x(clip.duration)} y1={y(base)} y2={y(base)} />
            ) : (
              <>
                <line className="graph__flat" x1={Math.min(x(0), x(frames[0].t))} x2={x(frames[0].t)} y1={y(frames[0].v)} y2={y(frames[0].v)} />
                <line className="graph__flat" x1={x(frames[frames.length - 1].t)} x2={x(clip.duration)} y1={y(frames[frames.length - 1].v)} y2={y(frames[frames.length - 1].v)} />
              </>
            )}
            {frames.slice(0, -1).map((k, i) => (
              <g key={i}>
                <path className={`graph__line ${sel.length && segments.includes(i) ? 'is-picked' : ''}`} d={linePath(i)} />
                <path
                  className="graph__hit"
                  d={linePath(i)}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    svg.current?.focus({ preventScroll: true });
                    setSelected([i]);
                  }}
                />
              </g>
            ))}
          </g>
          {sel.map((i) =>
            (['in', 'out'] as const).map((side) => {
              const a = frames[side === 'out' ? i : i - 1];
              const b = frames[side === 'out' ? i + 1 : i];
              const c = a && b ? curveOf(a) : undefined;
              if (!c) return null;
              const hx = x(a.t + c[side === 'out' ? 0 : 2] * (b.t - a.t));
              const hy = y(a.v + c[side === 'out' ? 1 : 3] * (b.v - a.v));
              return (
                <g key={`${i}${side}`} className="graph__handle">
                  <line x1={x(frames[i].t)} y1={y(frames[i].v)} x2={hx} y2={hy} />
                  <circle className="graph__grab" cx={hx} cy={hy} r={9} data-curve-handle={`${i}-${side}`} onPointerDown={(e) => dragHandle(e, i, side)} />
                  <circle cx={hx} cy={hy} r={3.5} pointerEvents="none" />
                </g>
              );
            }),
          )}
          {frames.map((k, i) => (
            <g key={i} transform={`translate(${x(k.t)} ${y(k.v)})`} className={`graph__key ${sel.includes(i) ? 'is-selected' : ''}`} style={{ color: channel.color }}>
              <rect className="graph__grab" x={-9} y={-9} width={18} height={18} data-keyframe={i} onPointerDown={(e) => dragKeyframe(e, i)} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => onMenu(e, i)} />
              <path d="M0-5.5 5.5 0 0 5.5-5.5 0z" pointerEvents="none" />
            </g>
          ))}
          <Playhead clip={clip} frames={frames} base={base} x={x} y={y} height={h} color={channel.color} />
        </svg>
        {frames.length === 0 && (
          <p className="graph__hint">
            {t('No keyframes yet. Double-click the graph to add one, or press ◆ at the playhead.')}
          </p>
        )}
      </div>
    </div>
  );
}

export function GraphEditor(): ReactNode {
  const t = useT();
  const picked = useGraph((s) => s.channel);
  const clip = useProjectStore((s) => s.project.clips[useUI.getState().selection[0] ?? '']);
  // Re-read the clip when the selection changes.
  useUI((s) => s.selection[0]);
  const channels = clip ? channelsOf(clip) : [];
  const animated = channels.filter((c) => clip.keyframes?.[c.id]?.length);
  const channel = channels.find((c) => c.props.includes(picked as Channel['id'])) ?? animated[0] ?? channels[0];

  // Another clip: show something that moves, when the property in view does not.
  useEffect(() => {
    if (clip && channel && !clip.keyframes?.[channel.id]?.length && animated[0]) useGraph.setState({ channel: animated[0].id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip?.id]);

  return (
    <section className="graph" aria-label={t('Animation curves')} data-graph>
      <aside className="graph__side">
        <header>
          <strong className="truncate">{clip ? clip.name : t('Animation curves')}</strong>
          <button type="button" className="icon-btn icon-btn--sm" title={t('Back to the tracks')} aria-label={t('Back to the tracks')} onClick={() => useGraph.setState({ open: false })}>
            <X size={14} />
          </button>
        </header>
        {clip && channels.map((c) => <ChannelRow key={c.id} clip={clip} channel={c} active={c === channel} onPick={() => useGraph.setState({ channel: c.id })} />)}
      </aside>
      {clip && channel ? (
        <Graph clip={clip} channel={channel} />
      ) : (
        <div className="empty">
          <div className="empty__title">{t('Select a clip to see its animation')}</div>
          <p>{t('Click a layer in the preview, or go back to the tracks.')}</p>
        </div>
      )}
    </section>
  );
}
