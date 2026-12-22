/** Workspaces: switching, hiding panels, saving one's own, and coming back to them after a restart. */
export default async function workspace({ win, shot, run, sleep }) {
  const expect = (ok, label) => {
    if (!ok) throw new Error(`Expected: ${label}`);
    console.log(`  ✓ ${label}`);
  };
  const open = async () => {
    await win.waitForSelector('.home', { timeout: 20000 });
    await run(async () => {
      const k = window.__kinora;
      await k.projectIO.newProject({ name: 'Workspaces', width: 1920, height: 1080, fps: 30 });
      const [title] = k.actions.addText('basic-heading', { time: 0 });
      k.actions.addGenerator('aurora', { time: 0 });
      k.useUI.getState().select([title]);
    });
    await win.waitForSelector('.timeline');
  };
  const panels = async () => ({
    library: (await win.locator('.editor__library').count()) === 1,
    inspector: (await win.locator('.editor__inspector').count()) === 1,
    timeline: Math.round((await win.locator('.editor__timeline').boundingBox()).height),
    graph: (await win.locator('[data-graph]').count()) === 1,
    scopes: await run(() => !!document.querySelector('.scopes')),
  });
  const label = () => win.locator('[data-action="workspace"]').innerText();
  const choose = async (name) => {
    await win.click('[data-action="workspace"]');
    await win.locator('.menu__item', { hasText: name }).first().click();
    await sleep(250);
  };
  await open();
  const start = await panels();
  expect(start.library && start.inspector && !start.graph && (await label()) === 'Editing', 'a new installation starts in Editing');

  const clashes = await run(() => {
    const used = new Map();
    for (const c of window.__kinora.workflow.commands.getCommands()) for (const s of new Set([c.shortcut, ...(c.extraShortcuts ?? [])].filter(Boolean))) used.set(s, [...(used.get(s) ?? []), c.id]);
    return [...used].filter(([, ids]) => ids.length > 1).map(([s, ids]) => `${s}: ${ids.join(' / ')}`);
  });
  expect(clashes.length === 0, `no two commands share a default shortcut ${clashes.join(', ')}`);

  console.log('\n— Built-in workspaces');
  await choose('Colour');
  let p = await panels();
  expect(!p.library && p.inspector && p.scopes && p.timeline < start.timeline, `Colour: scopes and grade, no library, low timeline (${p.timeline} px)`);
  await shot('workspace-01-colour');
  await win.keyboard.press('Alt+3');
  await sleep(250);
  p = await panels();
  expect(p.graph && !p.scopes && (await label()) === 'Animation', 'Alt+3: Animation opens the curves');
  await win.keyboard.press('Alt+5');
  await sleep(250);
  p = await panels();
  expect(!p.library && !p.inspector && !p.graph, 'Review keeps only the preview and a low timeline');
  // F6 walks through the panels that are there.
  const pane = () => run(() => document.activeElement?.closest('[data-pane]')?.dataset.pane);
  const seen = [];
  for (let i = 0; i < 3; i++) {
    await win.keyboard.press('F6');
    seen.push(await pane());
  }
  expect(new Set(seen).size === 2 && seen.every((p) => p === 'preview' || p === 'timeline'), `F6 skips hidden panels (${seen.join(' → ')})`);
  await win.click('[data-tab="text"]');
  await sleep(150);
  expect((await panels()).library, 'a library tab brings the library back');

  console.log('\n— My workspace');
  await win.keyboard.press('Alt+1');
  await win.keyboard.press('Alt+l');
  await sleep(150);
  expect(!(await panels()).library, 'Alt+L hides the library');
  const bar = await win.locator('.editor__work > .resizer').boundingBox();
  await win.mouse.move(bar.x + 300, bar.y + bar.height / 2);
  await win.mouse.down();
  await win.mouse.move(bar.x + 300, bar.y + 90, { steps: 5 });
  await win.mouse.up();
  const mine = await panels();
  await choose('Save as new workspace');
  await win.locator('.modal input').fill('Rough cut');
  await win.keyboard.press('Enter');
  await sleep(200);
  expect((await label()) === 'Rough cut', 'it is saved under its name');
  await choose('Editing');
  expect((await panels()).library, 'Editing shows everything again');

  console.log('\n— After a restart');
  await choose('Rough cut');
  await sleep(900);
  await run(() => window.__kinora.useProjectStore.getState().markSaved(null));
  await win.reload();
  await open();
  p = await panels();
  expect((await label()) === 'Rough cut' && !p.library && p.inspector && Math.abs(p.timeline - mine.timeline) <= 1, `the panels are where they were (${p.timeline} px timeline)`);
  await win.keyboard.press('Alt+1');
  await choose('Rough cut');
  p = await panels();
  expect(!p.library && Math.abs(p.timeline - mine.timeline) <= 1, 'and the saved workspace still works');
  await choose('Delete');
  expect((await label()) === 'Editing' && (await run(() => document.querySelectorAll('.menu').length)) === 0, 'deleting it falls back to Editing');
  await run(() => window.__kinora.useProjectStore.getState().markSaved(null));
}
