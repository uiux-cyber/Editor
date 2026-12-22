/** Templates added as one clip: same picture and sound as the layers, filled in from the inspector. */
import path from 'node:path';

export default async function oneClip({ win, outDir, shot, run, sleep }) {
  const expect = (ok, label) => {
    if (!ok) throw new Error(`Expected: ${label}`);
    console.log(`  ✓ ${label}`);
  };
  const state = () =>
    run(() => {
      const s = window.__kinora.useProjectStore.getState();
      const clips = Object.values(s.project.clips);
      return { clips: clips.map((c) => ({ id: c.id, type: c.type, name: c.name, start: c.start, duration: c.duration, inner: c.type === 'compound' ? Object.values(c.sequence.clips).map((i) => ({ id: i.id, type: i.type, name: i.name, slot: !!i.shape?.slot, text: i.text?.content, assetId: i.assetId })) : null })), past: s.past.length, tracks: s.project.tracks.length };
    });
  const newProject = () =>
    run(async () => {
      const k = window.__kinora;
      k.useProjectStore.getState().markSaved(null);
      await k.projectIO.newProject({ name: 'One clip', width: 1280, height: 720, fps: 30 });
    });
  await win.waitForSelector('.home', { timeout: 20000 });
  await newProject();
  // Two photos in the media bin.
  await run(async (dir) => {
    for (const [i, name] of ['coast', 'forest'].entries()) {
      const src = window.__kinora.samples.samplePicture(i);
      const blob = await new Promise((r) => src.toBlob(r, 'image/png'));
      await window.kinora.fs.writeFile(`${dir}\\one-clip-${name}.png`, new Uint8Array(await blob.arrayBuffer()));
      await window.__kinora.assets.importMediaFiles(await window.kinora.fs.stat([`${dir}\\one-clip-${name}.png`]));
    }
  }, path.resolve(outDir));

  console.log('\n— Same result as the layers');
  const compare = await run(async () => {
    const k = window.__kinora;
    const frame = async (oneClip, id, variant) => {
      const p0 = k.useProjectStore.getState().project;
      const before = new Set(Object.keys(p0.clips));
      const ids = await k.templates.apply(k.templates.variationFor(k.templates.getTemplate(id), variant), { time: 0, oneClip }).done;
      const st = k.useProjectStore.getState();
      const fresh = Object.values(st.project.clips).filter((c) => !before.has(c.id));
      const all = fresh.flatMap((c) => (c.type === 'compound' ? Object.values(c.sequence.clips) : [c]));
      const out = { ids: ids.length, clips: fresh.length, layers: all.length, sounds: all.filter((c) => c.type === 'audio').length, tracks: st.project.tracks.length, pictures: [] };
      for (const t of [1, 2.5]) {
        k.engine.seek(t);
        await new Promise((r) => setTimeout(r, 900));
        const c = document.createElement('canvas');
        c.width = 160;
        c.height = 90;
        const g = c.getContext('2d');
        g.drawImage(await createImageBitmap(await k.engine.snapshot()), 0, 0, 160, 90);
        out.pictures.push([...g.getImageData(0, 0, 160, 90).data]);
      }
      st.undo();
      out.afterUndo = Object.keys(k.useProjectStore.getState().project.clips).length - before.size;
      return out;
    };
    const res = [];
    for (const [id, v] of [['reel-ideas', 2], [k.templates.list().find((t) => t.music && t.category === 'promo')?.id ?? k.templates.list().find((t) => t.music).id, 0]]) {
      const a = await frame(false, id, v);
      const b = await frame(true, id, v);
      const diff = a.pictures.map((pa, i) => pa.reduce((s, x, j) => s + Math.abs(x - b.pictures[i][j]), 0) / pa.length);
      const detail = a.pictures.map((pa) => new Set(pa).size);
      delete a.pictures;
      delete b.pictures;
      res.push({ id, a, b, diff, detail });
    }
    return res;
  });
  for (const r of compare) {
    console.log(`  ${r.id}: ${r.a.layers} layers on ${r.a.tracks} tracks → ${r.b.clips} clip on ${r.b.tracks} tracks; picture difference ${r.diff.map((d) => d.toFixed(2)).join(' / ')} of 255`);
    expect(r.b.clips === 1 && r.b.ids === 1 && r.b.layers === r.a.layers && r.b.sounds === r.a.sounds, `${r.id}: one clip holding every layer and sound (${r.b.sounds} sound)`);
    expect(r.detail.every((n) => n > 8) && r.diff.every((d) => d < 1), `${r.id}: it looks the same as the layers`);
    expect(r.b.afterUndo === 0, `${r.id}: one undo removes it`);
  }

  console.log('\n— Over footage');
  const over = await run(async () => {
    const k = window.__kinora;
    const store = k.useProjectStore;
    const photo = Object.values(store.getState().project.assets).find((a) => a.name.includes('coast'));
    k.actions.addAsset(photo, { time: 0 });
    k.actions.editClips(Object.keys(store.getState().project.clips), (c) => void ((c.duration = 12), (c.transform.scaleX = c.transform.scaleY = 2)));
    const base = store.getState().project;
    const frames = async () => {
      const out = [];
      for (const t of [0.35, 2.5]) {
        k.engine.seek(t);
        await new Promise((r) => setTimeout(r, 500));
        const c = new OffscreenCanvas(160, 90).getContext('2d');
        c.drawImage(await createImageBitmap(await k.engine.snapshot()), 0, 0, 160, 90);
        out.push(c.getImageData(0, 0, 160, 90).data);
      }
      return out;
    };
    const bare = await frames();
    const diff = (a, b) => Math.max(...a.map((pa, i) => pa.reduce((s, x, j) => s + Math.abs(x - b[i][j]), 0) / pa.length));
    // Every library template that is not laid out for thumbnails: which ones need the footage below?
    const kept = [];
    let folded = 0;
    let made = 0;
    const picks = {};
    const library = k.templates.list().filter((d) => d.category !== 'thumbnail').map((d) => k.templates.variationFor(d, 0));
    // …and a sample of the generated ones.
    const feed = [];
    for (let page = 1; feed.length < 80 && page < 30; page++) feed.push(...k.templates.page({ aspect: '16:9', category: 'all', search: '', brand: false }, page).filter((v) => v.templateId.startsWith('gen-') && !feed.some((f) => f.key === v.key)));
    for (const v of [...library, ...feed]) {
      const def = k.templates.getTemplate(v.templateId);
      if (def.category === 'thumbnail') continue;
      if (v.templateId.startsWith('gen-')) made++;
      const { ids } = k.templates.apply(v, { time: 0, oneClip: true });
      const p = store.getState().project;
      const c = p.clips[ids[0]];
      if (c.type === 'compound') {
        folded++;
        const inner = Object.values(c.sequence.clips);
        if (inner.some((x) => x.type === 'adjustment' || (x.blendMode && x.blendMode !== 'normal'))) picks.graded ??= v;
        else if (!def.music && def.category === 'lower-third') picks.overlay ??= v;
      } else kept.push(def.id);
      store.getState().commit?.();
      while (store.getState().project !== base && store.getState().past.length) store.getState().undo();
    }
    const res = [];
    for (const [kind, v] of Object.entries(picks)) {
      const shots = [];
      for (const oneClip of [false, true]) {
        await k.templates.apply(v, { time: 0, oneClip }).done;
        shots.push(await frames());
        store.getState().undo();
      }
      res.push({ kind, id: v.templateId, changed: diff(bare, shots[0]), diff: diff(shots[0], shots[1]) });
    }
    // A look of one's own: an adjustment layer over the footage has to stay a layer.
    return { folded, made, kept, res, clean: store.getState().project.clips && Object.keys(store.getState().project.clips).length === Object.keys(base.clips).length };
  });
  console.log(`  ${over.folded} templates (${over.made} generated ones tried) fold into one clip; ${over.kept.length} kept as layers: ${over.kept.slice(0, 12).join(', ') || 'none'}`);
  for (const r of over.res) {
    console.log(`  ${r.kind} (${r.id}): changes the frame by ${r.changed.toFixed(2)}, one clip differs from the layers by ${r.diff.toFixed(2)} of 255`);
    expect(r.changed > 0.5 && r.diff < 1, `${r.kind}: over a photo, one clip looks the same as the layers`);
  }
  expect(over.res.length === 2 && over.clean, 'an overlay and a graded template were compared');

  console.log('\n— The switch in the Templates tab');
  await newProject();
  await win.click('[data-tab="templates"]');
  await win.waitForSelector('.tile--template');
  await win.click('[data-testid="one-clip"]');
  expect((await win.getAttribute('[data-testid="one-clip"]', 'aria-pressed')) === 'true', 'it switches on');
  // A template with photo placeholders.
  const slotted = await run(() => {
    const k = window.__kinora;
    const def = k.templates.list().filter((t) => t.category !== 'thumbnail').find((t) => {
      const v = k.templates.variationFor(t, 0);
      const { ids } = k.templates.apply(v, { time: 0, oneClip: false });
      const p = k.useProjectStore.getState().project;
      const n = ids.filter((i) => p.clips[i]?.shape?.slot).length;
      const texts = ids.filter((i) => p.clips[i]?.type === 'text').length;
      return n >= 2 && texts >= 2 && !t.music;
    });
    return def?.name ?? null;
  });
  await newProject();
  await run(async (dir) => window.__kinora.assets.importMediaFiles(await window.kinora.fs.stat([`${dir}\\one-clip-coast.png`, `${dir}\\one-clip-forest.png`])), path.resolve(outDir));
  expect(!!slotted, `a template with photos and texts exists (${slotted})`);
  await win.locator('.lib__search input').fill(slotted);
  await sleep(900);
  const before = await state();
  expect(before.clips.length === 0, 'music still being made for the last project stays out of the new one');
  await win.locator('.tile--template').first().click();
  await sleep(900);
  let s = await state();
  const clip = s.clips.find((c) => c.type === 'compound');
  expect(s.clips.length === 1 && clip && s.past === before.past + 1, `clicking a template adds one clip, "${clip?.name}", as one undo step (${s.clips.length} clip, ${s.past - before.past} step)`);
  expect(clip.start === 0 && Math.abs(clip.duration - 6) < 0.05, `it starts at the playhead and lasts as long as the template (${clip.duration.toFixed(2)} s)`);
  const slots = clip.inner.filter((i) => i.slot);
  const fields = win.locator('[data-compound-fields]');
  expect(await fields.isVisible(), 'the inspector lists its texts and media');
  await shot('one-clip-01-fields');

  console.log('\n— Filling it in');
  const box = fields.locator('textarea').first();
  await box.fill('Weekend by the sea');
  s = await state();
  expect(s.clips[0].inner.some((i) => i.text === 'Weekend by the sea'), 'typing changes the text inside');
  // Drop a photo on the second placeholder in the preview: the one under the pointer is filled.
  await win.click('[data-tab="media"]');
  await run(() => window.__kinora.engine.seek(2.5));
  const drag = async (name, x, y) => {
    const from = await win.locator('.media-tile', { hasText: name }).first().boundingBox();
    await win.mouse.move(from.x + 30, from.y + 30);
    await win.mouse.down();
    await win.mouse.move(x, y, { steps: 12 });
    await win.mouse.up();
    await sleep(400);
  };
  const target = await run((innerId) => {
    const p = window.__kinora.useProjectStore.getState().project;
    const c = Object.values(p.clips)[0].sequence.clips[innerId];
    return { x: c.transform.x, y: c.transform.y };
  }, slots[1].id);
  const stage = await win.locator('.stage__canvas').boundingBox();
  await drag('forest', stage.x + stage.width / 2 + (target.x * stage.height) / 1080, stage.y + stage.height / 2 + (target.y * stage.height) / 1080);
  s = await state();
  const open = s.clips[0].inner.filter((i) => i.slot).map((i) => i.id);
  expect(s.clips.length === 1 && open.includes(slots[0].id) && !open.includes(slots[1].id), 'a photo dropped in the preview fills the placeholder under the pointer');
  // On the timeline it goes to the next empty one.
  const bar = await win.locator('.clip--compound').boundingBox();
  await drag('coast', bar.x + 60, bar.y + bar.height / 2);
  s = await state();
  expect(s.clips.length === 1 && s.clips[0].inner.filter((i) => i.slot).length === slots.length - 2, 'a photo dropped on the clip fills the next one');
  await run(() => window.__kinora.useProjectStore.getState().undo());
  await win.locator('.clip--compound').click({ position: { x: 60, y: 30 } });
  await fields.locator('.cf__media.is-empty').first().click();
  await win.locator('.menu__item', { hasText: 'coast' }).click();
  await sleep(300);
  s = await state();
  expect(s.clips.length === 1 && s.clips[0].inner.filter((i) => i.slot).length === slots.length - 2, 'choosing a photo fills a placeholder');
  const filled = fields.locator('.cf__media:not(.is-empty)', { hasText: 'coast' }).first();
  await filled.click();
  await win.locator('.menu__item', { hasText: 'forest' }).click();
  await sleep(500);
  expect((await fields.locator('.cf__media', { hasText: 'coast' }).count()) === 0, 'a placed photo can be swapped');
  await shot('one-clip-02-filled');

  console.log('\n— Back to My templates');
  await win.locator('.clip--compound').click({ position: { x: 60, y: 30 } });
  await run(() => window.__kinora.workflow.commands.runCommand('templates.saveSelection'));
  await win.locator('.modal input').first().fill('My speaker');
  await win.locator('.modal__foot .btn--primary').click();
  await win.waitForSelector('.modal', { state: 'detached' });
  await win.click('[data-tab="templates"]');
  await win.locator('.lib__search input').fill('');
  await win.waitForSelector('.tile--mine');
  await win.click('[data-testid="one-clip"]');
  const had = new Set((await state()).clips.map((c) => c.id));
  await win.locator('.tile--mine').first().click();
  await sleep(700);
  const layers = (await state()).clips.filter((c) => !had.has(c.id));
  const texts = await run((ids) => ids.map((id) => window.__kinora.useProjectStore.getState().project.clips[id]?.text?.content).filter(Boolean), layers.map((c) => c.id));
  expect(layers.length === clip.inner.length && texts.includes('Weekend by the sea'), `a filled-in template can be saved and used again, as layers when the switch is off (${layers.length} layers)`);
  await run(() => window.__kinora.useProjectStore.getState().markSaved(null));
}
