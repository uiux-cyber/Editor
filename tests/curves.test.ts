import { describe, expect, it } from 'vitest';
import { EASE_CURVES, evalCurve, sanitizeEaseCurve, splitCurve } from '@/core/bezier';
import { Ease } from '@/core/easing';
import { makeText } from '@/core/factory';
import { evalKeyframes, insertKeyframe, propAt, splitKeyframes, withKeyframe } from '@/core/keyframes';
import { createProject, parseProjectFile, serializeProject, splitClipAt } from '@/core/project';
import type { EaseCurve, EaseId, Keyframe } from '@/core/types';

const steps = Array.from({ length: 101 }, (_, i) => i / 100);
const worst = (a: (u: number) => number, b: (u: number) => number): number => Math.max(...steps.map((u) => Math.abs(a(u) - b(u))));

describe('easing curves', () => {
  it('starts at 0, ends at 1 and is steady for the straight curve', () => {
    for (const c of Object.values(EASE_CURVES)) {
      expect(evalCurve(c, 0)).toBe(0);
      expect(evalCurve(c, 1)).toBe(1);
    }
    expect(worst((u) => evalCurve(EASE_CURVES.linear!, u), (u) => u)).toBeLessThan(1e-9);
  });

  it('draws the named easings', () => {
    for (const id of ['easeIn', 'easeOut', 'easeInCubic', 'easeOutCubic'] as EaseId[]) expect(worst((u) => evalCurve(EASE_CURVES[id]!, u), Ease[id])).toBeLessThan(1e-6);
    for (const [id, c] of Object.entries(EASE_CURVES)) expect(worst((u) => evalCurve(c, u), Ease[id as EaseId]), id).toBeLessThan(0.06);
  });

  it('solves steep curves', () => {
    const c: EaseCurve = [1, 0, 0, 1];
    expect(evalCurve(c, 0.5)).toBeCloseTo(0.5, 6);
    expect(evalCurve(c, 0.2)).toBeLessThan(0.05);
    expect(steps.every((u, i) => i === 0 || evalCurve(c, u) >= evalCurve(c, steps[i - 1]) - 1e-9)).toBe(true);
  });

  it('cuts a curve in two without changing it', () => {
    const c: EaseCurve = [0.3, 1.4, 0.6, 0.9];
    const { y, left, right } = splitCurve(c, 0.35);
    expect(y).toBeCloseTo(evalCurve(c, 0.35), 6);
    for (const u of steps) {
      expect(evalCurve(left!, u) * y).toBeCloseTo(evalCurve(c, u * 0.35), 5);
      expect(y + evalCurve(right!, u) * (1 - y)).toBeCloseTo(evalCurve(c, 0.35 + u * 0.65), 5);
    }
  });

  it('rejects malformed curves and keeps handles inside the segment in time', () => {
    expect(sanitizeEaseCurve([0, 0, 1])).toBeUndefined();
    expect(sanitizeEaseCurve([0, NaN, 1, 1])).toBeUndefined();
    expect(sanitizeEaseCurve([-1, 9, 2, -9])).toEqual([0, 9, 1, -9]);
  });
});

describe('keyframes with curves', () => {
  const frames: Keyframe[] = [
    { t: 0, v: 100, ease: 'easeInOut', curve: [0.2, 0.9, 0.4, 1.2] },
    { t: 2, v: 500, ease: 'easeOutCubic' },
    { t: 5, v: -40, ease: 'linear' },
  ];
  const at = (list: Keyframe[], t: number): number => evalKeyframes(list, t, 0);

  it('uses the curve instead of the named easing', () => {
    expect(at(frames, 1)).toBeCloseTo(100 + 400 * evalCurve([0.2, 0.9, 0.4, 1.2], 0.5), 9);
  });

  it('adds a keyframe on the line without moving it', () => {
    for (const t of [0.7, 1.9, 3.3]) {
      const more = insertKeyframe(frames, t);
      expect(more).toHaveLength(4);
      for (const u of steps) expect(at(more, u * 5)).toBeCloseTo(at(frames, u * 5), 3);
    }
    expect(insertKeyframe(frames, 2)).toBe(frames);
    expect(insertKeyframe(frames, 6).at(-1)).toMatchObject({ t: 6, v: -40 });
  });

  it('keeps both halves of a cut moving as before', () => {
    for (const s of [0.7, 2, 3.3]) {
      const { left, right } = splitKeyframes(frames, s, 0);
      for (const u of steps) {
        expect(at(left, u * s)).toBeCloseTo(at(frames, u * s), 3);
        expect(at(right, u * (5 - s))).toBeCloseTo(at(frames, s + u * (5 - s)), 3);
      }
    }
  });

  it('drops the curve when a named easing is set, keeps it when only the value changes', () => {
    expect(withKeyframe(frames, 0, 120)[0].curve).toBeDefined();
    expect(withKeyframe(frames, 0, 120, 'linear')[0].curve).toBeUndefined();
  });

  it('keeps an overshooting movement after a cut anywhere, saved and reopened', () => {
    // Near the point where the line crosses its start value, a half is nearly flat and its handles lie far out.
    const back: Keyframe[] = [
      { t: 0, v: 0, ease: 'easeInBack', curve: EASE_CURVES.easeInBack },
      { t: 3, v: 900, ease: 'linear' },
    ];
    for (let frame = 1; frame < 90; frame++) {
      const p = createProject({ width: 1920, height: 1080, fps: 30 });
      const clip = makeText('Hi', { duration: 3 });
      clip.trackId = p.tracks[0].id;
      clip.keyframes = { x: back.map((f) => ({ ...f })) };
      p.clips[clip.id] = clip;
      const s = frame / 30;
      const rightId = splitClipAt(p, clip.id, s, 30)!;
      const again = parseProjectFile(serializeProject(p));
      const worst = Math.max(
        ...steps.map((u) => Math.abs(propAt(again.clips[clip.id], 'x', u * s * 0.999) - at(back, u * s * 0.999))),
        ...steps.map((u) => Math.abs(propAt(again.clips[rightId], 'x', u * (3 - s)) - at(back, s + u * (3 - s)))),
      );
      expect(worst, `cut at frame ${frame}`).toBeLessThan(0.05);
    }
  });

  it('survives saving, loading and splitting a clip', () => {
    const p = createProject({ width: 1920, height: 1080, fps: 30 });
    const clip = makeText('Hi', { duration: 5 });
    clip.trackId = p.tracks[0].id;
    clip.start = 1;
    clip.keyframes = { x: frames.map((f) => ({ ...f })), y: [{ t: 0, v: 0, ease: 'linear', curve: ['bad'] as unknown as EaseCurve }] };
    p.clips[clip.id] = clip;
    const again = parseProjectFile(serializeProject(p));
    const loaded = again.clips[clip.id];
    expect(loaded.keyframes?.x?.[0].curve).toEqual([0.2, 0.9, 0.4, 1.2]);
    expect(loaded.keyframes?.y?.[0].curve).toBeUndefined();
    const rightId = splitClipAt(again, clip.id, 2.2, 30)!;
    for (const u of steps) {
      expect(propAt(again.clips[clip.id], 'x', u * 1.2)).toBeCloseTo(at(frames, u * 1.2), 3);
      expect(propAt(again.clips[rightId], 'x', u * 3.8)).toBeCloseTo(at(frames, 1.2 + u * 3.8), 3);
    }
  });
});
