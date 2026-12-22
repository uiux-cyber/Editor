/** The workspaces and the current arrangement; both are kept between sessions. */

import { create } from 'zustand';
import { useUI } from '@/store/ui';
import { useColorAudioPrefs } from '../coloraudio/prefs';
import { tk } from '../i18n';
import { useGraph } from '../graph/store';
import { getSetting, setSetting } from '../settings/store';
import { DEFAULT_LAYOUT, fitLayout, sameLayout, sanitizeLayout, sanitizeWorkspaces, type Layout, type Workspace } from './layout';

/** Built-in workspaces; `name` is a translation key. */
export const BUILTIN: Workspace[] = [
  { id: 'editing', name: tk('Editing'), layout: DEFAULT_LAYOUT },
  { id: 'color', name: tk('Colour'), layout: { library: false, inspector: true, left: 380, right: 420, timeline: 230, scopes: true, graph: false } },
  { id: 'animation', name: tk('Animation'), layout: { library: false, inspector: true, left: 380, right: 320, timeline: 400, scopes: false, graph: true } },
  { id: 'audio', name: tk('Sound'), layout: { library: true, inspector: true, left: 300, right: 340, timeline: 460, scopes: false, graph: false } },
  { id: 'review', name: tk('Review'), layout: { library: false, inspector: false, left: 380, right: 320, timeline: 190, scopes: false, graph: false } },
];

const KEYS = { custom: 'workspace.custom', active: 'workspace.active', current: 'workspace.current' };

interface WorkspaceState {
  active: string;
  custom: Workspace[];
}

export const useWorkspace = create<WorkspaceState>()(() => ({ active: 'editing', custom: [] }));

export const allWorkspaces = (): Workspace[] => [...BUILTIN, ...useWorkspace.getState().custom];
export const activeWorkspace = (): Workspace => allWorkspaces().find((w) => w.id === useWorkspace.getState().active) ?? BUILTIN[0];

export function currentLayout(): Layout {
  const ui = useUI.getState();
  return {
    library: ui.libraryOpen,
    inspector: ui.inspectorOpen,
    left: Math.round(ui.leftWidth),
    right: Math.round(ui.rightWidth),
    timeline: Math.round(ui.timelineHeight),
    scopes: useColorAudioPrefs.getState().scopesOpen,
    graph: useGraph.getState().open,
  };
}

function setLayout(layout: Layout): void {
  const l = fitLayout(layout, window.innerWidth, window.innerHeight);
  useUI.getState().set({ libraryOpen: l.library, inspectorOpen: l.inspector, leftWidth: l.left, rightWidth: l.right, timelineHeight: l.timeline });
  if (useColorAudioPrefs.getState().scopesOpen !== l.scopes) useColorAudioPrefs.getState().set({ scopesOpen: l.scopes });
  if (useGraph.getState().open !== l.graph) useGraph.setState({ open: l.graph });
}

export function applyWorkspace(id: string): void {
  const w = allWorkspaces().find((x) => x.id === id);
  if (!w) return;
  setLayout(w.layout);
  useWorkspace.setState({ active: id });
  setSetting(KEYS.active, id);
}

/** Whether panels were moved since the workspace was applied. */
export const isRearranged = (): boolean => !sameLayout(currentLayout(), fitLayout(activeWorkspace().layout, window.innerWidth, window.innerHeight));

function setCustom(custom: Workspace[]): void {
  useWorkspace.setState({ custom });
  setSetting(KEYS.custom, custom);
}

/** Save the current arrangement under a name (an existing name is replaced). */
export function saveWorkspace(name: string): void {
  const clean = name.trim().slice(0, 40);
  if (!clean) return;
  const { custom } = useWorkspace.getState();
  const old = custom.find((w) => w.name.toLowerCase() === clean.toLowerCase());
  const next: Workspace = { id: old?.id ?? `user-${Date.now().toString(36)}`, name: clean, layout: currentLayout() };
  setCustom(old ? custom.map((w) => (w === old ? next : w)) : [...custom, next]);
  useWorkspace.setState({ active: next.id });
  setSetting(KEYS.active, next.id);
}

export function updateWorkspace(id: string): void {
  setCustom(useWorkspace.getState().custom.map((w) => (w.id === id ? { ...w, layout: currentLayout() } : w)));
}

export function deleteWorkspace(id: string): void {
  setCustom(useWorkspace.getState().custom.filter((w) => w.id !== id));
  if (useWorkspace.getState().active === id) {
    useWorkspace.setState({ active: 'editing' });
    setSetting(KEYS.active, 'editing');
  }
}

/** Restore the last arrangement and remember changes from now on. Returns the clean-up. */
export function initWorkspaces(): () => void {
  let timer = 0;
  let stopped = false;
  const stops: Array<() => void> = [];
  void Promise.all([getSetting<unknown>(KEYS.custom, []), getSetting<unknown>(KEYS.active, 'editing'), getSetting<unknown>(KEYS.current, null)]).then(([custom, active, current]) => {
    if (stopped) return;
    useWorkspace.setState({ custom: sanitizeWorkspaces(custom), active: typeof active === 'string' ? active : 'editing' });
    // The curves need a selected clip, so a session starts on the tracks.
    if (current) setLayout({ ...sanitizeLayout(current), graph: false });
    let last = JSON.stringify(currentLayout());
    const changed = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const now = currentLayout();
        const text = JSON.stringify(now);
        if (text === last) return;
        last = text;
        setSetting(KEYS.current, now);
      }, 400);
    };
    const size = (s: ReturnType<typeof useUI.getState>): string => `${s.libraryOpen}${s.inspectorOpen}${s.leftWidth}/${s.rightWidth}/${s.timelineHeight}`;
    stops.push(
      useUI.subscribe((s, prev) => size(s) !== size(prev) && changed()),
      useColorAudioPrefs.subscribe((s, prev) => s.scopesOpen !== prev.scopesOpen && changed()),
      useGraph.subscribe((s, prev) => s.open !== prev.open && changed()),
    );
  });
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    stops.forEach((stop) => stop());
  };
}
