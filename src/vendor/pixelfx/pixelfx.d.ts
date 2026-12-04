/**
 * Type declarations for the vendored pixelfx subset (plain JS,
 * pinned — see README.md in this folder). The upstream modules ship
 * no types; the glue (src/lib/pixel/pixelfx.ts) treats effect
 * modules as opaque, so they are declared as any-modules per
 * directory, while the two core modules the glue and the host
 * import directly get real minimal shapes.
 */
declare module '@/vendor/pixelfx/src/core/color.js' {
  export function hex(h: string): number;
  export function toHex(c: number): string;
  export function mix(a: number, b: number, t: number): number;
}

declare module '@/vendor/pixelfx/src/core/fx.js' {
  export interface PixelfxFrame {
    color: Uint32Array;
    light: Uint32Array;
  }
  export interface PixelfxInstance {
    update(dt: number): void;
    draw(frame: PixelfxFrame, layer?: string): void;
    stop(): void;
    done(): boolean;
    t: number;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    options: any;
  }
  export function createFrame(w: number, h: number, ox?: number, oy?: number): PixelfxFrame;
  export function clearFrame(frame: PixelfxFrame): PixelfxFrame;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export function createFx(mod: any, opts?: Record<string, unknown>): PixelfxInstance;
  export function composite(
    frame: PixelfxFrame,
    out: Uint8ClampedArray,
    bg: unknown,
    lightK?: number,
  ): Uint8ClampedArray;
}

declare module '@/vendor/pixelfx/src/core/*.js';
declare module '@/vendor/pixelfx/src/fx/pickups/*.js';
declare module '@/vendor/pixelfx/src/fx/spawn/*.js';
declare module '@/vendor/pixelfx/src/fx/status/*.js';
declare module '@/vendor/pixelfx/src/fx/impacts/*.js';
