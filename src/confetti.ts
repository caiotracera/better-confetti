import {
  type ConfettiController,
  type ConfettiOptions,
  type FireOptions,
  normalizeConfettiOptions,
  normalizeFireOptions,
} from '@/options';
import type { SimulationBounds } from '@/particle';
import { ParticlePool } from '@/pool';

const DEG_TO_RAD = Math.PI / 180;
const MIN_SIZE = 7;
const MAX_SIZE = 13;
const RECT_ASPECT_RATIO = 0.55;
const MIN_LIFETIME = 2.5;
const MAX_LIFETIME = 4;
const MAX_ROTATION_SPEED = 8;
const MIN_SPEED_FACTOR = 0.55;
const SPEED_JITTER_RANGE = 0.6;

interface ContainerPositionState {
  count: number;
  previousPosition: string;
}

const managedContainerPositions = new WeakMap<HTMLElement, ContainerPositionState>();

function noop(): void {}

const NOOP_CONTROLLER: ConfettiController = {
  fire: noop,
  pause: noop,
  resume: noop,
  clear: noop,
  reset: noop,
  destroy: noop,
};

function isElement(value: unknown): value is HTMLElement {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { nodeType?: unknown }).nodeType === 1 &&
    typeof (value as { appendChild?: unknown }).appendChild === 'function' &&
    typeof (value as { style?: unknown }).style === 'object' &&
    (value as { style?: unknown }).style !== null
  );
}

function getDevicePixelRatio(): number {
  const dpr = window.devicePixelRatio;
  return Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
}

function nonNegativeFinite(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function acquireContainerPosition(container: HTMLElement): boolean {
  const existing = managedContainerPositions.get(container);
  if (existing !== undefined) {
    existing.count++;
    return true;
  }

  if (
    typeof window.getComputedStyle === 'function' &&
    window.getComputedStyle(container).position === 'static'
  ) {
    const previousPosition = container.style.position;
    container.style.position = 'relative';
    managedContainerPositions.set(container, { count: 1, previousPosition });
    return true;
  }

  return false;
}

function releaseContainerPosition(container: HTMLElement): void {
  const state = managedContainerPositions.get(container);
  if (state === undefined) {
    return;
  }

  state.count--;
  if (state.count === 0) {
    managedContainerPositions.delete(container);
    // The app may have repositioned the container since; only undo our own value
    if (container.style.position === 'relative') {
      container.style.position = state.previousPosition;
    }
  }
}

/**
 * Creates a canvas-backed confetti controller.
 * Safe to import and invoke in SSR environments (returns a no-op controller when `window`,
 * `document`, a valid mount target, or a 2D canvas context is unavailable).
 */
export function createConfetti(options?: ConfettiOptions | null): ConfettiController {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return NOOP_CONTROLLER;
  }

  const rawContainer = options?.container;

  let container: HTMLElement | undefined;
  if (rawContainer !== undefined) {
    if (!isElement(rawContainer)) {
      return NOOP_CONTROLLER;
    }
    container = rawContainer;
  }

  const mountTarget = container ?? document.body;
  if (!mountTarget) {
    return NOOP_CONTROLLER;
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return NOOP_CONTROLLER;
  }

  const config = normalizeConfettiOptions(options);
  const ownsContainerPosition =
    container !== undefined ? acquireContainerPosition(container) : false;

  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.pointerEvents = 'none';
  canvas.style.position = container === undefined ? 'fixed' : 'absolute';
  canvas.style.top = '0';
  canvas.style.left = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  mountTarget.appendChild(canvas);

  const pool = new ParticlePool();
  const bounds: SimulationBounds = { width: 0, height: 0 };

  let dpr = 1;
  let destroyed = false;
  let userPaused = false;
  let hidden = document.visibilityState === 'hidden';
  let reducedMotion = false;
  let rafId: number | null = null;
  let lastTimestamp: number | null = null;
  let dprMediaQuery: MediaQueryList | null = null;
  let reducedMotionQuery: MediaQueryList | null = null;
  let resizeObserver: ResizeObserver | null = null;

  const isMotionReduced = (): boolean => config.respectReducedMotion && reducedMotion;

  const canRun = (): boolean =>
    !destroyed && !userPaused && !hidden && !isMotionReduced() && pool.size > 0;

  const clearCanvas = (): void => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const render = (): void => {
    clearCanvas();

    pool.forEach((particle) => {
      const width = particle.size;
      const height = particle.size * RECT_ASPECT_RATIO;
      ctx.save();
      ctx.translate(particle.x, particle.y);
      ctx.rotate(particle.rotation);
      ctx.fillStyle = particle.color;
      ctx.fillRect(-width * 0.5, -height * 0.5, width, height);
      ctx.restore();
    });
  };

  const stopLoop = (): void => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTimestamp = null;
  };

  const tick = (timestamp: number): void => {
    rafId = null;

    if (!canRun()) {
      lastTimestamp = null;
      return;
    }

    if (lastTimestamp !== null) {
      const dt = (timestamp - lastTimestamp) / 1000;
      pool.step(dt, config.physics, bounds);
    }
    lastTimestamp = timestamp;

    render();

    if (canRun()) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      lastTimestamp = null;
    }
  };

  const startLoop = (): void => {
    if (rafId !== null || !canRun()) {
      return;
    }

    lastTimestamp = null;
    rafId = window.requestAnimationFrame(tick);
  };

  const syncSize = (): void => {
    if (destroyed) {
      return;
    }

    const nextWidth = nonNegativeFinite(canvas.clientWidth);
    const nextHeight = nonNegativeFinite(canvas.clientHeight);
    const nextDpr = getDevicePixelRatio();
    const backingWidth = Math.round(nextWidth * nextDpr);
    const backingHeight = Math.round(nextHeight * nextDpr);
    const resized =
      canvas.width !== backingWidth || canvas.height !== backingHeight || dpr !== nextDpr;

    bounds.width = nextWidth;
    bounds.height = nextHeight;
    dpr = nextDpr;

    if (resized) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (pool.size > 0 && !isMotionReduced()) {
        render();
      }
    }
  };

  const handleResize = (): void => {
    syncSize();
  };

  const handleDprChange = (): void => {
    if (destroyed) {
      return;
    }

    syncSize();
    watchDevicePixelRatio();
  };

  const watchDevicePixelRatio = (): void => {
    if (dprMediaQuery !== null) {
      dprMediaQuery.removeEventListener('change', handleDprChange);
      dprMediaQuery = null;
    }

    if (destroyed || typeof window.matchMedia !== 'function') {
      return;
    }

    const query = window.matchMedia(`(resolution: ${getDevicePixelRatio()}dppx)`);
    if (query && typeof query.addEventListener === 'function') {
      dprMediaQuery = query;
      dprMediaQuery.addEventListener('change', handleDprChange, { once: true });
    }
  };

  const handleVisibilityChange = (): void => {
    if (destroyed) {
      return;
    }

    hidden = document.visibilityState === 'hidden';
    if (hidden) {
      stopLoop();
    } else {
      startLoop();
    }
  };

  const clear = (): void => {
    if (destroyed) {
      return;
    }

    stopLoop();
    pool.clear();
    clearCanvas();
  };

  const handleReducedMotionChange = (event: MediaQueryListEvent): void => {
    if (destroyed) {
      return;
    }

    reducedMotion = event.matches;
    if (isMotionReduced()) {
      clear();
    }
  };

  const fire = (fireOptions?: FireOptions): void => {
    if (destroyed || isMotionReduced()) {
      return;
    }

    const burst = normalizeFireOptions(fireOptions, config.particleCount);
    if (burst.particleCount === 0) {
      return;
    }

    const spawnX = burst.originX * bounds.width;
    const spawnY = burst.originY * bounds.height;
    const halfSpread = burst.spread * 0.5;
    const colors = config.colors;

    for (let i = 0; i < burst.particleCount; i++) {
      const launchAngle = (burst.angle + randomRange(-halfSpread, halfSpread)) * DEG_TO_RAD;
      const launchSpeed = burst.speed * (MIN_SPEED_FACTOR + Math.random() * SPEED_JITTER_RANGE);
      const color = colors[Math.floor(Math.random() * colors.length)] ?? colors[0] ?? '#ff595e';

      pool.spawn({
        x: spawnX,
        y: spawnY,
        vx: Math.cos(launchAngle) * launchSpeed,
        vy: -Math.sin(launchAngle) * launchSpeed,
        rotation: randomRange(0, Math.PI * 2),
        rotationSpeed: randomRange(-MAX_ROTATION_SPEED, MAX_ROTATION_SPEED),
        size: randomRange(MIN_SIZE, MAX_SIZE),
        color,
        lifetime: randomRange(MIN_LIFETIME, MAX_LIFETIME),
      });
    }

    startLoop();
  };

  const pause = (): void => {
    if (destroyed) {
      return;
    }

    userPaused = true;
    stopLoop();
  };

  const resume = (): void => {
    if (destroyed) {
      return;
    }

    userPaused = false;
    startLoop();
  };

  const reset = (): void => {
    if (destroyed) {
      return;
    }

    clear();
    userPaused = false;

    if (config.mode === 'burst') {
      fire();
    }
  };

  const destroy = (): void => {
    if (destroyed) {
      return;
    }

    destroyed = true;
    stopLoop();
    pool.clear();

    if (resizeObserver !== null) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }

    document.removeEventListener('visibilitychange', handleVisibilityChange);

    if (reducedMotionQuery !== null) {
      reducedMotionQuery.removeEventListener('change', handleReducedMotionChange);
      reducedMotionQuery = null;
    }

    if (dprMediaQuery !== null) {
      dprMediaQuery.removeEventListener('change', handleDprChange);
      dprMediaQuery = null;
    }

    canvas.remove();

    if (ownsContainerPosition && container !== undefined) {
      releaseContainerPosition(container);
    }
  };

  if (config.respectReducedMotion && typeof window.matchMedia === 'function') {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (query) {
      reducedMotion = query.matches;
      if (typeof query.addEventListener === 'function') {
        reducedMotionQuery = query;
        reducedMotionQuery.addEventListener('change', handleReducedMotionChange);
      }
    }
  }

  syncSize();
  watchDevicePixelRatio();

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(canvas);
  }

  document.addEventListener('visibilitychange', handleVisibilityChange);

  if (config.mode === 'burst') {
    fire();
  }

  return {
    fire,
    pause,
    resume,
    clear,
    reset,
    destroy,
  };
}
