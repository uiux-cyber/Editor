/**
 * Sample pictures: what the library shows on effects, filters and transitions, and in the media
 * placeholders of template thumbnails (and contact sheets), so everything looks like finished work.
 * They are Kinora's own 3D renders (scripts/samples), square; placeholders crop them to cover.
 */

import type { MediaAsset } from '@/core/types';
import city from '@/assets/samples/city.webp';
import coast from '@/assets/samples/coast.webp';
import coffee from '@/assets/samples/coffee.webp';
import dunes from '@/assets/samples/dunes.webp';
import forest from '@/assets/samples/forest.webp';
import mountains from '@/assets/samples/mountains.webp';
import studio from '@/assets/samples/studio.webp';

export const SAMPLE_SIZE = 720;
const S = SAMPLE_SIZE;

/** File, and where a 16:9 crop starts (0..1 of the height) so the subject stays in the frame. */
const SCENES = {
  mountains: { url: mountains, top: 0.12 },
  city: { url: city, top: 0.17 },
  studio: { url: studio, top: 0.16 },
  dunes: { url: dunes, top: 0.24 },
  coast: { url: coast, top: 0.24 },
  forest: { url: forest, top: 0.36 },
  coffee: { url: coffee, top: 0.25 },
} as const;
export type SampleName = keyof typeof SCENES;
const NAMES = Object.keys(SCENES) as SampleName[];

const pictures = new Map<SampleName, HTMLImageElement>();
let loading: Promise<void> | null = null;

/** Load the pictures (once). Thumbnails wait for this before they draw. */
export function loadSamples(): Promise<void> {
  loading ??= Promise.all(
    NAMES.map(async (name) => {
      const img = new Image();
      img.src = SCENES[name].url;
      try {
        await img.decode();
        pictures.set(name, img);
      } catch (err) {
        console.warn(`[samples] ${name} could not be loaded`, err);
      }
    }),
  ).then(() => undefined);
  return loading;
}

export const samplesLoaded = (): boolean => pictures.size === NAMES.length;

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  draw(g);
  return c;
}

/** A neutral sample logo (dark badge, light mark) that reads on light and dark designs. */
function drawLogo(g: CanvasRenderingContext2D): void {
  const c = S / 2;
  g.clearRect(0, 0, S, S);
  const badge = g.createLinearGradient(0, 0, S, S);
  badge.addColorStop(0, '#2a2d38');
  badge.addColorStop(1, '#101117');
  g.fillStyle = badge;
  g.beginPath();
  g.arc(c, c, S * 0.46, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.lineWidth = S * 0.012;
  g.stroke();
  // Four-pointed spark.
  g.fillStyle = '#ffffff';
  g.beginPath();
  const r = S * 0.27;
  const w = S * 0.06;
  g.moveTo(c, c - r);
  g.quadraticCurveTo(c + w, c - w, c + r, c);
  g.quadraticCurveTo(c + w, c + w, c, c + r);
  g.quadraticCurveTo(c - w, c + w, c - r, c);
  g.quadraticCurveTo(c - w, c - w, c, c - r);
  g.fill();
}
let logoCanvas: HTMLCanvasElement | null = null;

/** The sample logo picture. */
export function sampleLogoPicture(): HTMLCanvasElement {
  if (!logoCanvas) {
    logoCanvas = document.createElement('canvas');
    logoCanvas.width = S;
    logoCanvas.height = S;
    drawLogo(logoCanvas.getContext('2d')!);
  }
  return logoCanvas;
}
export const SAMPLE_LOGO_ID = 'sample-logo';

/**
 * A person cut out of their background (transparent around them), for "Person" placeholders of
 * thumbnail designs, where Kinora removes the background of the photo people drop in.
 */
function drawPerson(g: CanvasRenderingContext2D, variant: number): void {
  g.clearRect(0, 0, S, S);
  const cx = S / 2;
  const skin = ['#e0a382', '#b97a57', '#8a5a3c', '#f1c3a1'][variant % 4];
  const shade = ['#b9785c', '#8f5a3d', '#64402a', '#d49a78'][variant % 4];
  const hair = ['#2a1a14', '#151010', '#4a2c1a', '#7a4b26'][variant % 4];
  const shirt = ['#2f6fed', '#e24a5b', '#1fa37a', '#f2b233'][variant % 4];
  // Shoulders and shirt.
  const body = g.createLinearGradient(0, S * 0.62, 0, S);
  body.addColorStop(0, shirt);
  body.addColorStop(1, '#101216');
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(cx - 290, S);
  g.bezierCurveTo(cx - 280, S * 0.76, cx - 170, S * 0.68, cx - 70, S * 0.665);
  g.lineTo(cx + 70, S * 0.665);
  g.bezierCurveTo(cx + 170, S * 0.68, cx + 280, S * 0.76, cx + 290, S);
  g.closePath();
  g.fill();
  // Collar.
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.beginPath();
  g.moveTo(cx - 70, S * 0.665);
  g.lineTo(cx, S * 0.75);
  g.lineTo(cx + 70, S * 0.665);
  g.closePath();
  g.fill();
  // Neck.
  g.fillStyle = shade;
  g.fillRect(cx - 46, S * 0.5, 92, S * 0.18);
  // Head.
  const face = g.createRadialGradient(cx - 30, S * 0.34, 20, cx, S * 0.38, 170);
  face.addColorStop(0, skin);
  face.addColorStop(1, shade);
  g.fillStyle = face;
  g.beginPath();
  g.ellipse(cx, S * 0.37, 118, 150, 0, 0, Math.PI * 2);
  g.fill();
  // Ears.
  g.fillStyle = shade;
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(cx + side * 116, S * 0.39, 20, 34, 0, 0, Math.PI * 2);
    g.fill();
  }
  // Hair.
  g.fillStyle = hair;
  g.beginPath();
  g.moveTo(cx - 124, S * 0.36);
  g.bezierCurveTo(cx - 140, S * 0.12, cx + 120, S * 0.08, cx + 126, S * 0.34);
  g.bezierCurveTo(cx + 90, S * 0.22, cx - 40, S * 0.24, cx - 124, S * 0.36);
  g.fill();
  // Surprised face: brows up, round eyes, open mouth (the thumbnail classic).
  g.fillStyle = '#1b1210';
  for (const side of [-1, 1]) {
    g.beginPath();
    g.ellipse(cx + side * 44, S * 0.36, 15, 19, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(cx + side * 44 + 5, S * 0.352, 5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#1b1210';
    g.save();
    g.translate(cx + side * 46, S * 0.3);
    g.rotate(side * -0.18);
    g.fillRect(-26, -5, 52, 10);
    g.restore();
  }
  g.fillStyle = '#5a1c1c';
  g.beginPath();
  g.ellipse(cx, S * 0.465, 30, 38, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f6efe8';
  g.fillRect(cx - 22, S * 0.43, 44, 9);
}
const people = new Map<number, HTMLCanvasElement>();

/** A sample person cut out of the background (several looks). */
export function samplePersonPicture(variant: number): HTMLCanvasElement {
  const v = ((variant % 4) + 4) % 4;
  let c = people.get(v);
  if (!c) {
    c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    drawPerson(c.getContext('2d')!, v);
    people.set(v, c);
  }
  return c;
}
export const samplePersonId = (variant: number): string => `sample-person-${((variant % 4) + 4) % 4}`;
export const samplePersonIndex = (assetId: string): number | null => (/^sample-person-(\d)$/.test(assetId) ? Number(assetId.slice(14)) : null);

/** A sample person as a media asset of a thumbnail project. */
export function samplePersonAsset(variant: number): MediaAsset {
  return { ...sampleAsset(0), id: samplePersonId(variant), name: 'Sample person' };
}
export const SAMPLE_COUNT = NAMES.length;

const squares = new Map<number, HTMLCanvasElement>();

/** The n-th sample picture (plain grey until `loadSamples` has finished). */
export function samplePicture(n: number): HTMLCanvasElement {
  const i = ((n % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
  const known = squares.get(i);
  if (known) return known;
  const img = pictures.get(NAMES[i]);
  const c = canvas(S, S, (g) => {
    g.fillStyle = '#3a3a3d';
    g.fillRect(0, 0, S, S);
    if (img) g.drawImage(img, 0, 0, S, S);
  });
  if (img) squares.set(i, c);
  return c;
}

// ---------------------------------------------------------------------------------------------
// 16:9 frames for effects, filters and transitions
// ---------------------------------------------------------------------------------------------

export const DEMO_W = 640;
export const DEMO_H = 360;
const frames = new Map<SampleName, HTMLCanvasElement>();
const demoAssets = new Map<SampleName, MediaAsset>();

/** A sample as a 16:9 media asset. */
export function demoAsset(name: SampleName): MediaAsset {
  let a = demoAssets.get(name);
  if (!a) demoAssets.set(name, (a = { ...sampleAsset(NAMES.indexOf(name)), id: `demo-${name}`, width: DEMO_W, height: DEMO_H }));
  return a;
}
export const demoName = (assetId: string): SampleName | null => {
  const name = assetId.startsWith('demo-') ? (assetId.slice(5) as SampleName) : null;
  return name && name in SCENES ? name : null;
};

/** The picture of a 16:9 sample, with a version that changes once it is loaded. */
export function demoFrame(name: SampleName): { source: HTMLCanvasElement; version: number } {
  const known = frames.get(name);
  const version = 10 + NAMES.indexOf(name);
  if (known) return { source: known, version };
  const img = pictures.get(name);
  const source = canvas(DEMO_W, DEMO_H, (g) => {
    g.fillStyle = '#3a3a3d';
    g.fillRect(0, 0, DEMO_W, DEMO_H);
    if (img) g.drawImage(img, 0, SCENES[name].top * img.naturalHeight, img.naturalWidth, (img.naturalWidth * DEMO_H) / DEMO_W, 0, 0, DEMO_W, DEMO_H);
  });
  if (img) frames.set(name, source);
  return { source, version: img ? version : version + 1000 };
}

export const sampleAssetId = (n: number): string => `sample-${((n % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT}`;
export const sampleIndex = (assetId: string): number | null => (/^sample-(\d+)$/.test(assetId) ? Number(assetId.slice(7)) : null);

/** A sample picture (or, with n = -1, the sample logo) as a media asset of a thumbnail project. */
export function sampleAsset(n: number): MediaAsset {
  return {
    id: n < 0 ? SAMPLE_LOGO_ID : sampleAssetId(n),
    kind: 'image',
    name: 'Sample picture',
    source: { type: 'file', path: '' },
    duration: 0,
    width: S,
    height: S,
    fps: 0,
    hasVideo: false,
    hasAudio: false,
    size: 0,
    addedAt: 0,
  };
}
