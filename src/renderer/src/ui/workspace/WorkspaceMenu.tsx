import { ChevronDown, LayoutPanelLeft, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useUI } from '@/store/ui';
import { shortcutText } from '../commands/keymapStore';
import { Field } from '../common/controls';
import { Modal, openMenuBelow, type MenuItem } from '../common/overlays';
import { tMaybe, useT } from '../i18n';
import { BUILTIN, activeWorkspace, applyWorkspace, deleteWorkspace, isRearranged, saveWorkspace, updateWorkspace, useWorkspace } from './store';

const nameOf = (w: { id: string; name: string }): string => (BUILTIN.some((b) => b.id === w.id) ? tMaybe(w.name) : w.name);

/** Title bar: the workspace in use; its menu switches, saves and resets them. */
export function WorkspaceMenu(): ReactNode {
  const t = useT();
  const { active, custom } = useWorkspace();
  const current = activeWorkspace();
  const mine = custom.some((w) => w.id === active);

  const items = (): MenuItem[] => {
    const moved = isRearranged();
    const row = (w: (typeof BUILTIN)[number]): MenuItem => {
      return { label: nameOf(w), checked: w.id === active, checkable: true, shortcut: shortcutText(`view.workspace.${w.id}`) || undefined, run: () => applyWorkspace(w.id) };
    };
    return [
      { type: 'label', label: t('Workspace') },
      ...BUILTIN.map(row),
      ...(custom.length ? [{ type: 'separator' } as const, { type: 'label', label: t('My workspaces') } as const, ...custom.map(row)] : []),
      { type: 'separator' },
      { label: t('Reset “{name}”', { name: nameOf(current) }), icon: <RotateCcw size={14} />, disabled: !moved, run: () => applyWorkspace(current.id) },
      ...(mine ? [{ label: t('Save changes to “{name}”', { name: current.name }), icon: <Save size={14} />, disabled: !moved, run: () => updateWorkspace(current.id) }] : []),
      { label: t('Save as new workspace…'), icon: <Plus size={14} />, run: () => useUI.getState().openModal('workspace') },
      ...(mine ? [{ label: t('Delete “{name}”', { name: current.name }), icon: <Trash2 size={14} />, danger: true, run: () => deleteWorkspace(current.id) }] : []),
    ];
  };

  return (
    <button type="button" className="titlebar__workspace" data-action="workspace" aria-haspopup="menu" title={t('Workspace: {name}', { name: nameOf(current) })} onClick={(e) => openMenuBelow(e.currentTarget, items(), { minWidth: 220, focusFirst: e.detail === 0 })}>
      <LayoutPanelLeft size={14} aria-hidden="true" />
      <span className="truncate">{nameOf(current)}</span>
      <ChevronDown size={13} aria-hidden="true" />
    </button>
  );
}

export function SaveWorkspaceDialog({ onClose }: { onClose: () => void }): ReactNode {
  const t = useT();
  const [name, setName] = useState('');
  const save = (): void => {
    if (!name.trim()) return;
    saveWorkspace(name);
    onClose();
  };
  return (
    <Modal
      title={t('Save workspace')}
      subtitle={t('Keeps the panels you have open and their sizes.')}
      onClose={onClose}
      width={420}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button type="button" className="btn btn--outline" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button type="button" className="btn btn--primary" disabled={!name.trim()} onClick={save}>
            {t('Save')}
          </button>
        </>
      }
    >
      <Field label={t('Name')} labelWidth={72}>
        <input autoFocus className="input" aria-label={t('Name')} value={name} maxLength={40} spellCheck={false} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => (e.key === 'Enter' ? save() : e.stopPropagation())} />
      </Field>
    </Modal>
  );
}
