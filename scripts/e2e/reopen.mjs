/**
 * Coming back to a project in the same session, and media that moved: the list on Home and its
 * pictures, waveforms and frames on the timeline, the slip monitor, reversed clips and relinking.
 * Most of them read the same files, which are closed when another project opens.
 *
 *   npm run build && node scripts/e2e.mjs reopen
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

function expect(cond, message) {
  if (!cond) throw new Error(`expectation failed: ${message}`);
  console.log(`  ✓ ${message}`);
}

/** A steady tone, long enough that drawing its waveform takes a moment. */
function writeTone(file, seconds, rate = 48000) {
  const second = Buffer.alloc(rate * 2);
  for (let i = 0; i < rate; i++) second.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * 220) * 26000), i * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + second.length * seconds, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(second.length * seconds, 40);
  writeFileSync(file, Buffer.concat([header, ...Array(seconds).fill(second)]));
}

export default async function reopen({ win, run, shot, sleep, outDir }) {
  await win.waitForSelector('.home', { timeout: 20000 });
  const file = (name) => path.join(outDir, name);
  /** Attempts to read from a file that was already closed. */
  const stale = [];
  win.on('console', (m) => {
    if (/InputDisposedError|Input has been disposed/.test(m.text())) stale.push(m.text());
  });

  // What the page shows, read from its pixels.
  await run(() => {
    /** Share of the first clip's width with a wave (taller than a flat line) or a frame in it. */
    window.__drawn = (wave) => {
      const c = document.querySelector('.clip .clip__canvas');
      if (!c?.width) return 0;
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let filled = 0;
      for (let x = 0; x < c.width; x++) {
        let n = 0;
        for (let y = 0; y < c.height; y++) if (data[(y * c.width + x) * 4 + 3] > 40) n++;
        if (wave ? n > 6 : n > c.height * 0.45) filled++;
      }
      return filled / c.width;
    };
    /** Average colour, number of clearly different colours and the pixels (small) of a picture. */
    window.__look = (source) => {
      const g = new OffscreenCanvas(64, 36).getContext('2d');
      g.drawImage(source, 0, 0, 64, 36);
      const { data } = g.getImageData(0, 0, 64, 36);
      const mean = [0, 0, 0];
      const colours = new Set();
      for (let i = 0; i < data.length; i += 4) {
        for (let k = 0; k < 3; k++) mean[k] += (data[i + k] / data.length) * 4;
        colours.add(((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4));
      }
      return { mean, colours: colours.size, pixels: Array.from(data) };
    };
    window.__fit = async () => {
      window.dispatchEvent(new CustomEvent('kinora:timeline-fit'));
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    };
  });
  const until = async (read, ok, timeout = 10000) => {
    const t0 = Date.now();
    let v = await read();
    while (!ok(v) && Date.now() - t0 < timeout) {
      await sleep(200);
      v = await read();
    }
    return v;
  };
  const percent = (v) => `${Math.round(v * 100)}%`;

  const newProject = (name, media) =>
    run(
      async ({ name, media }) => {
        const k = window.__kinora;
        k.useProjectStore.getState().markSaved(null);
        k.useUI.getState().set({ screen: 'home' });
        await k.projectIO.newProject({ name, width: 640, height: 360, fps: 30 });
        if (!media) return null;
        const { assets } = await k.assets.importMediaFiles(await window.kinora.fs.stat([media]));
        k.actions.addAsset(assets[0], { time: 0 });
        return assets[0].id;
      },
      { name, media },
    );
  const save = (name) =>
    run(async (target) => {
      await window.__kinora.projectIO.saveProject(false, target);
      return (await window.kinora.app.getRecent()).some((r) => r.path === target);
    }, file(`${name}.kinora`));
  const openAgain = async (name) => {
    await run(() => {
      const k = window.__kinora;
      k.useProjectStore.getState().markSaved(k.useProjectStore.getState().filePath);
      k.useUI.getState().set({ screen: 'home' });
    });
    await win.locator('.recent-card', { hasText: name }).click();
    await win.waitForSelector('.clip .clip__canvas');
    await run(() => window.__fit());
  };
  /** Two different pictures: moving colours, and plain orange. */
  const render = (target, orange) =>
    run(
      async ({ target, orange }) => {
        const k = window.__kinora;
        if (!orange) k.actions.addGenerator('aurora', { time: 0 });
        else k.actions.addShape('rect', { time: 0 });
        k.useProjectStore.getState().update((p) => {
          if (orange) p.settings.background = '#ff7a00';
          for (const c of Object.values(p.clips)) c.duration = 5;
        });
        const settings = { container: 'mp4', videoCodec: 'avc', width: 640, height: 360, fps: 30, quality: 'high', audio: false, start: 0, end: 5 };
        k.engine.setSuspended(true);
        try {
          await k.exporter.exportProject(k.useProjectStore.getState().project, settings, target, () => {}, new AbortController().signal);
        } finally {
          k.engine.setSuspended(false);
        }
      },
      { target, orange },
    );

  console.log('\n— The list on Home');
  const tone = file('reopen-tone.wav');
  writeTone(tone, 600);
  await newProject('Long sound', tone);
  await win.waitForSelector('.clip .clip__canvas');
  expect(await save('Long sound'), 'a project is on the list as soon as it is saved (Kinora may close right after)');

  console.log('\n— A waveform that was still being drawn');
  const before = await run(async () => {
    await window.__fit();
    return window.__drawn(true);
  });
  await newProject('Something else');
  await openAgain('Long sound');
  const wave = await until(() => run(() => window.__drawn(true)), (v) => v > 0.98);
  expect(wave > 0.98, `the waveform is complete after coming back (${percent(wave)}; ${percent(before)} was drawn when the project was left)`);

  console.log('\n— Frames, the slip monitor and a reversed clip');
  const colours = file('reopen-colours.mp4');
  const orange = file('reopen-orange.mp4');
  await newProject('Fixtures');
  await render(colours, false);
  await newProject('Fixtures');
  await render(orange, true);
  await newProject('Coming back', colours);
  await run(() => window.__kinora.useProjectStore.getState().update((p) => Object.values(p.clips).forEach((c) => Object.assign(c, { trimIn: 1, duration: 3 }))));
  const slip = async () => {
    await run(() => window.__fit());
    await run(() => window.__kinora.useUI.getState().set({ tool: 'slip' }));
    const b = await win.locator('.clip').first().boundingBox();
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await win.mouse.move(x, y);
    await win.mouse.down();
    await win.mouse.move(x - 20, y, { steps: 4 });
    await win.mouse.move(x - 60, y, { steps: 6 });
    const read = () => run(() => [...document.querySelectorAll('[data-trim-monitor="slip"] .trim-monitor__frame')].map((c) => (c.width ? window.__look(c).colours : 0)));
    const seen = await until(read, (v) => v.length === 2 && v.every((n) => n > 8), 6000);
    await win.mouse.up();
    await run(() => window.__kinora.useUI.getState().set({ tool: 'select' }));
    return seen;
  };
  let panes = await slip();
  expect(panes.length === 2 && panes.every((n) => n > 8), `slipping shows the first and last frame (${panes.join(' and ')} colours)`);
  await save('Coming back');
  await openAgain('Coming back');
  const film = await until(() => run(() => window.__drawn(false)), (v) => v > 0.95);
  expect(film > 0.95, `the clip shows its frames after coming back (${percent(film)})`);
  panes = await slip();
  expect(panes.length === 2 && panes.every((n) => n > 8), `slipping still shows both frames (${panes.join(' and ')} colours)`);

  await run(() => window.__kinora.useProjectStore.getState().update((p) => Object.values(p.clips).forEach((c) => (c.reverse = true))));
  await save('Coming back');
  await openAgain('Coming back');
  const stage = async () => {
    const png = await win.locator('.stage__canvas').screenshot();
    return run(async (b64) => window.__look(await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())), png.toString('base64'));
  };
  /** The preview at two times of the reversed clip. */
  const twoFrames = async () => {
    const seen = [];
    for (const t of [0.3, 2.7]) {
      await run((t) => window.__kinora.engine.seek(t), t);
      await sleep(900);
      seen.push((await stage()).pixels);
    }
    return seen;
  };
  const apart = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
  const reversed = await twoFrames();
  const plays = apart(...reversed);
  expect(plays > 3, `a reversed clip shows its frames after coming back (${plays.toFixed(1)} apart at two times)`);
  /** Open a project while another one (or itself) is open in the editor. */
  const reload = async (name) => {
    await run((f) => window.__kinora.projectIO.openProject(f, { force: true }), file(`${name}.kinora`));
    await sleep(1200); // the preview keeps the old picture for a moment while the new one loads
  };
  await reload('Coming back');
  const again = await twoFrames();
  const off = Math.max(...again.map((f, i) => apart(f, reversed[i])));
  expect(off < 1, `and the same frames after opening the project again from the editor (${off.toFixed(1)} apart)`);

  console.log('\n— The picture on Home');
  const saveFile = file('Coming back.kinora');
  const picture = () => run(async (f) => (await window.kinora.app.getRecent()).find((r) => r.path === f)?.thumbnail ?? null, saveFile);
  const colourCount = (url) => run(async (u) => (u ? window.__look(await createImageBitmap(await (await fetch(u)).blob())).colours : 0), url);
  await save('Coming back');
  await sleep(1000);
  const made = await picture();
  expect((await colourCount(made)) > 8, 'saving makes a picture of the project');
  await openAgain('Coming back');
  await sleep(1500);
  expect((await picture()) === made, 'opening it from Home leaves that picture alone');
  await reload('Coming back');
  expect((await picture()) === made, 'and so does opening it from the editor');
  await run((f) => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 180;
    c.getContext('2d').fillRect(0, 0, c.width, c.height);
    return window.kinora.app.setRecentThumbnail(f, c.toDataURL('image/jpeg', 0.7));
  }, saveFile);
  const black = await colourCount(await picture());
  await openAgain('Coming back');
  const healed = await until(async () => colourCount(await picture()), (n) => n > 8);
  expect(black === 1 && healed > 8, `a black picture left by an older version is replaced (${black} → ${healed} colours)`);
  await run(async (f) => {
    const k = window.__kinora;
    k.useUI.getState().set({ screen: 'home' });
    await window.kinora.app.removeRecent(f);
    await k.projectIO.openProject(f);
  }, saveFile);
  const first = await until(async () => colourCount(await picture()), (n) => n > 8);
  expect(first > 8, `a project that is new on the list gets one once its media is there (${first} colours)`);

  console.log('\n— Media that moved');
  await newProject('Moved', colours);
  await save('Moved');
  await newProject('Something else');
  // The project as it is on a PC where the file is gone (and was never read in this session).
  const moved = file('Moved.kinora');
  const [assetId] = Object.keys((({ project, ...rest }) => project ?? rest)(JSON.parse(readFileSync(moved, 'utf8'))).assets);
  writeFileSync(moved, readFileSync(moved, 'utf8').replaceAll(assetId, 'moved-asset').replaceAll('reopen-colours.mp4', 'reopen-gone.mp4'));
  await openAgain('Moved');
  const status = () => run(() => window.__kinora.assets.useAssetRuntime.getState().items['moved-asset']?.status);
  expect((await until(status, (s) => s === 'missing')) === 'missing', 'a file that is gone is reported missing');
  await sleep(500);
  const relink = async (target) => {
    await run(async (f) => window.__kinora.assets.relinkAsset('moved-asset', (await window.kinora.fs.stat([f]))[0]), target);
    await run(() => window.__fit());
  };
  const strip = () => run(() => window.__look(document.querySelector('.clip .clip__canvas')).mean.map(Math.round));
  await relink(colours);
  const found = await until(() => run(() => window.__drawn(false)), (v) => v > 0.95);
  await shot('48-reopen-relinked');
  expect(found > 0.95, `relinked to its new place, the clip shows its frames (${percent(found)})`);
  const old = await strip();
  await relink(orange);
  const isOrange = ([r, g, b]) => r > 120 && r > g * 1.4 && b < 60;
  const replaced = await until(strip, isOrange);
  expect(!isOrange(old) && isOrange(replaced), `relinked to another video, it shows that one (${old.join(',')} → ${replaced.join(',')})`);

  expect(stale.length === 0, `nothing read from a file that was closed (${stale.length} times)`);
  for (const f of [tone, colours, orange]) rmSync(f, { force: true });
}
