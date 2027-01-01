import type { PhysicsConfig } from '@/physics';

export type ConfettiMode = 'burst' | 'manual' | 'rain' | 'cannons';

export interface ConfettiOrigin {
  /** Horizontal origin relative to simulation width in [0, 1]. Default: 0.5. */
  x?: number;
  /** Vertical origin relative to simulation height in [0, 1]. Default: 0.6. */
  y?: number;
}

export interface ConfettiOptions {
  /**
   * Optional container element to mount the canvas into.
   * When omitted (`undefined`), a `fixed` full-viewport canvas is appended to `document.body`.
   * When explicitly `null` or not a valid element, `createConfetti` returns a no-op controller
   * without touching the DOM.
   * When a valid element is provided, an `absolute` canvas fills it. If the container's computed
   * `position` is `'static'`, the engine temporarily sets inline `position: relative` and restores
   * the previous inline value once all instances mounted on that container are destroyed.
   * The container must already be attached to the document when `createConfetti` is called.
   */
  container?: HTMLElement | null;
  /**
   * Emission mode:
   * - `'burst'` (default): fires one burst on creation.
   * - `'manual'`: idle until `fire()` is called.
   * - `'rain'`: continuously emits particles across the top edge for `duration` ms.
   * - `'cannons'`: continuously emits from the bottom-left and bottom-right corners for `duration` ms.
   */
  mode?: ConfettiMode;
  /**
   * In `'burst'` and `'manual'` modes, default number of particles spawned per burst.
   * In `'rain'` and `'cannons'` modes, total continuous emission rate in particles per second.
   * Default: 80.
   */
  particleCount?: number;
  /**
   * Duration in milliseconds for continuous emission in `'rain'` and `'cannons'` modes.
   * Pass `Infinity` to emit until `clear()` or `destroy()`. `NaN` or negative values fall back to
   * the default (`3000`). Ignored in `'burst'` and `'manual'` modes.
   */
  duration?: number;
  /** Palette of CSS colors sampled for spawned particles. */
  colors?: readonly string[];
  /** Downward acceleration in CSS pixels per second squared. Default: 700. */
  gravity?: number;
  /** Horizontal acceleration in CSS pixels per second squared. Default: 0. */
  wind?: number;
  /** Linear drag coefficient in inverse seconds (1/s, >= 0). Default: 2.5. */
  drag?: number;
  /**
   * CSS `z-index` of the canvas, as an integer. Defaults to `9999` over the viewport and to no
   * `z-index` inside a `container`. A modal `<dialog>` always stays in front of it.
   */
  zIndex?: number;
  /** Suppresses rendering and animation when `prefers-reduced-motion: reduce` is active. Default: true. */
  respectReducedMotion?: boolean;
  /**
   * Called with no arguments once emission has finished and the last active particle disappears.
   * When reduced motion is active or a cycle has nothing to emit, called asynchronously
   * right away. Never called by no-op controllers (SSR, missing 2D context, or invalid
   * container). Non-function values are ignored.
   */
  onComplete?: () => void;
}

export interface FireOptions {
  /** Relative burst origin (`x`, `y` in [0, 1]). Default: `{ x: 0.5, y: 0.6 }`. */
  origin?: ConfettiOrigin;
  /** Number of particles to spawn in this burst. Defaults to instance `particleCount`. */
  particleCount?: number;
  /** Launch angle in degrees (90 = up, 0 = right, 180 = left, 270 = down). Default: 90. */
  angle?: number;
  /** Angular spread in degrees centered around `angle`. Default: 70. */
  spread?: number;
  /** Base launch speed in CSS pixels per second. Default: 1000. */
  speed?: number;
}

export interface ConfettiController {
  /** Spawns a burst of particles and starts the animation loop if needed. */
  fire(options?: FireOptions): void;
  /** Pauses the simulation until `resume()` or `reset()` is called. */
  pause(): void;
  /** Resumes a paused simulation. */
  resume(): void;
  /** Stops any active emission, clears all active particles, and erases the canvas without calling `onComplete`. */
  clear(): void;
  /** Clears particles and emission, resets paused state, and restarts the configured mode from scratch. */
  reset(): void;
  /** Tears down the canvas, animation frame, observers, and listeners without calling `onComplete`. Safe to call repeatedly. */
  destroy(): void;
}

export interface NormalizedConfettiOptions {
  mode: ConfettiMode;
  particleCount: number;
  duration: number;
  colors: readonly string[];
  physics: PhysicsConfig;
  zIndex: number | undefined;
  respectReducedMotion: boolean;
  onComplete: (() => void) | undefined;
}

export interface NormalizedFireOptions {
  originX: number;
  originY: number;
  particleCount: number;
  angle: number;
  spread: number;
  speed: number;
}

export const DEFAULT_COLORS: readonly string[] = [
  '#ff595e',
  '#ffca3a',
  '#8ac926',
  '#1982c4',
  '#6a4c93',
  '#ff924c',
];

export const DEFAULT_MODE: ConfettiMode = 'burst';
export const DEFAULT_PARTICLE_COUNT = 80;
export const DEFAULT_DURATION = 3000;
export const DEFAULT_GRAVITY = 700;
export const DEFAULT_WIND = 0;
export const DEFAULT_DRAG = 2.5;
export const DEFAULT_Z_INDEX = 9999;
export const DEFAULT_RESPECT_REDUCED_MOTION = true;

export const DEFAULT_ORIGIN_X = 0.5;
export const DEFAULT_ORIGIN_Y = 0.6;
export const DEFAULT_ANGLE = 90;
export const DEFAULT_SPREAD = 70;
export const DEFAULT_SPEED = 1000;

function finiteOrDefault(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function nonNegativeFiniteOrDefault(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function normalizeDuration(value: number | undefined): number {
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0) {
    return DEFAULT_DURATION;
  }

  return value;
}

function unitIntervalOrDefault(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(1, Math.max(0, value));
}

function normalizeColors(colors: readonly string[] | undefined): readonly string[] {
  if (!Array.isArray(colors)) {
    return DEFAULT_COLORS;
  }

  const valid = colors.filter((color) => typeof color === 'string' && color.trim().length > 0);
  return valid.length > 0 ? valid : DEFAULT_COLORS;
}

function isConfettiMode(value: unknown): value is ConfettiMode {
  return value === 'burst' || value === 'manual' || value === 'rain' || value === 'cannons';
}

export function normalizeConfettiOptions(
  options?: ConfettiOptions | null,
): NormalizedConfettiOptions {
  const raw: ConfettiOptions = options !== null && typeof options === 'object' ? options : {};
  const mode: ConfettiMode = isConfettiMode(raw.mode) ? raw.mode : DEFAULT_MODE;
  const isContinuous = mode === 'rain' || mode === 'cannons';
  const rawCount = nonNegativeFiniteOrDefault(raw.particleCount, DEFAULT_PARTICLE_COUNT);

  return {
    mode,
    particleCount: isContinuous ? rawCount : Math.floor(rawCount),
    duration: normalizeDuration(raw.duration),
    colors: normalizeColors(raw.colors),
    physics: {
      gravity: finiteOrDefault(raw.gravity, DEFAULT_GRAVITY),
      wind: finiteOrDefault(raw.wind, DEFAULT_WIND),
      drag: nonNegativeFiniteOrDefault(raw.drag, DEFAULT_DRAG),
    },
    zIndex: Number.isSafeInteger(raw.zIndex)
      ? raw.zIndex
      : raw.container === undefined
        ? DEFAULT_Z_INDEX
        : undefined,
    respectReducedMotion:
      typeof raw.respectReducedMotion === 'boolean'
        ? raw.respectReducedMotion
        : DEFAULT_RESPECT_REDUCED_MOTION,
    onComplete: typeof raw.onComplete === 'function' ? raw.onComplete : undefined,
  };
}

export function normalizeFireOptions(
  options: FireOptions | null | undefined,
  defaultParticleCount: number,
): NormalizedFireOptions {
  return {
    originX: unitIntervalOrDefault(options?.origin?.x, DEFAULT_ORIGIN_X),
    originY: unitIntervalOrDefault(options?.origin?.y, DEFAULT_ORIGIN_Y),
    particleCount: Math.floor(
      nonNegativeFiniteOrDefault(options?.particleCount, defaultParticleCount),
    ),
    angle: finiteOrDefault(options?.angle, DEFAULT_ANGLE),
    spread: nonNegativeFiniteOrDefault(options?.spread, DEFAULT_SPREAD),
    speed: nonNegativeFiniteOrDefault(options?.speed, DEFAULT_SPEED),
  };
}
