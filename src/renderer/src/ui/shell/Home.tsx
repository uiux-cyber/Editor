import { Clapperboard, FolderOpen, History, ImagePlus, LayoutTemplate, MoreHorizontal, Package, Palette, Plus, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatDuration } from '@/core/time';
import { TEMPLATES, getTemplate } from '@/library';
import { ASPECT_SIZES, hasMorePages, isUserTemplate, sortCategories, supportsAspect, variationPage, type TemplateVariation } from '@/library/templateEngine';
import type { AspectId, TemplateCategory } from '@/library/types';
import { api } from '@/platform/api';
import type { AutosaveEntry, RecentProject } from '@shared/ipc';
import { openContextMenu, openMenuBelow, type MenuItem } from '../common/overlays';
import { formatRelative, useT } from '../i18n';
import { Chips, labelOf, unique } from '../library/common';
import { LiveThumb, type ThumbSpec } from '../library/thumbs';
import { RECENT_CHANGED, newProject, openProject, recoverAutosave } from '../projectIO';
import { useSetting } from '../settings/store';
import { startProjectFromTemplate, templateThumbSpec } from '../templates/apply';
import { BrandToggle, MusicBadge, MusicToggle, openUserTemplateMenu, useGalleryState } from '../templates/gallery';
import { openTemplatesWindow } from '../templates/windows';
import { ClaudeCard } from './ClaudeCard';
import { newProjectPrompt } from './commands';
import { startFromMediaDialog } from './startFromMedia';
import { Logo } from './TitleBar';
import './home.css';

/** `hint` is an English source string (translated where shown). */
export const PROJECT_FORMATS: { id: AspectId | '21:9'; label: string; hint: string; w: number; h: number }[] = [
  { id: '16:9', label: '16:9', hint: 'YouTube · landscape', w: 1920, h: 1080 },
  { id: '9:16', label: '9:16', hint: 'Reels · Shorts · stories', w: 1080, h: 1920 },
  { id: '1:1', label: '1:1', hint: 'Square posts', w: 1080, h: 1080 },
  { id: '4:5', label: '4:5', hint: 'Portrait feed', w: 1080, h: 1350 },
  { id: '21:9', label: '21:9', hint: 'Cinematic', w: 2560, h: 1080 },
];

function HomeTemplate({ variation, aspect, epoch, onPick }: { variation: TemplateVariation; aspect: AspectId; epoch: number; onPick: () => void }): ReactNode {
  const t = useT();
  const def = getTemplate(variation.templateId);
  const size = ASPECT_SIZES[aspect];
  const w = size.ch > size.cw ? 216 : 384;
  const h = Math.round((w * size.ch) / size.cw);
  // Includes brand logos and media embedded in the user's own templates (ui/templates).
  const build = useCallback((): ThumbSpec | null => templateThumbSpec(variation, size.cw, size.ch, w, h), [variation, size.cw, size.ch, w, h]);
  if (!def) return null;
  const mine = isUserTemplate(def);
  return (
    <button type="button" className={`home-tpl ${mine ? 'home-tpl--mine' : ''}`} onClick={onPick} title={t('Start a project from “{name}”', { name: def.name })} data-template={def.id} onContextMenu={(e) => mine && openUserTemplateMenu(e, def.id)}>
      <span className="home-tpl__thumb" style={{ aspectRatio: `${w} / ${h}` }}>
        <LiveThumb id={`home:${variation.key}:${epoch}:${aspect}`} width={w} height={h} build={build} />
        <MusicBadge def={def} />
      </span>
      <span className="home-tpl__name truncate">
        {mine && <span className="home-tpl__mine">{t('Mine')}</span>}
        {def.name}
      </span>
    </button>
  );
}

/** Projects shown before "See all": two rows on a normal window. */
const FIRST_PROJECTS = 8;

function ProjectCard({ project, onChange }: { project: RecentProject; onChange: () => void }): ReactNode {
  const t = useT();
  const open = (): void => void openProject(project.path);
  const items = (): MenuItem[] => [
    { label: t('Open'), icon: <FolderOpen size={14} />, run: open },
    { label: t('Show in folder'), run: () => void api.app.showItemInFolder(project.path) },
    { type: 'separator' },
    { label: t('Remove from this list'), icon: <X size={14} />, run: () => void api.app.removeRecent(project.path).then(onChange) },
  ];
  return (
    <div
      className="recent-card"
      onClick={open}
      onContextMenu={(e) => openContextMenu(e, items())}
      title={project.path}
      role="button"
      tabIndex={0}
      aria-label={t('Open {name}', { name: project.name })}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        open();
      }}
    >
      <span className="recent-card__thumb">
        {project.thumbnail ? <img src={project.thumbnail} alt="" draggable={false} /> : <Logo size={26} />}
        {!!project.duration && <span className="recent-card__time mono">{formatDuration(project.duration)}</span>}
      </span>
      <span className="recent-card__body">
        <strong className="truncate">{project.name}</strong>
        <small className="truncate">
          {formatRelative(project.openedAt)}
          {project.width && project.height ? ` · ${project.width} × ${project.height}` : ''}
        </small>
      </span>
      <button
        type="button"
        className="icon-btn icon-btn--sm recent-card__more"
        aria-label={t('Options for “{name}”', { name: project.name })}
        aria-haspopup="menu"
        onClick={(e) => {
          e.stopPropagation();
          openMenuBelow(e.currentTarget, items(), { alignRight: true, minWidth: 190 });
        }}
      >
        <MoreHorizontal size={15} />
      </button>
    </div>
  );
}

/** The start screen: the user's projects, new projects by format, and templates. */
export function Home(): ReactNode {
  const t = useT();
  const [recent, setRecent] = useState<RecentProject[] | null>(null);
  const [allProjects, setAllProjects] = useState(false);
  const [autosaves, setAutosaves] = useState<AutosaveEntry[]>([]);
  const [aspect, setAspect] = useState<AspectId>('16:9');
  const [category, setCategory] = useState<TemplateCategory | 'all' | 'mine'>('all');
  const [pages, setPages] = useState(1);
  const [place, setPlace] = useState<'projects' | 'templates'>('projects');
  // Settings → General → frame rate for new projects.
  const [fps] = useSetting<number>('general.defaultFps', 30);
  const main = useRef<HTMLDivElement>(null);
  const templates = useRef<HTMLElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  // Brand kit, "My templates" and content packs (ui/templates).
  const g = useGalleryState();

  const refresh = useCallback(async (): Promise<void> => {
    const [r, a] = await Promise.all([api.app.getRecent(), api.autosave.list()]);
    setRecent(r);
    // Only offer recovery for work that is not simply the last saved state of a recent file.
    setAutosaves(a.slice(0, 4));
  }, []);

  useEffect(() => {
    const update = (): void => void refresh();
    update();
    window.addEventListener(RECENT_CHANGED, update);
    return () => window.removeEventListener(RECENT_CHANGED, update);
  }, [refresh]);

  const categories = useMemo(() => sortCategories(unique(TEMPLATES.filter((tp) => supportsAspect(tp, aspect) && !isUserTemplate(tp)).map((tp) => tp.category))), [aspect, g.libraryVersion]);
  const variations = useMemo(() => {
    const out: TemplateVariation[] = [];
    for (let p = 0; p < pages; p++) out.push(...variationPage({ aspect, category, brand: g.brand }, p));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aspect, category, pages, g.brand, g.brandRevision, g.libraryVersion]);

  useEffect(() => setPages(1), [aspect, category, g.brand]);
  useEffect(() => {
    if (category === 'mine' && g.mineCount === 0) setCategory('all');
  }, [category, g.mineCount]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || variations.length === 0) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setPages((p) => Math.min(p + 1, 300)), { root: main.current, rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [variations.length, pages]);

  /** Which part of the page is in view (marks it in the sidebar). */
  const onScroll = (): void => {
    const box = main.current;
    const section = templates.current;
    if (box && section) setPlace(section.getBoundingClientRect().top < box.getBoundingClientRect().top + box.clientHeight * 0.4 ? 'templates' : 'projects');
  };
  const go = (to: 'projects' | 'templates'): void => {
    const box = main.current;
    const section = templates.current;
    if (!box || !section) return;
    const top = to === 'projects' ? 0 : box.scrollTop + section.getBoundingClientRect().top - box.getBoundingClientRect().top - 20;
    box.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  const format = PROJECT_FORMATS.find((f) => f.id === aspect) ?? PROJECT_FORMATS[0];
  const portrait = format.h > format.w;
  const projects = recent ?? [];

  return (
    <div className="home">
      <aside className="home__side">
        <button type="button" className="btn btn--primary home__new" onClick={newProjectPrompt}>
          <Plus size={15} /> {t('New project')}
        </button>
        <button type="button" className="home__link" onClick={() => void openProject()}>
          <FolderOpen size={16} /> {t('Open project…')}
        </button>
        <button type="button" className="home__link" onClick={() => void startFromMediaDialog()}>
          <ImagePlus size={16} /> {t('Start from media…')}
        </button>
        <nav className="home__nav" aria-label={t('Start screen')}>
          <button type="button" className={`home__link ${place === 'projects' ? 'is-active' : ''}`} aria-current={place === 'projects' ? 'true' : undefined} onClick={() => go('projects')}>
            <Clapperboard size={16} /> {t('Projects')}
          </button>
          <button type="button" className={`home__link ${place === 'templates' ? 'is-active' : ''}`} aria-current={place === 'templates' ? 'true' : undefined} onClick={() => go('templates')}>
            <LayoutTemplate size={16} /> {t('Templates')}
          </button>
          <button type="button" className="home__link" onClick={() => openTemplatesWindow({ kind: 'brand' })}>
            <Palette size={16} /> {t('Brand kit')}
          </button>
          <button type="button" className="home__link" onClick={() => openTemplatesWindow({ kind: 'packs' })}>
            <Package size={16} /> {t('Content packs')}
          </button>
        </nav>
        <span className="home__space" />
        <ClaudeCard />
      </aside>

      <div className="home__main" ref={main} onScroll={onScroll}>
        <div className="home__inner">
          <section className="home__section" aria-labelledby="home-new">
            <header className="home__head">
              <h2 id="home-new">{t('Start a new project')}</h2>
            </header>
            <div className="home__formats">
              {PROJECT_FORMATS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="format-card"
                  aria-label={t('New {format} project, {width} × {height}', { format: f.label, width: f.w, height: f.h })}
                  title={`${f.w} × ${f.h}`}
                  onClick={() => void newProject({ width: f.w, height: f.h, fps })}
                >
                  <span className="format-card__art" aria-hidden="true">
                    <span className="format-card__shape" style={{ width: Math.round(Math.min(46, (34 * f.w) / f.h)), height: Math.round(Math.min(34, (46 * f.h) / f.w)) }} />
                  </span>
                  <span className="format-card__text">
                    <strong>{f.label}</strong>
                    <small>{t(f.hint)}</small>
                  </span>
                </button>
              ))}
            </div>
          </section>

          {autosaves.length > 0 && (
            <section className="home__section" aria-labelledby="home-recover">
              <header className="home__head">
                <h2 id="home-recover">{t('Recover unsaved work')}</h2>
              </header>
              <div className="home__recover">
                {autosaves.map((a) => (
                  <div key={a.id} className="recover-row">
                    <History size={16} aria-hidden="true" />
                    <div>
                      <strong className="truncate">{a.name}</strong>
                      <small className="truncate">{t('Autosaved {when}', { when: formatRelative(a.savedAt) })}</small>
                    </div>
                    <button type="button" className="btn btn--sm" onClick={() => void recoverAutosave(a)}>
                      {t('Recover')}
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn--sm"
                      title={t('Discard this recovery copy')}
                      aria-label={t('Discard the recovery copy of “{name}”', { name: a.name })}
                      onClick={() => void api.autosave.remove(a.id).then(refresh)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="home__section" aria-labelledby="home-recent">
            <header className="home__head">
              <h2 id="home-recent">{t('Projects')}</h2>
              {projects.length > FIRST_PROJECTS && (
                <button type="button" className="btn btn--ghost btn--sm" aria-expanded={allProjects} onClick={() => setAllProjects(!allProjects)}>
                  {allProjects ? t('Show fewer') : t('See all')}
                </button>
              )}
            </header>
            {recent && projects.length === 0 ? (
              <button type="button" className="home__drop" onClick={() => void startFromMediaDialog()}>
                <ImagePlus size={22} aria-hidden="true" />
                <strong>{t('Drop your footage here, or choose files')}</strong>
                <small>{t('Kinora starts a project in the size and frame rate of your video.')}</small>
              </button>
            ) : (
              <div className="home__recent">
                {projects.slice(0, allProjects ? undefined : FIRST_PROJECTS).map((r) => (
                  <ProjectCard key={r.path} project={r} onChange={() => void refresh()} />
                ))}
              </div>
            )}
          </section>

          <section className="home__section" aria-labelledby="home-templates" ref={templates}>
            <header className="home__head">
              <h2 id="home-templates">{t('Start from a template')}</h2>
              <div className="home__tpl-tools">
                <BrandToggle />
                <MusicToggle />
                <div className="segmented" role="group" aria-label={t('Format')}>
                  {(['16:9', '9:16', '1:1', '4:5'] as AspectId[]).map((a) => (
                    <button key={a} type="button" className={aspect === a ? 'is-active' : ''} aria-pressed={aspect === a} onClick={() => setAspect(a)}>
                      {a}
                    </button>
                  ))}
                </div>
              </div>
            </header>
            <div className="home__chips">
              <Chips
                value={category}
                onChange={setCategory}
                options={[
                  ...(g.mineCount > 0 ? [{ value: 'mine' as const, label: t('My templates · {count}', { count: g.mineCount }) }] : []),
                  { value: 'all' as const, label: t('All') },
                  ...categories.map((c) => ({ value: c, label: labelOf(c) })),
                ]}
              />
            </div>
            <div className={`home__templates ${portrait ? 'is-portrait' : aspect === '1:1' || aspect === '4:5' ? 'is-square' : ''}`}>
              {g.thumbsReady &&
                variations.map((v, i) => (
                  <HomeTemplate key={`${i}:${v.key}`} variation={v} aspect={aspect} epoch={g.epoch} onPick={() => void startProjectFromTemplate({ width: format.w, height: format.h, fps }, v)} />
                ))}
            </div>
            {variations.length === 0 ? (
              <div className="empty">
                <p>{t('No templates for this format yet.')}</p>
              </div>
            ) : (
              hasMorePages({ aspect, category, brand: g.brand }, pages) && (
                <div ref={sentinel} className="lib__more">
                  <span className="spinner" aria-hidden="true" /> {t('Generating more styles…')}
                </div>
              )
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
