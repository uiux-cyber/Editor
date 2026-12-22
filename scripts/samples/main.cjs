/**
 * Renders the sample pictures the library shows on effects, filters, transitions and template
 * placeholders (src/renderer/src/assets/samples/*.webp). Every picture is computed by the shaders
 * in scenes.js, so they are Kinora's own and need no photo licences.
 *
 *   npx electron scripts/samples/main.cjs                    all scenes, final quality
 *   npx electron scripts/samples/main.cjs --only=city --size=480 --spp=24 --out=.e2e/samples
 */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const root = path.resolve(__dirname, '../..');
const out = path.resolve(root, arg('out', 'src/renderer/src/assets/samples'));
const size = Number(arg('size', 720));
const spp = Number(arg('spp', 0));
const only = arg('only', '').split(',').filter(Boolean);
const type = arg('format', 'webp');

app.commandLine.appendSwitch('force_high_performance_gpu');
const profile = path.join(app.getPath('temp'), `kinora-samples-${process.pid}`);
fs.mkdirSync(profile, { recursive: true });
app.setPath('userData', profile);
app.whenReady().then(async () => {
  let code = 0;
  try {
    fs.mkdirSync(out, { recursive: true });
    const win = new BrowserWindow({ show: false, width: 400, height: 300, webPreferences: { backgroundThrottling: false } });
    win.webContents.on('console-message', (e) => e.message.includes('Security Warning') || console.log(`  ${e.message}`));
    await win.loadFile(path.join(__dirname, 'render.html'));
    const names = await win.webContents.executeJavaScript('Object.keys(SCENES)');
    for (const name of names) {
      if (only.length && !only.includes(name)) continue;
      const t = Date.now();
      const data = await win.webContents.executeJavaScript(`renderScene(${JSON.stringify(name)}, ${size}, ${spp}, ${JSON.stringify(type)})`);
      const file = path.join(out, `${name}.${type}`);
      fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
      console.log(`${path.relative(root, file)}  ${(fs.statSync(file).size / 1024).toFixed(0)} KB  ${((Date.now() - t) / 1000).toFixed(1)} s`);
    }
  } catch (err) {
    console.error('render failed:', err?.message ?? err);
    code = 1;
  }
  app.exit(code);
});
