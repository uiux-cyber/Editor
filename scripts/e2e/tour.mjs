/**
 * Screen tour: builds a realistic edit with the app itself (footage, titles, music, transitions,
 * a look) and photographs the main screens, for design reviews and the README.
 *
 *   node scripts/e2e.mjs tour                        → .e2e/tour-*.png
 *   KINORA_TOUR=light node scripts/e2e.mjs tour      light theme
 *   KINORA_TOUR_ONLY=editor node scripts/e2e.mjs tour   just the editor states
 *   KINORA_TOUR_ONLY=library node scripts/e2e.mjs tour  the library tabs (no footage)
 *   KINORA_TOUR_ONLY=home node scripts/e2e.mjs tour     the start screen, first run and with projects
 *   KINORA_TOUR_ONLY=curves node scripts/e2e.mjs tour   the curve editor
 *   KINORA_TOUR_ONLY=pro node scripts/e2e.mjs tour      workspaces, and a template as layers and as one clip
 *   KINORA_TOUR_ONLY=states node scripts/e2e.mjs tour   every clip type, track sizes, scopes, thumbnails
 *   KINORA_TOUR_SIZE=1100x680 node scripts/e2e.mjs tour  another window size
 */
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

/** Footage: sample pictures filmed with a slow camera move. */
const FOOTAGE = ['Alpine lake', 'City at dusk', 'Product hero', 'Dune walk', 'Coastline', 'Forest mist', 'Morning coffee'];

const TABS = ['templates', 'text', 'motion', 'stickers', 'transitions', 'effects', 'filters', 'audio', 'elements', 'tools'];

export default async function tour({ app, win, shot, run, sleep, outDir }) {
  const theme = process.env.KINORA_TOUR === 'light' ? 'light' : 'dark';
  const pre = process.env.KINORA_TOUR_NAME ?? (theme === 'light' ? 'tour-light' : 'tour');
  const only = process.env.KINORA_TOUR_ONLY ?? '';
  await win.waitForSelector('.home', { timeout: 20000 });
  const size = /^(\d+)x(\d+)$/.exec(process.env.KINORA_TOUR_SIZE ?? '');
  if (size) {
    await app.evaluate(({ BrowserWindow }, [w, h]) => {
      const [main] = BrowserWindow.getAllWindows();
      main.unmaximize();
      main.setSize(w, h);
    }, [Number(size[1]), Number(size[2])]);
    await sleep(500);
  }
  await run((t) => window.__kinora.workflow.theme.setTheme?.(t), theme);

  if (only === 'library') {
    await run(() => window.__kinora.projectIO.newProject({ name: 'Library', width: 1920, height: 1080, fps: 30 }));
    await win.waitForSelector('.timeline');
    for (const tab of TABS) {
      await win.click(`[data-tab="${tab}"]`);
      await sleep(tab === 'motion' ? 3500 : tab === 'templates' ? 2500 : 900);
      await shot(`${pre}-05-${tab}`);
    }
    await run(() => window.__kinora.useProjectStore.getState().markSaved(null));
    return;
  }
  if (only === 'pro') {
    // The workspace menu, and one template as layers and as one clip.
    const id = process.env.KINORA_TOUR_TEMPLATE ?? 'b-slideshow-grid-gallery';
    const setUp = (oneClip) =>
      run(
        async ({ dir, oneClip, id }) => {
          const k = window.__kinora;
          k.useProjectStore.getState().markSaved(null);
          await k.projectIO.newProject({ name: 'Summer film', width: 1920, height: 1080, fps: 30 });
          await k.samples.loadSamples?.();
          const files = [];
          for (const i of [0, 1, 2, 3]) {
            const blob = await new Promise((done) => k.samples.samplePicture(i).toBlob(done, 'image/png'));
            files.push(`${dir}\\${['Coast', 'Forest', 'City', 'Portrait'][i]}.png`);
            await window.kinora.fs.writeFile(files[i], new Uint8Array(await blob.arrayBuffer()));
          }
          await k.assets.importMediaFiles(await window.kinora.fs.stat(files));
          const def = k.templates.getTemplate(id);
          const ids = await k.templates.apply(k.templates.variationFor(def, 0), { time: 0, oneClip }).done;
          const st = k.useProjectStore.getState();
          const assets = Object.values(st.project.assets).filter((a) => a.source.type === 'file' && a.kind === 'image' && a.format !== 'motion');
          const clip = st.project.clips[ids[0]];
          const inner = oneClip ? Object.values(clip.sequence.clips) : ids.map((x) => st.project.clips[x]);
          inner.filter((c) => c?.shape?.slot).forEach((c, i) => (oneClip ? k.actions.setInnerMedia(clip.id, c.id, assets[i % assets.length]) : k.actions.fillSlotWith(c.id, assets[i % assets.length])));
          k.useUI.getState().set({ toasts: [] });
          k.engine.seek(2.6);
        },
        { dir: outDir, oneClip, id },
      );
    await win.waitForSelector('.home');
    await setUp(false);
    await win.waitForSelector('.timeline');
    await win.keyboard.press('Shift+Z');
    await sleep(1800);
    await shot(`${pre}-01-layers`);
    await setUp(true);
    await win.keyboard.press('Shift+Z');
    await sleep(1800);
    await shot(`${pre}-02-one-clip`);
    await win.click('[data-action="workspace"]');
    await sleep(300);
    await shot(`${pre}-03-workspaces`);
    await win.keyboard.press('Escape');
    await win.keyboard.press('Alt+2');
    await sleep(900);
    await shot(`${pre}-04-colour`);
    await win.keyboard.press('Alt+4');
    await sleep(600);
    await shot(`${pre}-05-sound`);
    await win.keyboard.press('Alt+5');
    await sleep(600);
    await shot(`${pre}-06-review`);
    await run(() => window.__kinora.useProjectStore.getState().markSaved(null));
    return;
  }
  if (only === 'curves') {
    await run(async () => {
      const k = window.__kinora;
      await k.projectIO.newProject({ name: 'Curves', width: 1920, height: 1080, fps: 30 });
      const [title] = k.actions.addText('basic-heading', { time: 0 });
      const [bg] = k.actions.addGenerator('aurora', { time: 0 });
      k.actions.editClips([title, bg], (c) => void (c.duration = 6));
      k.actions.editClips([title], (c) => {
        c.keyframes = {
          x: [{ t: 0, v: -620, ease: 'easeOutBack' }, { t: 1.4, v: 0, ease: 'easeInOut', curve: [0.2, 0.05, 0.3, 1] }, { t: 3.6, v: 260, ease: 'easeInCubic' }, { t: 5.4, v: -380, ease: 'linear' }],
          scaleX: [{ t: 0.4, v: 0.6, ease: 'easeInOut' }, { t: 3, v: 1.2, ease: 'linear' }],
          scaleY: [{ t: 0.4, v: 0.6, ease: 'easeInOut' }, { t: 3, v: 1.2, ease: 'linear' }],
          opacity: [{ t: 0, v: 0, ease: 'easeInOut' }, { t: 0.8, v: 1, ease: 'linear' }],
        };
      });
      k.useUI.getState().select([title]);
      k.engine.seek(2.3);
    });
    await win.waitForSelector('.timeline');
    await win.click('[data-graph-toggle]');
    await win.waitForSelector('[data-graph]');
    await sleep(500);
    const key = await win.locator('[data-keyframe="1"]').boundingBox();
    await win.mouse.click(key.x + key.width / 2, key.y + key.height / 2);
    await sleep(700);
    await shot(`${pre}-01-curves`);
    await win.click('.graph__bar button >> nth=-2');
    await win.click('[data-channel="scaleX"] .graph__pick');
    await sleep(400);
    await shot(`${pre}-02-scale-speed`);
    await win.click('[data-channel="rotation"] .graph__pick');
    await sleep(300);
    await shot(`${pre}-03-empty-channel`);
    await win.click('.graph__side header button');
    await run(() => window.__kinora.useProjectStore.getState().markSaved(null));
    return;
  }
  if (only === 'home') {
    await sleep(2500);
    await shot(`${pre}-01-home-first`);
    // Six saved projects and one that was never saved.
    const folder = path.join(outDir, 'tour-projects');
    mkdirSync(folder, { recursive: true });
    await run(async (dir) => {
      const k = window.__kinora;
      const list = [['Autumn campaign', 1920, 1080], ['Launch teaser', 1080, 1920], ['Café reel', 1080, 1920], ['Skyline timelapse', 2560, 1080], ['Serum product film', 1920, 1080], ['Coast drone cut', 1080, 1080], ['Morning mist', 1920, 1080]];
      for (const [i, [name, width, height]] of list.entries()) {
        await k.projectIO.newProject({ name, width, height, fps: 30 });
        const src = k.samples.samplePicture([3, 5, 6, 1, 2, 4, 0][i]);
        const blob = await new Promise((done) => src.toBlob(done, 'image/png'));
        const file = `${dir}\\${name}.png`;
        await window.kinora.fs.writeFile(file, new Uint8Array(await blob.arrayBuffer()));
        await k.assets.importMediaFiles(await window.kinora.fs.stat([file]));
        const a = Object.values(k.useProjectStore.getState().project.assets)[0];
        const [id] = k.actions.addAsset(a, { time: 0 });
        const cover = Math.max(width, height) / Math.min(width, height);
        k.actions.editClips([id], (c) => void ((c.duration = 8 + i * 7), (c.transform.scaleX = c.transform.scaleY = cover)));
        k.engine.seek(1);
        await new Promise((done) => setTimeout(done, 500));
        if (i < 6) await k.projectIO.saveProject(false, `${dir}\\${name}.kinora`);
        else {
          const p = k.useProjectStore.getState().project;
          await window.kinora.autosave.write(p.id, p.name, null, JSON.stringify(p));
        }
        k.useProjectStore.getState().markSaved(null);
      }
      k.useUI.getState().set({ screen: 'home', toasts: [] });
    }, folder);
    await win.waitForSelector('.home');
    await sleep(2500);
    await shot(`${pre}-02-home`);
    return;
  }

  const dir = path.join(outDir, 'tour-footage');
  mkdirSync(dir, { recursive: true });
  const files = FOOTAGE.map((name, i) => ({ file: path.join(dir, `${name}.mp4`), still: path.join(dir, `${name}.png`), i }));
  await run(
    async (list) => {
      const k = window.__kinora;
      for (const { file, still, i } of list) {
        const src = k.samples.samplePicture(i);
        const c = document.createElement('canvas');
        c.width = 1600;
        c.height = 900;
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(src, 0, src.height * 0.16, src.width, (src.width * 9) / 16, 0, 0, 1600, 900);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        await window.kinora.fs.writeFile(still, new Uint8Array(await blob.arrayBuffer()));
        await k.projectIO.newProject({ name: 'Footage', width: 1280, height: 720, fps: 30 });
        await k.assets.importMediaFiles(await window.kinora.fs.stat([still]));
        const a = Object.values(k.useProjectStore.getState().project.assets)[0];
        const [id] = k.actions.addAsset(a, { time: 0 });
        k.actions.editClips([id], (clip) => {
          clip.duration = 7;
          const from = i % 2 ? 1.14 : 1.02;
          const to = i % 2 ? 1.02 : 1.14;
          const kf = [{ t: 0, v: from, ease: 'linear' }, { t: 7, v: to, ease: 'linear' }];
          clip.keyframes = { scaleX: kf, scaleY: kf.map((f) => ({ ...f })) };
        });
        const base = { videoCodec: 'avc', width: 1280, height: 720, fps: 30, quality: 'high', audio: false, start: 0, end: 7, hardware: 'no-preference', fastStart: false, container: 'mp4' };
        await k.exporter.exportProject(k.useProjectStore.getState().project, base, file, () => {}, new AbortController().signal);
        k.useProjectStore.getState().markSaved(null);
      }
      k.useUI.getState().set({ screen: 'home' });
    },
    files.filter((f) => !existsSync(f.file)),
  );
  if (!only) {
    await sleep(2500);
    await shot(`${pre}-01-home`);
  }

  // The edit: five shots on Main, a title and a lower third, a grade, music and a sound effect.
  await run(async (paths) => {
    const k = window.__kinora;
    await k.projectIO.newProject({ name: 'Autumn campaign', width: 1920, height: 1080, fps: 30 });
    await k.assets.importMediaFiles(await window.kinora.fs.stat(paths));
    const assets = Object.values(k.useProjectStore.getState().project.assets);
    const by = (n) => assets.find((a) => a.name.startsWith(n));
    const ids = [];
    let t = 0;
    for (const [name, len] of [['Coastline', 5], ['Dune walk', 4], ['Alpine lake', 6], ['Product hero', 4], ['City at dusk', 7]]) {
      const [id] = k.actions.addAsset(by(name), { time: t });
      k.actions.editClips([id], (c) => void ((c.duration = len), (c.trimIn = 0.5)));
      ids.push(id);
      t += len;
    }
    const clips = () => k.useProjectStore.getState().project.clips;
    const seq = ids.map((id) => clips()[id]).filter(Boolean).sort((a, b) => a.start - b.start);
    k.actions.addTransition('blur-dissolve', seq[1]?.id, seq[2]?.id);
    k.actions.addTransition('film-dissolve', seq[3]?.id, seq[4]?.id);
    const place = (id, patch) => k.actions.editClips([id], (c) => Object.assign(c, patch));
    const [title] = k.actions.addText(null, { time: 0.8 });
    place(title, { duration: 4.6 });
    k.actions.editClips([title], (c) => {
      c.text.content = 'Autumn, slowly';
      c.text.fontFamily = 'Playfair Display';
      c.text.fontWeight = 500;
      c.text.fontSize = 168;
      c.anim = { in: { id: 'blur-in', duration: 0.8 }, out: { id: 'fade-out', duration: 0.5 } };
    });
    const [credit] = k.actions.addText(null, { time: 10 });
    place(credit, { duration: 4 });
    k.actions.editClips([credit], (c) => {
      c.text.content = 'Shot in the Highlands';
      c.text.fontSize = 60;
      c.transform.y = 330;
    });
    const [adj] = k.actions.addAdjustment({ time: 15 }, { filterId: 'teal-orange' });
    if (adj) place(adj, { duration: 9 });
    await k.actions.addSound('music-cinematic-pad', { time: 0 });
    await k.actions.addSound('whoosh-soft', { time: 14.6 });
    k.useUI.getState().set({ selection: [], toasts: [] });
    k.engine.seek(2.6);
  }, files.map((f) => f.file));
  await win.waitForSelector('.timeline');
  await win.click('[data-tab="media"]');
  await sleep(2200);
  // The music ends with the picture.
  await run(() => {
    const k = window.__kinora;
    const music = Object.values(k.useProjectStore.getState().project.clips).filter((c) => c.type === 'audio').sort((a, b) => b.duration - a.duration)[0];
    if (music) k.actions.editClips([music.id], (c) => void ((c.duration = 26), (c.fadeOut = 2)));
  });
  const fit = () => run(() => void window.__kinora.workflow.commands.runCommand?.('timeline.fit'));
  await fit();
  await sleep(700);
  await shot(`${pre}-02-editor`);

  const select = (type) =>
    run((ty) => {
      const k = window.__kinora;
      const c = Object.values(k.useProjectStore.getState().project.clips).filter((x) => x.type === ty).sort((a, b) => a.start - b.start)[0];
      k.useUI.getState().set({ selection: c ? [c.id] : [], toasts: [] });
      if (c) k.engine.seek(c.start + Math.min(1.8, c.duration / 2));
    }, type);
  await select('text');
  await sleep(700);
  await shot(`${pre}-03-text`);
  await select('video');
  await sleep(700);
  await shot(`${pre}-04-video`);
  // Playing: the level meters move.
  await run(() => {
    window.__kinora.engine.seek(14.4);
    window.__kinora.engine.play();
  });
  await sleep(1300);
  await shot(`${pre}-04-playing`);
  await run(() => window.__kinora.engine.pause());
  if (only === 'states') {
    // Every kind of clip, side by side.
    await run(async (still) => {
      const k = window.__kinora;
      k.useProjectStore.getState().markSaved(null); // no "Save changes?" prompt
      await k.projectIO.newProject({ name: 'Clip types', width: 1920, height: 1080, fps: 30 });
      await k.assets.importMediaFiles(await window.kinora.fs.stat([still]));
      const a = Object.values(k.useProjectStore.getState().project.assets)[0];
      k.actions.addAsset(a, { time: 0 });
      k.actions.addGenerator('aurora', { time: 5 });
      const pair = [...k.actions.addShape('star', { time: 10 }), ...k.actions.addShape('ellipse', { time: 12 })];
      k.actions.addSticker('pulse-heart', { time: 0 });
      k.actions.addShape('rect', { time: 6 });
      await k.motion.addMotionPresetById(k.motion.presets[0].id, { time: 12 });
      await k.actions.addSound('music-cinematic-pad', { time: 0 });
      k.useUI.getState().set({ selection: pair });
      const made = k.time.createCompoundFromSelection();
      const caption = (id, start, content) => ({ id, start, content });
      const lines = [caption('cap-a', 0.4, 'Every line of speech'), caption('cap-b', 4.2, 'becomes a caption clip')];
      const [t] = k.actions.addText(null, { time: 0.4 });
      k.useProjectStore.getState().update((p) => {
        const base = JSON.parse(JSON.stringify(p.clips[t]));
        p.tracks.push({ id: 'cap', kind: 'visual', name: 'Captions', role: 'captions', muted: false, hidden: false, locked: false });
        for (const l of lines) p.clips[l.id] = { ...base, id: l.id, trackId: 'cap', start: l.start, duration: 3.2, text: { ...base.text, content: l.content } };
        delete p.clips[t];
      });
      k.useUI.getState().set({ selection: made ? [made] : [], toasts: [] });
      k.engine.seek(6.4);
    }, files[0].still);
    await fit();
    await sleep(1800);
    await shot(`${pre}-10-types`);
    await run(() => window.__kinora.workflow.commands.runCommand('view.trackSize.small'));
    await win.click('[data-action="toggle-scopes"]');
    await sleep(900);
    await shot(`${pre}-11-small-scopes`);
    await win.click('[data-action="toggle-scopes"]');
    await run(() => window.__kinora.workflow.commands.runCommand('view.trackSize.large'));
    await sleep(700);
    await shot(`${pre}-12-large`);
    await run(() => window.__kinora.workflow.commands.runCommand('view.trackSize.medium'));
    await win.click('[data-action="thumbnail"]');
    await sleep(2200);
    await shot(`${pre}-13-thumbnail`);
  } else if (only !== 'editor') {
    for (const tab of TABS) {
      await win.click(`[data-tab="${tab}"]`);
      await sleep(tab === 'motion' || tab === 'templates' ? 3000 : 1000);
      await shot(`${pre}-05-${tab}`);
    }
    await win.click('[data-tab="media"]');
    await run(() => window.__kinora.useUI.getState().openModal('export'));
    await sleep(1200);
    await shot(`${pre}-06-export`);
    await win.keyboard.press('Escape');
    await win.click('[data-action="settings"]');
    await sleep(700);
    await shot(`${pre}-07-settings`);
    await win.keyboard.press('Escape');
    await win.click('[data-action="palette"]');
    await sleep(500);
    await shot(`${pre}-08-palette`);
    await win.keyboard.press('Escape');
    await win.click('[data-menu="Edit"]');
    await sleep(300);
    await shot(`${pre}-09-menu`);
    await win.keyboard.press('Escape');
  }
  await run(() => window.__kinora.useProjectStore.getState().markSaved(null));
}
