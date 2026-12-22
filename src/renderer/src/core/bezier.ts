/**
 * Easing curves drawn by hand: a cubic Bézier from (0, 0) to (1, 1), like CSS `cubic-bezier()`.
 * `Keyframe.curve` holds one for the segment that starts at the keyframe and replaces its `ease`.
 */

import { applyEase, clamp01 } from './easing';
import type { EaseCurve, EaseId, Keyframe } from './types';

/** How far a handle can be dragged out of the segment vertically (1 = the segment's own height). */
export const CURVE_Y_MIN = -3;
export const CURVE_Y_MAX = 4;
/**
 * Cutting an overshooting segment close to where it crosses its start or end value leaves a nearly
 * flat piece, whose handles lie very far out in units of its own height. Those are kept.
 */
const CURVE_Y_LIMIT = 1e6;

/** The named easings as curves. Exact for the quadratic and cubic ones, close for the others. */
export const EASE_CURVES: Partial<Record<EaseId, EaseCurve>> = {
  linear: [1 / 3, 1 / 3, 2 / 3, 2 / 3],
  easeIn: [1 / 3, 0, 2 / 3, 1 / 3],
  easeOut: [1 / 3, 2 / 3, 2 / 3, 1],
  easeInOut: [0.45, 0, 0.55, 1],
  easeInCubic: [1 / 3, 0, 2 / 3, 0],
  easeOutCubic: [1 / 3, 1, 2 / 3, 1],
  easeInOutCubic: [0.65, 0, 0.35, 1],
  easeInQuart: [0.5, 0, 0.75, 0],
  easeOutQuart: [0.25, 1, 0.5, 1],
  easeInOutQuart: [0.76, 0, 0.24, 1],
  easeInExpo: [0.7, 0, 0.84, 0],
  easeOutExpo: [0.16, 1, 0.3, 1],
  easeInOutExpo: [0.87, 0, 0.13, 1],
  easeInBack: [0.36, 0, 0.66, -0.56],
  easeOutBack: [0.34, 1.56, 0.64, 1],
  easeInOutBack: [0.68, -0.6, 0.32, 1.6],
};

const cubic = (a: number, b: number, t: number): number => {
  const m = 1 - t;
  return 3 * m * m * t * a + 3 * m * t * t * b + t * t * t;
};
const slope = (a: number, b: number, t: number): number => {
  const m = 1 - t;
  return 3 * m * m * a + 6 * m * t * (b - a) + 3 * t * t * (1 - b);
};

/** Curve parameter at which x is reached (x is increasing because x1, x2 are within 0…1). */
export function curveParam(c: EaseCurve, x: number): number {
  let t = x;
  for (let i = 0; i < 8; i++) {
    const err = cubic(c[0], c[2], t) - x;
    if (Math.abs(err) < 1e-9) return t;
    const d = slope(c[0], c[2], t);
    if (d < 1e-6) break;
    t = clamp01(t - err / d);
  }
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 48; i++) {
    t = (lo + hi) / 2;
    if (cubic(c[0], c[2], t) < x) lo = t;
    else hi = t;
  }
  return t;
}

export function evalCurve(c: EaseCurve, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return cubic(c[1], c[3], curveParam(c, x));
}

/** Progress (0…1, may overshoot) at `u` of the segment that starts at keyframe `k`. */
export const easeSegment = (k: Pick<Keyframe, 'ease' | 'curve'>, u: number): number => (k.curve ? evalCurve(k.curve, clamp01(u)) : applyEase(k.ease, u));

/** The segment's curve, when it can be drawn as one (not for hold, elastic and bounce). */
export const curveOf = (k: Pick<Keyframe, 'ease' | 'curve'>): EaseCurve | undefined => k.curve ?? EASE_CURVES[k.ease];

/** A usable curve from untrusted data; undefined when malformed. */
export function sanitizeEaseCurve(raw: unknown): EaseCurve | undefined {
  if (!Array.isArray(raw) || raw.length !== 4 || !raw.every((v) => typeof v === 'number' && Number.isFinite(v))) return undefined;
  const y = (v: number): number => Math.min(CURVE_Y_LIMIT, Math.max(-CURVE_Y_LIMIT, v));
  return [clamp01(raw[0]), y(raw[1]), clamp01(raw[2]), y(raw[3])];
}

/**
 * Cut a curve at x: two curves (each 0…1 again) that together draw the same line, and the
 * progress at the cut. Undefined halves are flat, where any easing gives the same picture.
 */
export function splitCurve(c: EaseCurve, x: number): { y: number; left?: EaseCurve; right?: EaseCurve } {
  const t = curveParam(c, x);
  const mix = (a: readonly [number, number], b: readonly [number, number]): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const p1 = [c[0], c[1]] as const;
  const p2 = [c[2], c[3]] as const;
  const a = mix([0, 0], p1);
  const m = mix(p1, p2);
  const b = mix(p2, [1, 1]);
  const ab = mix(a, m);
  const mb = mix(m, b);
  const cut = mix(ab, mb);
  const [cx, cy] = cut;
  const flat = 1e-6;
  return {
    y: cy,
    left: cx > flat && Math.abs(cy) > flat ? [a[0] / cx, a[1] / cy, ab[0] / cx, ab[1] / cy] : undefined,
    right: cx < 1 - flat && Math.abs(1 - cy) > flat ? [(mb[0] - cx) / (1 - cx), (mb[1] - cy) / (1 - cy), (b[0] - cx) / (1 - cx), (b[1] - cy) / (1 - cy)] : undefined,
  };
}
