/**
 * Stereo master meter beside the timeline: peak level with a held peak and a clip light, on a
 * dBFS scale. It only animates while something plays (or falls back to silence).
 */

import { useEffect, useRef, type ReactNode } from 'react';
import { engine, usePlayback } from '@/engine/engine';
import { useElementSize } from '../common/controls';
import { useT } from '../i18n';
import { cachedThemeColor, useResolvedTheme } from '../theme';
import { meterPos } from './TrackMeter';

const MARKS = [0, -6, -12, -18, -24, -36, -48];
const HOLD_MS = 1400;
const FALL_DB_PER_S = 24;
const RELEASE_DB_PER_S = 28;
/** Room for the clip lights above the scale, and below it. */
const TOP = 13;
const BOTTOM = 7;

const toDb = (v: number): number => (v <= 1e-6 ? -120 : 20 * Math.log10(v));

export function MasterMeter(): ReactNode {
  const t = useT();
  const theme = useResolvedTheme();
  const playing = usePlayback((s) => s.playing);
  const [boxRef, box] = useElementSize<HTMLDivElement>();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = useRef({ level: [-120, -120], peak: [-120, -120], at: [0, 0], clipped: false });

  useEffect(() => {
    const canvas = canvasRef.current;
    const { width, height } = box;
    if (!canvas || width < 8 || height < 40) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const g = canvas.getContext('2d');
    if (!g) return;
    const span = height - TOP - BOTTOM;
    const y = (db: number): number => TOP + (1 - meterPos(db)) * span;
    const barW = 6;
    const x0 = width - barW * 2 - 9;
    const colors = {
      ok: cachedThemeColor('--green', '#4cc38a'),
      warn: cachedThemeColor('--amber', '#e8b04b'),
      hot: cachedThemeColor('--red', '#f0616d'),
      empty: cachedThemeColor('--bg-3', '#29292c'),
      text: cachedThemeColor('--text-3', '#74747c'),
      hold: cachedThemeColor('--text-0', '#fff'),
    };
    const s = state.current;
    if (playing) s.clipped = false;

    const paint = (): void => {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, width, height);
      g.font = '500 9px "Inter Variable", "Segoe UI", sans-serif';
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      let lastY = -20;
      for (const db of MARKS) {
        const py = y(db);
        if (py - lastY < 12) continue;
        lastY = py;
        g.fillStyle = colors.text;
        g.fillText(String(Math.abs(db)), x0 - 5, py);
      }
      for (let c = 0; c < 2; c++) {
        const x = x0 + c * (barW + 2);
        g.fillStyle = s.clipped ? colors.hot : colors.empty;
        g.fillRect(x, 4, barW, 3);
        g.fillStyle = colors.empty;
        g.fillRect(x, TOP, barW, span);
        // Three fixed zones, revealed from the bottom.
        const top = y(s.level[c]);
        for (const [from, to, color] of [
          [-60, -12, colors.ok],
          [-12, -4, colors.warn],
          [-4, 0, colors.hot],
        ] as const) {
          const a = Math.max(top, y(to));
          const b = y(from);
          if (b > a) {
            g.fillStyle = color;
            g.fillRect(x, a, barW, b - a);
          }
        }
        if (s.peak[c] > -59) {
          g.fillStyle = s.peak[c] > -4 ? colors.hot : colors.hold;
          g.fillRect(x, y(s.peak[c]), barW, 1);
        }
      }
    };

    let raf = 0;
    let last = performance.now();
    const tick = (now: number): void => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const lv = engine.masterLevels();
      let alive = engine.playing;
      for (let c = 0; c < 2; c++) {
        const db = lv ? toDb(lv[c]) : -120;
        if (db > -0.1) s.clipped = true;
        s.level[c] = Math.max(db, s.level[c] - RELEASE_DB_PER_S * dt);
        if (db >= s.peak[c]) {
          s.peak[c] = db;
          s.at[c] = now;
        } else if (now - s.at[c] > HOLD_MS) s.peak[c] = Math.max(-120, s.peak[c] - FALL_DB_PER_S * dt);
        if (s.level[c] > -60 || s.peak[c] > -60) alive = true;
      }
      paint();
      canvas.dataset.db = s.level.map((v) => v.toFixed(1)).join(',');
      if (alive) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [box, playing, theme]);

  return (
    <div ref={boxRef} className="master-meter" title={t('Output level')} data-master-meter>
      <canvas ref={canvasRef} />
    </div>
  );
}
