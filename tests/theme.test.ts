/** The interface's colours: text must stay readable in both themes, on every surface it is used on. */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../src/renderer/src');
const files = (readdirSync(ROOT, { recursive: true }) as string[]).map((f) => f.replace(/\\/g, '/'));
const read = (f: string): string => readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const css = (f: string): string => read(f).replace(/\/\*[\s\S]*?\*\//g, '');

type Rgba = [number, number, number, number];
const parse = (v: string): Rgba | null => {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim())?.[1];
  if (hex) {
    const h = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1) as Rgba;
  }
  const n = /^rgba?\(([^)]+)\)$/.exec(v.trim())?.[1].split(/[\s,/]+/).map(Number);
  return n && n.length >= 3 ? [n[0], n[1], n[2], n[3] ?? 1] : null;
};
const over = (a: Rgba, b: Rgba): Rgba => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1) as Rgba;
const luminance = (c: Rgba): number => {
  const [r, g, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgba, b: Rgba): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const rules = (source: string): { selector: string; body: string }[] =>
  [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim().replace(/\s+/g, ' '), body: m[2] }));
const prop = (body: string, name: string): string | undefined => new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+);`).exec(body)?.[1].trim();

const base = rules(css('styles/base.css'));
const tokensOf = (selector: string): Record<string, string> =>
  Object.fromEntries(base.filter((r) => r.selector === selector).flatMap((r) => [...r.body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])));
const dark = { ...tokensOf(':root, .on-dark'), ...tokensOf(':root') };
const themes = { dark, light: { ...dark, ...tokensOf(":root[data-theme='light']") } };

const colour = (theme: Record<string, string>, token: string): Rgba => {
  const v = theme[token];
  const ref = /^var\((--[\w-]+)\)$/.exec(v ?? '')?.[1];
  const c = ref ? colour(theme, ref) : parse(v ?? '');
  if (!c) throw new Error(`${token} is ${v}`);
  return c;
};

describe.each(Object.entries(themes))('%s theme', (_, theme) => {
  const low = (texts: string[], surfaces: string[], tint?: string): string[] =>
    texts.flatMap((t) =>
      surfaces.flatMap((s) => {
        const back = tint ? over(colour(theme, tint), colour(theme, s)) : colour(theme, s);
        const c = contrast(colour(theme, t), back);
        return c < 4.5 ? [`${t} on ${s}: ${c.toFixed(2)}`] : [];
      }),
    );

  it('has readable text on every panel, card and menu', () => {
    expect(low(['--text-0', '--text-1', '--text-2', '--text-3'], ['--bg-1', '--bg-2', '--bg-3', '--surface-pop', '--surface-toast', '--well'])).toEqual([]);
    expect(low(['--text-0', '--text-1', '--text-2'], ['--bg-0', '--bg-4', '--titlebar-bg'])).toEqual([]);
  });

  it('has readable names on the coloured bars of clips and on the accent', () => {
    const mix = parseFloat(theme['--clip-bar-mix']) / 100;
    const bars = ['video', 'image', 'audio', 'compound'].map((k): [string, Rgba] => [k, over([...(colour(theme, `--clip-${k}`).slice(0, 3) as [number, number, number]), mix], [0, 0, 0, 1])]);
    const white: Rgba = [255, 255, 255, 1];
    expect([...bars, ['accent', colour(theme, '--accent')] as [string, Rgba]].filter(([, back]) => contrast(white, back) < 4.5).map(([k, back]) => `${k}: ${contrast(white, back).toFixed(2)}`)).toEqual([]);
  });

  it('has readable status and accent colours', () => {
    expect(low(['--green', '--amber', '--red', '--orange', '--cyan', '--pink', '--accent-text'], ['--bg-1', '--bg-2', '--surface-pop'])).toEqual([]);
    expect(low(['--warn-text'], ['--bg-1', '--bg-2'], '--warn-bg')).toEqual([]);
    expect(low(['--ok-text'], ['--bg-1', '--bg-2'], '--ok-bg')).toEqual([]);
  });
});

describe('component styles', () => {
  const sheets = files.filter((f) => f.endsWith('.css') && f !== 'styles/base.css');
  const code = files.filter((f) => f.endsWith('.tsx')).map(read).join('\n');
  const all = sheets.flatMap((f) => rules(css(f)).map((r) => ({ ...r, where: `${f} ${r.selector}` })));

  /** A fixed colour is right where the ground is fixed too, in another rule. */
  const FIXED_GROUND = [
    '.clip.has-bar .clip__label', // the clip's coloured name bar
    '.eq__dot', // the colour of the band
    '.mt-badge--', // .mt-badge is a dark chip on a picture
    '.motion-tile__error', // the dark stage of a Motion preview
    '.tile__music.is-off', // a dark chip on a template preview
  ];

  it('use theme colours for text, unless the ground is fixed too', () => {
    const fixed = all.filter((r) => parse(prop(r.body, 'color') ?? '') && !prop(r.body, 'background') && !prop(r.body, 'background-color'));
    expect(fixed.filter((r) => !FIXED_GROUND.some((s) => r.selector.startsWith(s))).map((r) => r.where)).toEqual([]);
  });

  it('keep the dark theme’s text on surfaces that are dark in both themes', () => {
    const wrong = all.filter((r) => {
      const back = parse(prop(r.body, 'background') ?? '');
      if (!back || back[3] < 0.4 || luminance(back) > 0.1 || !prop(r.body, 'color')?.startsWith('var(--text')) return false;
      const name = r.selector.match(/\.([\w-]+)[^.]*$/)?.[1];
      return !new RegExp(`${name} on-dark`).test(code);
    });
    expect(wrong.map((r) => r.where)).toEqual([]);
  });
});
