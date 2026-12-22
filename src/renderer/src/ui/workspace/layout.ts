/** Workspaces: named arrangements of the editor's panels. Pure data and rules (no UI). */

export interface Layout {
  /** Panels shown next to the preview. */
  library: boolean;
  inspector: boolean;
  /** Sizes in CSS px. */
  left: number;
  right: number;
  timeline: number;
  /** Video scopes beside the preview. */
  scopes: boolean;
  /** Animation curves instead of the tracks. */
  graph: boolean;
}

export interface Workspace {
  id: string;
  name: string;
  layout: Layout;
}

export const LIMITS = { left: [280, 560], right: [280, 480], timeline: [170, 1400] } as const;
/** The preview is never squeezed below this. */
const MIN_PREVIEW = 330;
/** Tab rail and the gaps between the panels. */
const CHROME = 90;

export const DEFAULT_LAYOUT: Layout = { library: true, inspector: true, left: 380, right: 320, timeline: 320, scopes: false, graph: false };

const clamp = (v: number, [lo, hi]: readonly [number, number]): number => Math.round(Math.min(hi, Math.max(lo, v)));

/** A usable layout from saved (possibly damaged or older) data. */
export function sanitizeLayout(raw: unknown): Layout {
  const r = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>;
  const on = (k: 'library' | 'inspector' | 'scopes' | 'graph'): boolean => (typeof r[k] === 'boolean' ? (r[k] as boolean) : DEFAULT_LAYOUT[k]);
  const px = (k: 'left' | 'right' | 'timeline'): number => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? clamp(r[k] as number, LIMITS[k]) : DEFAULT_LAYOUT[k]);
  return { library: on('library'), inspector: on('inspector'), left: px('left'), right: px('right'), timeline: px('timeline'), scopes: on('scopes'), graph: on('graph') };
}

export function sanitizeWorkspaces(raw: unknown): Workspace[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.flatMap((w): Workspace[] => {
    if (typeof w?.id !== 'string' || typeof w?.name !== 'string' || !w.name.trim() || seen.has(w.id)) return [];
    seen.add(w.id);
    return [{ id: w.id, name: w.name.trim().slice(0, 40), layout: sanitizeLayout(w.layout) }];
  });
}

/** Shrink a layout made on a larger screen so the preview keeps its room in this window. */
export function fitLayout(l: Layout, width: number, height: number): Layout {
  const out = { ...l, timeline: clamp(l.timeline, [LIMITS.timeline[0], Math.max(200, height - 320)]) };
  const sides = (l.library ? l.left : 0) + (l.inspector ? l.right : 0);
  const room = width - CHROME - MIN_PREVIEW;
  if (sides > room) {
    const k = room / sides;
    if (l.library) out.left = clamp(l.left * k, LIMITS.left);
    if (l.inspector) out.right = clamp(l.right * k, LIMITS.right);
  }
  return out;
}

/** Same arrangement (a pixel or two of rounding does not count). */
export function sameLayout(a: Layout, b: Layout): boolean {
  const px = (x: number, y: number): boolean => Math.abs(x - y) <= 2;
  if (a.library !== b.library || a.inspector !== b.inspector || a.scopes !== b.scopes || a.graph !== b.graph) return false;
  return px(a.timeline, b.timeline) && (!a.library || px(a.left, b.left)) && (!a.inspector || px(a.right, b.right));
}
