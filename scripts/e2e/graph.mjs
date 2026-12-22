/**
 * Graph editor: opens over the tracks, draws the selected clip's keyframes, and is edited with a
 * real mouse and keyboard — handles, keyframes, easings, adding and deleting. The exported
 * picture must follow a drawn curve exactly like the preview.
 */
import path from 'node:path';

export default async function graph({ win, shot, run, sleep, outDir }) {
  const expect = (ok, label) => {
    if (!ok) throw new Error(`Expected: ${label}`);
    console.log(`  ✓ ${label}`);
  };
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  await win.waitForSelector('.home', { timeout: 20000 });
  const id = await run(async () => {
    const k = window.__kinora;
    await k.projectIO.newProject({ name: 'Graph', width: 1280, height: 720, fps: 30 });
    const [box] = k.actions.addShape('rect', { time: 0 });
    k.actions.editClips([box], (c) => {
      c.duration = 4;
      c.keyframes = {
        x: [
          { t: 0, v: -400, ease: 'linear' },
          { t: 2, v: 400, ease: 'easeInOut' },
          { t: 4, v: 0, ease: 'linear' },
        ],
      };
    });
    k.useUI.getState().select([box]);
    k.engine.seek(1);
    return box;
  });
  await win.waitForSelector('.timeline');
  const frames = (prop = 'x') => run(([i, p]) => window.__kinora.useProjectStore.getState().project.clips[i]?.keyframes?.[p] ?? [], [id, prop]);
  const undoSteps = () => run(() => window.__kinora.useProjectStore.getState().past.length);
  const centre = async (selector) => {
    const b = await win.locator(selector).boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const drag = async (selector, dx, dy) => {
    const p = await centre(selector);
    await win.mouse.move(p.x, p.y);
    await win.mouse.down();
    await win.mouse.move(p.x + dx / 2, p.y + dy / 2, { steps: 4 });
    await win.mouse.move(p.x + dx, p.y + dy, { steps: 4 });
    await win.mouse.up();
    await sleep(80);
  };

  console.log('\n— Open and close');
  await win.keyboard.press('Shift+F3');
  await win.waitForSelector('[data-graph]');
  expect((await win.locator('[data-keyframe]').count()) === 3, 'Shift+F3 opens the graph with the clip’s three keyframes');
  const body = await win.locator('.tl-main').boundingBox();
  const panel = await win.locator('[data-graph]').boundingBox();
  expect(near(body.width, panel.width, 1) && near(body.height, panel.height, 1), 'it covers the tracks');

  console.log('\n— Shape with handles');
  const click = async (selector) => {
    const p = await centre(selector);
    await win.mouse.click(p.x, p.y);
    await sleep(80);
  };
  await click('[data-keyframe="0"]');
  expect((await win.locator('[data-curve-handle]').count()) === 1, 'the first keyframe shows one handle');
  let steps = await undoSteps();
  await drag('[data-curve-handle="0-out"]', 60, 40);
  let x = await frames();
  expect(x[0].curve?.length === 4 && x[0].curve[1] < 0.25, `dragging the handle bends the line (${x[0].curve?.map((v) => v.toFixed(2))})`);
  expect(x[0].v === -400 && x[1].v === 400, 'the keyframes stay where they are');
  expect((await undoSteps()) === steps + 1, 'the drag is one undo step');

  console.log('\n— Move keyframes');
  steps = await undoSteps();
  await run(() => window.__kinora.useUI.getState().set({ snapping: false }));
  await drag('[data-keyframe="1"]', 50, 30);
  const moved = await frames();
  expect(moved[1].t > 2.02 && moved[1].v < 400, `dragging moves it in time and value (${moved[1].t.toFixed(2)} s, ${moved[1].v.toFixed(0)})`);
  expect(near(moved[1].t * 30, Math.round(moved[1].t * 30), 1e-6), 'it lands on a frame');
  await drag('[data-keyframe="1"]', 3000, 0);
  expect(near((await frames())[1].t, 4 - 1 / 30, 1e-6), 'it cannot pass the next keyframe');
  await win.keyboard.press('Control+z');
  await win.keyboard.press('Control+z');
  await sleep(80);
  expect((await undoSteps()) === steps && (await frames())[1].t === 2, 'Ctrl+Z takes both moves back');

  console.log('\n— Add and delete');
  const line = await win.locator('.graph__line').first().boundingBox();
  await win.mouse.dblclick(line.x + line.width * 0.6, line.y + 4);
  await sleep(80);
  x = await frames();
  expect(x.length === 4 && x[1].t > 0.9 && x[1].t < 1.5, `double-click adds a keyframe (${x[1]?.t.toFixed(2)} s)`);
  expect(x[0].curve && x[1].curve, 'both halves of the drawn line keep their shape');
  await win.keyboard.press('Delete');
  await sleep(80);
  expect((await frames()).length === 3 && (await run((i) => !!window.__kinora.useProjectStore.getState().project.clips[i], id)), 'Delete removes the keyframe, not the clip');
  await win.keyboard.press('Control+z');
  await win.keyboard.press('Control+z');
  await sleep(80);

  console.log('\n— Ready-made easings');
  await click('[data-keyframe="1"]');
  await win.click('[data-ease="hold"]');
  x = await frames();
  expect(x[1].ease === 'hold' && x[0].curve, 'an easing button changes only the selected keyframe');
  await win.locator('.graph__canvas svg').focus();
  await win.keyboard.press('F9');
  expect((await frames())[1].ease === 'easeInOut', 'F9 eases it');

  console.log('\n— Properties without keyframes');
  await win.click('[data-channel="opacity"] .graph__pick');
  expect((await win.locator('.graph__hint').count()) === 1, 'opacity explains how to add a keyframe');
  await win.click('[data-channel="opacity"] .kf__btn');
  expect((await frames('opacity')).length === 1 && (await frames('opacity'))[0].t === 1, '◆ adds one at the playhead');
  await win.keyboard.press('Control+z');
  await win.click('[data-channel="x"] .graph__pick');
  await shot('graph-01-editor');

  console.log('\n— Preview and export');
  const times = [0.5, 1, 1.5];
  const files = times.map((t) => path.join(outDir, `graph-${t}.png`));
  const spots = await run(
    async ({ times, files, id }) => {
      const k = window.__kinora;
      k.useUI.getState().select([]);
      const project = k.useProjectStore.getState().project;
      const middle = async (blob) => {
        const bmp = await createImageBitmap(blob);
        const c = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(bmp, 0, 0);
        const row = g.getImageData(0, Math.floor(bmp.height / 2), bmp.width, 1).data;
        let sum = 0;
        let n = 0;
        for (let i = 0; i < bmp.width; i++) if (row[i * 4] > 128) (sum += i), n++;
        return n ? ((sum / n + 0.5) / bmp.width - 0.5) * 1920 : null;
      };
      const out = [];
      for (let i = 0; i < times.length; i++) {
        k.engine.seek(times[i]);
        await new Promise((r) => setTimeout(r, 250));
        const preview = await middle(await k.engine.snapshot());
        k.engine.setSuspended(true);
        try {
          await k.exporter.exportProject(project, { container: 'png', videoCodec: 'avc', width: 1280, height: 720, fps: 30, quality: 'high', audio: false, start: times[i], end: times[i], hardware: 'no-preference', fastStart: false }, files[i], () => {}, new AbortController().signal);
        } finally {
          k.engine.setSuspended(false);
        }
        out.push({ preview, exported: await middle(await (await fetch(window.kinora.media.toUrl(files[i]))).blob()) });
      }
      void id;
      return out;
    },
    { times, files, id },
  );
  console.log(`  box centre — ${spots.map((s, i) => `${times[i]} s: ${s.preview?.toFixed(1)} / ${s.exported?.toFixed(1)}`).join(', ')}`);
  expect(spots.every((s) => s.preview !== null && near(s.preview, s.exported, 2)), 'the export follows the curve exactly like the preview');
  expect(spots[1].preview < -40, 'and the curve really bends the motion (a straight line would be at 0)');

  await run((i) => window.__kinora.useUI.getState().select([i]), id);
  await win.locator('.graph__canvas svg').focus();
  await win.keyboard.press('Escape');
  await win.keyboard.press('Escape');
  expect((await win.locator('[data-graph]').count()) === 0, 'Escape goes back to the tracks');
  await run(() => window.__kinora.useProjectStore.getState().markSaved(null));
}
