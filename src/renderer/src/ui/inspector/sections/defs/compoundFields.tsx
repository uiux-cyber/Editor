/**
 * What a compound clip offers to fill in without opening it: its texts, and its photo and video
 * placeholders. This is how a template added as one clip is made one's own.
 */

import { Film, FolderOpen, Image as ImageIcon, ImagePlus } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { compoundFields } from '@/core/compound';
import { clipEnd } from '@/core/time';
import type { Clip, CompoundClip, ID, MediaAsset, VisualClip } from '@/core/types';
import { engine } from '@/engine/engine';
import { useAssetRuntime } from '@/engine/media/assets';
import { getProject, useProjectStore } from '@/store/project';
import { editClips, setInnerMedia } from '../../../actions';
import { Section } from '../../../common/controls';
import { openMenuBelow, type MenuItem } from '../../../common/overlays';
import { t as tr, useT } from '../../../i18n';
import { importViaDialog } from '../../../library/MediaTab';
import { openCompound } from '../../../time/timeActions';
import type { InspectorSectionDef } from '../index';
import './compoundFields.css';

/** Rows shown before "Open" takes over (a long title sequence would bury the other settings). */
const MAX_ROWS = 14;

const isPicture = (a: MediaAsset | undefined): boolean => !!a && a.kind !== 'audio' && a.source.type === 'file' && a.format !== 'motion';

/** Move the playhead to where this part of the clip can be seen, if it is not on screen now. */
function reveal(clip: CompoundClip, inner: VisualClip): void {
  const now = engine.time - clip.start + clip.trimIn;
  if (now >= inner.start && now < clipEnd(inner)) return;
  const local = inner.start + Math.min(1.2, inner.duration / 2) - clip.trimIn;
  engine.pause();
  engine.seek(clip.start + Math.min(Math.max(local, 0), clip.duration * 0.98));
}

function pickMedia(e: HTMLElement, clip: CompoundClip, innerId: ID): void {
  const fill = (asset: MediaAsset | undefined): void => {
    const now = getProject().clips[clip.id];
    if (asset && now?.type === 'compound' && now.sequence.clips[innerId]) setInnerMedia(clip.id, innerId, asset);
  };
  const fromDisk = async (): Promise<void> => fill((await importViaDialog()).find((a) => a.kind !== 'audio'));
  const assets = Object.values(getProject().assets)
    .filter(isPicture)
    .sort((a, b) => b.addedAt - a.addedAt)
    .slice(0, 12);
  if (assets.length === 0) {
    void fromDisk();
    return;
  }
  const items: MenuItem[] = [
    { label: tr('Import a file…'), icon: <FolderOpen size={14} />, run: () => void fromDisk() },
    { type: 'separator' },
    ...assets.map((a): MenuItem => ({ label: a.name, icon: a.kind === 'video' ? <Film size={14} /> : <ImageIcon size={14} />, run: () => fill(a) })),
  ];
  openMenuBelow(e, items, { minWidth: 210, alignRight: true });
}

function FieldsSection({ clip }: { clip: Clip }): ReactNode {
  const t = useT();
  const assets = useProjectStore((s) => s.project.assets);
  const runtime = useAssetRuntime((s) => s.items);
  const fields = useMemo(() => (clip.type === 'compound' ? compoundFields(clip) : null), [clip]);
  if (clip.type !== 'compound' || !fields) return null;
  const media = fields.media.filter((m) => m.type === 'shape' || isPicture(assets[m.assetId]));
  if (fields.texts.length + media.length === 0) return null;
  const texts = fields.texts.slice(0, MAX_ROWS);
  const shown = media.slice(0, MAX_ROWS);
  const hidden = fields.texts.length + media.length - texts.length - shown.length;
  return (
    <Section title={t('Texts and media')} id="compound-fields">
      <div className="cf" data-compound-fields>
        {texts.map((x) => (
          <textarea
            key={x.id}
            className="textarea cf__text"
            rows={Math.min(3, x.text.content.split('\n').length)}
            value={x.text.content}
            spellCheck={false}
            aria-label={x.name}
            placeholder={t('Type your text')}
            data-field={x.id}
            onFocus={() => reveal(clip, x)}
            onKeyDown={(e) => e.stopPropagation()}
            onChange={(e) => {
              const content = e.target.value;
              editClips(
                [clip.id],
                (c) => {
                  const inner = c.type === 'compound' ? c.sequence.clips[x.id] : undefined;
                  if (inner?.type === 'text') inner.text.content = content;
                },
                `inner-text:${x.id}`,
              );
            }}
          />
        ))}
        {shown.map((m) => {
          const asset = m.type === 'shape' ? undefined : assets[m.assetId];
          const thumb = asset && runtime[asset.id]?.thumb;
          return (
            <button key={m.id} type="button" className={`cf__media ${asset ? '' : 'is-empty'}`} data-field={m.id} onFocus={() => reveal(clip, m)} onClick={(e) => pickMedia(e.currentTarget, clip, m.id)}>
              <span className="cf__thumb">{thumb ? <img src={thumb} alt="" /> : asset ? <ImageIcon size={15} /> : <ImagePlus size={15} />}</span>
              <span className="cf__name truncate">{asset?.name ?? m.name}</span>
              <span className="cf__action">{asset ? t('Replace') : t('Choose…')}</span>
            </button>
          );
        })}
        {hidden > 0 && (
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => openCompound(clip.id)}>
            {t('{count, plural, one {# more inside} other {# more inside}}', { count: hidden })}
          </button>
        )}
      </div>
    </Section>
  );
}

const sections: InspectorSectionDef[] = [{ id: 'compound.fields', tab: 'edit', order: 1, placement: 'top', applies: (c) => c.type === 'compound', Component: FieldsSection }];
export default sections;
