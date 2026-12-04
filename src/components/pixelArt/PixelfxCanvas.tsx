import React, { useEffect, useRef } from 'react';
// Vendored pixelfx runtime (plain JS, MIT — see src/vendor/pixelfx).
import { createFrame, clearFrame, createFx, composite } from '@/vendor/pixelfx/src/core/fx.js';
import { getPixelfxModule, type PixelfxId } from '@/lib/pixel/pixelfx';

/**
 * PixelfxCanvas — mounts ONE vendored pixelfx effect on a small
 * canvas at its own native size (never at stage size), positioned so
 * the effect's origin lands on the anchor point.
 *
 * Hard floors (adoption brief, 2026-12-04): the palette passed in is
 * game hexes only, and the additive light buffer is forced OFF
 * (`light: 0` in the instance options AND a 0 light multiplier at
 * composite time) until the owner rules per-surface (DESIGN.md §12).
 * The loop is rAF-only — no timers — and purely presentational: the
 * instance is seeded by the caller from the beat id, so every client
 * renders the identical frames for the same beat.
 */
export const PixelfxCanvas: React.FC<{
  id: PixelfxId;
  /** Stage-relative anchor for the effect's origin point. */
  xPct: number;
  yPct: number;
  palette: string[];
  seed: number;
  loop?: boolean;
  /**
   * For loop effects mounted as one-shots (the pickup spinners):
   * after this long the instance is stopped, fades out over the
   * runtime's own 0.3 s, and reports done.
   */
  playMs?: number;
  /** CSS pixels per effect pixel (integer scales stay crisp). */
  scale?: number;
  zIndex?: number;
  onDone?: () => void;
}> = ({ id, xPct, yPct, palette, seed, loop = false, playMs, scale = 1, zIndex = 25, onDone }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  const paletteKey = palette.join(',');
  const mod = getPixelfxModule(id);
  const meta = mod?.meta as { size: [number, number]; origin: [number, number] } | undefined;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !mod || !meta) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const [w, h] = meta.size;
    const [ox, oy] = meta.origin;
    // Frame origin stays (0,0): the painter subtracts the frame's
    // origin, and the effect's own origin belongs to the instance —
    // passing it to both double-offsets the drawing out of frame
    // (verified against tools/lib/fxlib.mjs, which uses (0,0)-style
    // frames with the origin on the instance).
    const frame = createFrame(w, h);
    const inst = createFx(mod, { x: ox, y: oy, seed, palette: paletteKey.split(','), light: 0 });
    const img = ctx.createImageData(w, h);
    let raf = 0;
    let alive = true;
    let last = performance.now();
    let elapsedMs = 0;
    let stopped = false;
    const step = (now: number) => {
      if (!alive) return;
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      elapsedMs += dt * 1000;
      if (playMs !== undefined && !stopped && elapsedMs >= playMs) {
        inst.stop();
        stopped = true;
      }
      inst.update(dt);
      clearFrame(frame);
      inst.draw(frame);
      composite(frame, img.data, null, 0);
      ctx.putImageData(img, 0, 0);
      if ((!loop || stopped) && inst.done()) {
        onDoneRef.current?.();
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, seed, paletteKey, loop]);

  if (!meta) return null;
  const [w, h] = meta.size;
  const [ox, oy] = meta.origin;
  return (
    <canvas
      ref={canvasRef}
      width={w}
      height={h}
      aria-hidden
      data-testid={`pixelfx-${id}`}
      className="pointer-events-none absolute"
      style={{
        left: `${xPct}%`,
        top: `${yPct}%`,
        width: w * scale,
        height: h * scale,
        transform: `translate(${-(ox / w) * 100}%, ${-(oy / h) * 100}%)`,
        imageRendering: 'pixelated',
        zIndex,
      }}
    />
  );
};
