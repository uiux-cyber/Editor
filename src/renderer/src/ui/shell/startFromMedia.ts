/** Start a project from footage: its size and frame rate become the project's. */

import { formatFromFootage } from '@/core/project';
import { api } from '@/platform/api';
import { updateProject } from '@/store/project';
import type { FileInfo } from '@shared/ipc';
import { addAsset } from '../actions';
import { importFiles } from '../library/MediaTab';
import { newProject } from '../projectIO';
import { getSetting } from '../settings/store';

export async function startFromMedia(files: FileInfo[]): Promise<void> {
  if (files.length === 0) return;
  const fps = await getSetting<number>('general.defaultFps', 30);
  if (!(await newProject({ width: 1920, height: 1080, fps }))) return;
  const assets = await importFiles(files);
  // Videos decide before pictures; sound alone keeps the default format.
  const lead = assets.find((a) => a.kind === 'video') ?? assets.find((a) => a.kind === 'image');
  const format = lead && formatFromFootage(lead);
  if (format) {
    updateProject((p) => {
      p.settings.width = format.width;
      p.settings.height = format.height;
      if (lead.kind === 'video' && format.fps) p.settings.fps = format.fps;
    }, { label: 'Match the footage' });
  }
  // Pictures one after another (the default placement), sound from the start.
  for (const asset of assets) addAsset(asset, asset.kind === 'audio' ? { time: 0 } : {});
}

export async function startFromMediaDialog(): Promise<void> {
  await startFromMedia(await api.dialog.openMedia());
}
