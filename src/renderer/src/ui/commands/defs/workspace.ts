import { useUI } from '@/store/ui';
import { applyWorkspace, isRearranged, useWorkspace } from '../../workspace/store';
import type { Command } from '../index';

const ui = (): ReturnType<typeof useUI.getState> => useUI.getState();
const inEditor = (): boolean => ui().screen === 'editor';
const active = (id: string): boolean => useWorkspace.getState().active === id;
const words = ['layout', 'panels', 'arrange'];

const commands: Command[] = [
  { id: 'view.panel.library', title: 'Show the library', menuTitle: 'Library', group: 'View', menuSection: 'Panels', shortcut: 'Alt+L', when: inEditor, checked: () => ui().libraryOpen, keywords: words, run: () => ui().set({ libraryOpen: !ui().libraryOpen }) },
  { id: 'view.panel.inspector', title: 'Show the inspector', menuTitle: 'Inspector', group: 'View', menuSection: 'Panels', shortcut: 'Alt+I', when: inEditor, checked: () => ui().inspectorOpen, keywords: words, run: () => ui().set({ inspectorOpen: !ui().inspectorOpen }) },
  { id: 'view.workspace.editing', title: 'Workspace: Editing', menuTitle: 'Editing', group: 'View', menuSection: 'Workspace', shortcut: 'Alt+1', when: inEditor, checked: () => active('editing'), keywords: words, run: () => applyWorkspace('editing') },
  { id: 'view.workspace.color', title: 'Workspace: Colour', menuTitle: 'Colour', group: 'View', menuSection: 'Workspace', shortcut: 'Alt+2', when: inEditor, checked: () => active('color'), keywords: [...words, 'color', 'grading'], run: () => applyWorkspace('color') },
  { id: 'view.workspace.animation', title: 'Workspace: Animation', menuTitle: 'Animation', group: 'View', menuSection: 'Workspace', shortcut: 'Alt+3', when: inEditor, checked: () => active('animation'), keywords: [...words, 'keyframes', 'graph'], run: () => applyWorkspace('animation') },
  { id: 'view.workspace.audio', title: 'Workspace: Sound', menuTitle: 'Sound', group: 'View', menuSection: 'Workspace', shortcut: 'Alt+4', when: inEditor, checked: () => active('audio'), keywords: [...words, 'audio', 'mixing'], run: () => applyWorkspace('audio') },
  { id: 'view.workspace.review', title: 'Workspace: Review', menuTitle: 'Review', group: 'View', menuSection: 'Workspace', shortcut: 'Alt+5', when: inEditor, checked: () => active('review'), keywords: [...words, 'watch', 'playback'], run: () => applyWorkspace('review') },
  { id: 'view.workspace.reset', title: 'Reset workspace', group: 'View', menuSection: 'Workspace', when: () => inEditor() && isRearranged(), keywords: words, run: () => applyWorkspace(useWorkspace.getState().active) },
  { id: 'view.workspace.save', title: 'Save as new workspace…', group: 'View', menuSection: 'Workspace', when: inEditor, keywords: words, run: () => ui().openModal('workspace') },
];

export default commands;
