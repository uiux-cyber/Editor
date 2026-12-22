import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT, fitLayout, sameLayout, sanitizeLayout, sanitizeWorkspaces } from '@/ui/workspace/layout';

describe('workspaces', () => {
  it('repairs damaged layouts', () => {
    expect(sanitizeLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(sanitizeLayout({ left: 9999, right: 'wide', timeline: -5, library: false, graph: 1 })).toEqual({ ...DEFAULT_LAYOUT, left: 560, timeline: 170, library: false });
  });

  it('drops workspaces without a name and repeated ids', () => {
    const list = sanitizeWorkspaces([{ id: 'a', name: ' Mine ', layout: {} }, { id: 'a', name: 'Twin' }, { id: 'b', name: ' ' }, 7, null]);
    expect(list).toEqual([{ id: 'a', name: 'Mine', layout: DEFAULT_LAYOUT }]);
    expect(sanitizeWorkspaces('x')).toEqual([]);
  });

  it('keeps room for the preview in small windows', () => {
    const big = { ...DEFAULT_LAYOUT, left: 560, right: 480, timeline: 900 };
    const small = fitLayout(big, 1100, 680);
    expect(small.timeline).toBe(360);
    expect(small.left + small.right).toBeLessThanOrEqual(1100 - 90 - 330);
    expect(small.left).toBeGreaterThanOrEqual(280);
    expect(fitLayout(big, 2560, 1400)).toEqual(big);
    // A hidden panel takes no room.
    expect(fitLayout({ ...big, library: false }, 1100, 680).right).toBe(480);
  });

  it('knows when panels were moved', () => {
    expect(sameLayout(DEFAULT_LAYOUT, { ...DEFAULT_LAYOUT, left: 381 })).toBe(true);
    expect(sameLayout(DEFAULT_LAYOUT, { ...DEFAULT_LAYOUT, left: 420 })).toBe(false);
    expect(sameLayout({ ...DEFAULT_LAYOUT, library: false }, { ...DEFAULT_LAYOUT, library: false, left: 500 })).toBe(true);
    expect(sameLayout(DEFAULT_LAYOUT, { ...DEFAULT_LAYOUT, scopes: true })).toBe(false);
  });
});
