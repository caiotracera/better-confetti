import {
  type ConfettiController,
  type ConfettiOptions,
  type FireOptions,
  normalizeConfettiOptions,
  normalizeFireOptions,
} from '@/options';
import type { SimulationBounds } from '@/particle';
import { clampDeltaTime } from '@/physics';
import { ParticlePool } from '@/pool';
import { createShapeRenderer, shapeMarginFactor, shapeSizeFactor } from '@/shapes';

const DEG_TO_RAD = Math.PI / 180;
const MIN_SIZE = 7;
const MAX_SIZE = 13;
const MIN_LIFETIME = 2.5;
const MAX_LIFETIME = 4;
const RAIN_ANGLE = 270;
const RAIN_SPREAD = 30;
const RAIN_SPEED = 180;
const RAIN_MIN_LIFETIME = 7;
const RAIN_MAX_LIFETIME = 9;
const CANNON_LEFT_ANGLE = 60;
const CANNON_RIGHT_ANGLE = 120;
const CANNON_SPREAD = 40;
const CANNON_MIN_SPEED = 1200;
/** Launch speed per pixel of canvas height, so the reach keeps up with tall screens. */
const CANNON_SPEED_PER_HEIGHT = 2;
/** Caps the speed on narrow canvases, where particles would leave through the other side. */
const CANNON_SPEED_PER_WIDTH = 5;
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
 * Safe to import and invoke in SSR environments: returns a no-op controller (which never invokes
 * `onComplete`) when `window`, `document`, a valid mount target, or a 2D canvas context is
 * unavailable.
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
  canvas.style.zIndex = config.zIndex === undefined ? '' : String(config.zIndex);
  canvas.style.top = '0';
  canvas.style.left = '0';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  mountTarget.appendChild(canvas);

  const pool = new ParticlePool();
  const drawParticle = createShapeRenderer(ctx, config.shapes, config.drawShape);
  const marginFactors = config.shapes.map((shape) => shapeMarginFactor(ctx, shape));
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

  let emitting = false;
  let emissionRemaining = 0;
  let emissionCarry = 0;
  let cannonSide: 0 | 1 = 0;
  let cycleActive = false;
  let cycleToken = 0;

  const isMotionReduced = (): boolean => config.respectReducedMotion && reducedMotion;

  const hasWork = (): boolean => emitting || pool.size > 0;

  const canRun = (): boolean =>
    !destroyed && !userPaused && !hidden && !isMotionReduced() && hasWork();

  const stopEmission = (): void => {
    emitting = false;
    emissionRemaining = 0;
    emissionCarry = 0;
    cannonSide = 0;
  };

  const scheduleImmediateComplete = (): void => {
    if (config.onComplete === undefined) {
      return;
    }

    // A new token replaces any pending call, so several `fire()` in a row complete once
    const token = ++cycleToken;
    // A task, not a microtask: an `onComplete` that fires again must not starve the event loop
    setTimeout(() => {
      if (destroyed || token !== cycleToken) {
        return;
      }

      config.onComplete?.();
    }, 0);
  };

  const clearCanvas = (): void => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const render = (): void => {
    clearCanvas();

    pool.forEach((particle) => {
      ctx.save();
      try {
        ctx.translate(particle.x, particle.y);
        ctx.rotate(particle.rotation);
        ctx.fillStyle = particle.color;
        drawParticle(particle, dpr);
      } finally {
        // `drawShape` is user code and may throw
        ctx.restore();
      }
    });
  };

  const stopLoop = (): void => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTimestamp = null;
  };

  const spawnParticles = (
    x: number,
    /** `null` places each particle just above the top edge. */
    y: number | null,
    count: number,
    angle: number,
    spread: number,
    speed: number,
    minLifetime: number,
    maxLifetime: number,
  ): void => {
    const halfSpread = spread * 0.5;
    const { colors, shapes } = config;
    const halfRotation = config.rotationRange * 0.5 * DEG_TO_RAD;
    const maxSpin = config.rotationSpeed * DEG_TO_RAD;

    for (let i = 0; i < count; i++) {
      const launchAngle = (angle + randomRange(-halfSpread, halfSpread)) * DEG_TO_RAD;
      const launchSpeed = speed * (MIN_SPEED_FACTOR + Math.random() * SPEED_JITTER_RANGE);
      const color = colors[Math.floor(Math.random() * colors.length)] ?? colors[0] ?? '#ff595e';
      const shapeIndex = Math.floor(Math.random() * shapes.length);
      const size = randomRange(MIN_SIZE, MAX_SIZE) * shapeSizeFactor(shapes[shapeIndex]);
      const margin = size * (marginFactors[shapeIndex] ?? 1);

      pool.spawn({
        x,
        y: y ?? -margin,
        vx: Math.cos(launchAngle) * launchSpeed,
        vy: -Math.sin(launchAngle) * launchSpeed,
        rotation: randomRange(-halfRotation, halfRotation),
        rotationSpeed: randomRange(-maxSpin, maxSpin),
        size,
        margin,
        color,
        shapeIndex,
        lifetime: randomRange(minLifetime, maxLifetime),
      });
    }
  };

  const emitForStep = (safeDt: number): void => {
    if (!emitting) {
      return;
    }

    const emitDt = Math.min(safeDt, emissionRemaining);
    if (Number.isFinite(emissionRemaining)) {
      emissionRemaining = Math.max(0, emissionRemaining - emitDt);
    }

    emissionCarry += config.particleCount * emitDt;
    const count = Math.floor(emissionCarry + 1e-9);
    emissionCarry = Math.max(0, emissionCarry - count);

    if (config.mode === 'rain') {
      for (let i = 0; i < count; i++) {
        spawnParticles(
          randomRange(0, bounds.width),
          null,
          1,
          RAIN_ANGLE,
          RAIN_SPREAD,
          RAIN_SPEED,
          RAIN_MIN_LIFETIME,
          RAIN_MAX_LIFETIME,
        );
      }
    } else if (config.mode === 'cannons') {
      const speed = Math.max(
        CANNON_MIN_SPEED,
        Math.min(bounds.height * CANNON_SPEED_PER_HEIGHT, bounds.width * CANNON_SPEED_PER_WIDTH),
      );
      for (let i = 0; i < count; i++) {
        const isLeft = cannonSide === 0;
        cannonSide = isLeft ? 1 : 0;
        spawnParticles(
          isLeft ? 0 : bounds.width,
          bounds.height,
          1,
          isLeft ? CANNON_LEFT_ANGLE : CANNON_RIGHT_ANGLE,
          CANNON_SPREAD,
          speed,
          MIN_LIFETIME,
          MAX_LIFETIME,
        );
      }
    }

    if (emissionRemaining <= 0) {
      stopEmission();
    }
  };

  const finishTick = (): void => {
    // `drawShape` may have called a method that already scheduled the next frame
    if (rafId !== null) {
      return;
    }

    if (canRun()) {
      rafId = window.requestAnimationFrame(tick);
      return;
    }

    lastTimestamp = null;

    if (!destroyed && cycleActive && !hasWork()) {
      cycleActive = false;
      config.onComplete?.();
    }
  };

  const tick = (timestamp: number): void => {
    rafId = null;

    if (!canRun()) {
      lastTimestamp = null;
      return;
    }

    if (lastTimestamp !== null) {
      const safeDt = clampDeltaTime((timestamp - lastTimestamp) / 1000);
      if (safeDt > 0) {
        pool.step(safeDt, config.physics, bounds);
        emitForStep(safeDt);
      }
    }
    lastTimestamp = timestamp;

    try {
      render();
    } finally {
      // A throwing `drawShape` must not freeze the animation or skip `onComplete`
      finishTick();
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

    // First, because `syncSize` can run a throwing `drawShape`
    watchDevicePixelRatio();
    syncSize();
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
    stopEmission();
    cycleActive = false;
    cycleToken++;
    pool.clear();
    clearCanvas();
  };

  const handleReducedMotionChange = (event: MediaQueryListEvent): void => {
    if (destroyed) {
      return;
    }

    reducedMotion = event.matches;
    if (isMotionReduced()) {
      const wasActive = cycleActive;
      clear();
      if (wasActive) {
        scheduleImmediateComplete();
      }
    }
  };

  const fire = (fireOptions?: FireOptions): void => {
    if (destroyed) {
      return;
    }

    if (isMotionReduced()) {
      scheduleImmediateComplete();
      return;
    }

    const burst = normalizeFireOptions(fireOptions, config.particleCount);
    if (burst.particleCount === 0) {
      if (!hasWork()) {
        scheduleImmediateComplete();
      }
      return;
    }

    spawnParticles(
      burst.originX * bounds.width,
      burst.originY * bounds.height,
      burst.particleCount,
      burst.angle,
      burst.spread,
      burst.speed,
      MIN_LIFETIME,
      MAX_LIFETIME,
    );

    cycleActive = true;
    cycleToken++;
    startLoop();
  };

  const startMode = (): void => {
    if (config.mode === 'manual') {
      return;
    }

    if (config.mode === 'burst') {
      fire();
      return;
    }

    if (isMotionReduced() || config.particleCount === 0 || config.duration === 0) {
      scheduleImmediateComplete();
      return;
    }

    emitting = true;
    emissionRemaining = config.duration / 1000;
    emissionCarry = 0;
    cannonSide = 0;
    cycleActive = true;
    cycleToken++;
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
    startMode();
  };

  const destroy = (): void => {
    if (destroyed) {
      return;
    }

    destroyed = true;
    stopLoop();
    stopEmission();
    cycleActive = false;
    cycleToken++;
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

  startMode();

  return {
    fire,
    pause,
    resume,
    clear,
    reset,
    destroy,
  };
}
