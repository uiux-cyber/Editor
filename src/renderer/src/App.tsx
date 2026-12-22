import { Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MEDIA_EXTS, PROJECT_EXT, extOf } from '@shared/ipc';
import { api } from './platform/api';
import { useUI } from './store/ui';
import { addAsset, sanitizeSelection } from './ui/actions';
import { Resizer } from './ui/common/controls';
import { MenuHost, Toasts } from './ui/common/overlays';
import { DragGhost } from './ui/dnd';
import { Inspector } from './ui/inspector/Inspector';
import { LibraryPanel, LibraryRail } from './ui/library/LibraryPanel';
import { importFiles } from './ui/library/MediaTab';
import { Preview } from './ui/preview/Preview';
import { confirmDiscard, openProject, startDocumentSync } from './ui/projectIO';
import { Home } from './ui/shell/Home';
import { startFromMedia } from './ui/shell/startFromMedia';
import { Modals } from './ui/shell/Modals';
import { handleEditorKey } from './ui/shell/shortcuts';
import { TitleBar } from './ui/shell/TitleBar';
import { initUpdates } from './ui/shell/updates';
import { ClaudeApprovals } from './ui/shell/Claude';
import { initClaude } from './ui/claude/store';
import { Timeline } from './ui/timeline/Timeline';
import { useProjectStore } from './store/project';
import { t as tr, useT } from './ui/i18n';
import { CommandPalette } from './ui/palette/CommandPalette';
import { getSetting } from './ui/settings/store';
import { trackPaneFocus } from './ui/shell/panes';
import { initWorkspaces } from './ui/workspace/store';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function Editor(): ReactNode {
  const t = useT();
  const libraryOpen = useUI((s) => s.libraryOpen);
  const inspectorOpen = useUI((s) => s.inspectorOpen);
  const leftWidth = useUI((s) => s.leftWidth);
  const rightWidth = useUI((s) => s.rightWidth);
  const timelineHeight = useUI((s) => s.timelineHeight);
  const set = useUI((s) => s.set);
  // Each panel is a focusable landmark (F6 / Shift+F6 cycle between them, see shell/panes.ts).
  return (
    <div className="editor">
      {/* The rail runs the full height, so every tab is visible in the smallest window. */}
      <LibraryRail />
      <div className="editor__work">
        <div className="editor__top">
          {libraryOpen && (
            <>
              <section className="editor__library" data-pane="library" tabIndex={-1} aria-label={t('Library')} style={{ width: leftWidth }}>
                <LibraryPanel />
              </section>
              <Resizer axis="x" onDrag={(d) => set({ leftWidth: clamp(useUI.getState().leftWidth + d, 280, 560) })} />
            </>
          )}
          <section className="editor__preview" data-pane="preview" tabIndex={-1} aria-label={t('Preview')}>
            <Preview />
          </section>
          {inspectorOpen && (
            <>
              <Resizer axis="x" onDrag={(d) => set({ rightWidth: clamp(useUI.getState().rightWidth - d, 280, 480) })} />
              <section className="editor__inspector" data-pane="inspector" tabIndex={-1} aria-label={t('Inspector')} style={{ width: rightWidth }}>
                <Inspector />
              </section>
            </>
          )}
        </div>
        <Resizer axis="y" onDrag={(d) => set({ timelineHeight: clamp(useUI.getState().timelineHeight - d, 170, Math.max(200, window.innerHeight - 320)) })} />
        <section className="editor__timeline" data-pane="timeline" tabIndex={-1} aria-label={t('Timeline')} style={{ height: timelineHeight }}>
          <Timeline />
        </section>
      </div>
    </div>
  );
}

export function App(): ReactNode {
  const t = useT();
  const screen = useUI((s) => s.screen);
  const [fileDrag, setFileDrag] = useState(false);
  const dragDepth = useRef(0);

  // Shell integration: title / dirty flag / autosave, close confirmation, file associations.
  useEffect(() => {
    const stopSync = startDocumentSync();
    const stopUpdates = initUpdates();
    const stopWorkspaces = initWorkspaces();
    const stopClaude = initClaude();
    const offClose = api.app.onCloseRequested(() => {
      void confirmDiscard().then((ok) => {
        if (ok) void api.app.confirmClose();
      });
    });
    const offOpen = api.app.onOpenProject((path) => void openProject(path));
    void api.app.getStartupProject().then(async (path) => {
      if (path) {
        void openProject(path);
        return;
      }
      // Settings → General → "Reopen the last project".
      if ((await getSetting<string>('general.startup', 'home')) !== 'last') return;
      const [last] = await api.app.getRecent();
      if (last && useUI.getState().screen === 'home') void openProject(last.path);
    });
    return () => {
      stopSync();
      stopUpdates();
      stopWorkspaces();
      stopClaude();
      offClose();
      offOpen();
    };
  }, []);

  useEffect(() => {
    // Every shortcut goes through the command registry and the user's keymap.
    const onKey = (e: KeyboardEvent): void => handleEditorKey(e);
    window.addEventListener('keydown', onKey);
    const stopPanes = trackPaneFocus();
    // Undo / redo can remove selected clips: keep the selection valid.
    const unsub = useProjectStore.subscribe(() => sanitizeSelection());
    return () => {
      window.removeEventListener('keydown', onKey);
      stopPanes();
      unsub();
    };
  }, []);

  // Files dragged in from Windows Explorer.
  useEffect(() => {
    const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    const enter = (e: DragEvent): void => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current++;
      setFileDrag(true);
    };
    const over = (e: DragEvent): void => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent): void => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setFileDrag(false);
    };
    const drop = async (e: DragEvent): Promise<void> => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setFileDrag(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      const paths = files.map((f) => api.media.pathForFile(f)).filter(Boolean);
      if (paths.length === 0) return;
      const project = paths.find((p) => extOf(p) === PROJECT_EXT);
      if (project) {
        await openProject(project);
        return;
      }
      const media = paths.filter((p) => MEDIA_EXTS.includes(extOf(p)));
      if (media.length === 0) {
        useUI.getState().toast({ kind: 'error', message: tr('Unsupported file type'), detail: tr('Kinora imports video, audio and image files.') });
        return;
      }
      if (useUI.getState().screen !== 'editor') {
        await startFromMedia(await api.fs.stat(media));
        return;
      }
      const onTimeline = !!(e.target as HTMLElement | null)?.closest?.('[data-timeline], [data-preview]');
      useUI.getState().setLibraryTab('media');
      const assets = await importFiles(await api.fs.stat(media));
      if (onTimeline) for (const asset of assets) addAsset(asset);
    };
    const onDrop = (e: DragEvent): void => void drop(e);
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  return (
    <div className="app" onContextMenu={(e) => e.preventDefault()}>
      <TitleBar />
      <main className="app__main">{screen === 'home' ? <Home /> : <Editor />}</main>
      <Modals />
      <ClaudeApprovals />
      <CommandPalette />
      <MenuHost />
      <Toasts />
      <DragGhost />
      {fileDrag && (
        <div className="file-drop">
          <div className="file-drop__card">
            <Upload size={26} />
            <strong>{t('Drop to import')}</strong>
            <span>
              {screen === 'home'
                ? t('Kinora starts a project in the size and frame rate of your video.')
                : t('Video, audio and images are added to your media. Drop on the timeline to place them right away.')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
