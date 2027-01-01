import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ConfettiController, type ConfettiOptions, createConfetti } from '@/index';
import { DEFAULT_COLORS, DEFAULT_PARTICLE_COUNT } from '@/options';

interface DrawCall {
  x: number;
  y: number;
  rotation: number;
  color: string;
  width: number;
  height: number;
}

interface FakeContext2D {
  fillStyle: string;
  setTransform: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  save: ReturnType<typeof vi.fn>;
  restore: ReturnType<typeof vi.fn>;
  translate: ReturnType<typeof vi.fn>;
  rotate: ReturnType<typeof vi.fn>;
  fillRect: ReturnType<typeof vi.fn>;
  drawCalls: DrawCall[];
  resetDrawCalls: () => void;
}

interface FakeMediaQueryList {
  media: string;
  matches: boolean;
  listeners: Set<(event: MediaQueryListEvent) => void>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  dispatchChange: (matches: boolean) => void;
}

function createFakeContext2D(): FakeContext2D {
  let currentX = 0;
  let currentY = 0;
  let currentRotation = 0;
  const drawCalls: DrawCall[] = [];

  const ctx: FakeContext2D = {
    fillStyle: '',
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(() => {
      currentX = 0;
      currentY = 0;
      currentRotation = 0;
    }),
    translate: vi.fn((x: number, y: number) => {
      currentX = x;
      currentY = y;
    }),
    rotate: vi.fn((angle: number) => {
      currentRotation = angle;
    }),
    fillRect: vi.fn((_x: number, _y: number, width: number, height: number) => {
      drawCalls.push({
        x: currentX,
        y: currentY,
        rotation: currentRotation,
        color: ctx.fillStyle,
        width,
        height,
      });
    }),
    drawCalls,
    resetDrawCalls: () => {
      drawCalls.length = 0;
    },
  };

  return ctx;
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];

  readonly callback: ResizeObserverCallback;
  readonly observed = new Set<Element>();
  disconnected = false;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.observed.add(target);
  }

  unobserve(target: Element): void {
    this.observed.delete(target);
  }

  disconnect(): void {
    this.disconnected = true;
    this.observed.clear();
  }

  trigger(): void {
    if (!this.disconnected) {
      this.callback([], this as unknown as ResizeObserver);
    }
  }
}

describe('createConfetti', () => {
  let fakeCtx: FakeContext2D | null;
  let nextRafId: number;
  let rafQueue: Map<number, FrameRequestCallback>;
  let nowMs: number;
  let reducedMotionMatches: boolean;
  let mediaQueries: Map<string, FakeMediaQueryList>;
  let originalResizeObserver: typeof ResizeObserver | undefined;
  let visibilityState: DocumentVisibilityState;
  let activeControllers: ConfettiController[];

  function spawnController(options?: ConfettiOptions): ConfettiController {
    const controller = createConfetti(options);
    activeControllers.push(controller);
    return controller;
  }

  function setViewport(width: number, height: number, dpr = 1): void {
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
    Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
  }

  function setVisibility(state: DocumentVisibilityState): void {
    visibilityState = state;
    document.dispatchEvent(new Event('visibilitychange'));
  }

  function stepFrame(deltaMs = 16): number {
    nowMs += deltaMs;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, callback] of entries) {
      callback(nowMs);
    }
    return entries.length;
  }

  function getMediaQuery(query: string): FakeMediaQueryList {
    const existing = mediaQueries.get(query);
    if (existing) {
      return existing;
    }

    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const mql: FakeMediaQueryList = {
      media: query,
      matches: query === '(prefers-reduced-motion: reduce)' ? reducedMotionMatches : true,
      listeners,
      addEventListener: vi.fn(
        (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: { once?: boolean },
        ) => {
          if (type !== 'change' || typeof listener !== 'function') {
            return;
          }
          if (options?.once) {
            const wrapped = (event: MediaQueryListEvent) => {
              listeners.delete(wrapped);
              listener(event);
            };
            listeners.add(wrapped);
          } else {
            listeners.add(listener as (event: MediaQueryListEvent) => void);
          }
        },
      ),
      removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        if (type !== 'change') {
          return;
        }
        listeners.delete(listener as (event: MediaQueryListEvent) => void);
        // Also clear once-wrappers if any remain when removing by identity
        if (mql.media.includes('dppx')) {
          listeners.clear();
        }
      }),
      dispatchChange(matches: boolean) {
        mql.matches = matches;
        const event = { matches, media: mql.media } as MediaQueryListEvent;
        for (const listener of Array.from(listeners)) {
          listener(event);
        }
      },
    };

    mediaQueries.set(query, mql);
    return mql;
  }

  beforeEach(() => {
    document.body.innerHTML = '';
    fakeCtx = createFakeContext2D();
    nextRafId = 1;
    rafQueue = new Map();
    nowMs = 1000;
    reducedMotionMatches = false;
    mediaQueries = new Map();
    visibilityState = 'visible';
    activeControllers = [];
    FakeResizeObserver.instances = [];

    setViewport(800, 600, 1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    });

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((contextId: string) => {
      return contextId === '2d' ? fakeCtx : null;
    }) as unknown as HTMLCanvasElement['getContext']);

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    });

    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id: number) => {
      rafQueue.delete(id);
    });

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => getMediaQuery(query)),
    });

    originalResizeObserver = globalThis.ResizeObserver;
    globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    for (const controller of activeControllers) {
      controller.destroy();
    }
    activeControllers = [];
    vi.restoreAllMocks();
    if (originalResizeObserver !== undefined) {
      globalThis.ResizeObserver = originalResizeObserver;
    }
    document.body.innerHTML = '';
  });

  it('mounts a fixed full-viewport canvas with accessibility and pointer attributes in burst mode', () => {
    setViewport(1000, 500, 2);

    const confetti = spawnController({ particleCount: 5 });
    const canvas = document.body.querySelector('canvas');

    expect(canvas).not.toBeNull();
    expect(canvas?.getAttribute('aria-hidden')).toBe('true');
    expect(canvas?.style.pointerEvents).toBe('none');
    expect(canvas?.style.position).toBe('fixed');
    expect(canvas?.width).toBe(2000);
    expect(canvas?.height).toBe(1000);
    expect(fakeCtx?.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);

    // Burst mode schedules a single rAF and draws 5 rotated rectangles in CSS coordinates
    expect(rafQueue.size).toBe(1);
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(5);
    for (const call of fakeCtx?.drawCalls ?? []) {
      expect(call.x).toBe(500);
      expect(call.y).toBe(300);
      expect(DEFAULT_COLORS).toContain(call.color);
      expect(call.width).toBeGreaterThan(0);
      expect(call.height).toBeGreaterThan(0);
    }

    confetti.destroy();
  });

  it('mounts an absolute canvas inside a container without modifying container styles', () => {
    const container = document.createElement('div');
    container.style.position = 'relative';
    container.style.border = '1px solid red';
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      width: 400,
      height: 300,
      top: 0,
      left: 0,
      right: 400,
      bottom: 300,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    document.body.appendChild(container);
    const originalStyle = container.getAttribute('style');

    const confetti = spawnController({ container, mode: 'manual' });
    const canvas = container.querySelector('canvas');

    expect(canvas).not.toBeNull();
    expect(canvas?.style.position).toBe('absolute');
    expect(canvas?.style.pointerEvents).toBe('none');
    expect(canvas?.getAttribute('aria-hidden')).toBe('true');
    expect(canvas?.width).toBe(400);
    expect(canvas?.height).toBe(300);
    expect(container.getAttribute('style')).toBe(originalStyle);
    expect(rafQueue.size).toBe(0);

    confetti.destroy();
  });

  it('respects manual mode, custom fire options, and runs a single rAF that stops when idle', () => {
    const confetti = spawnController({
      mode: 'manual',
      gravity: 0,
      wind: 0,
      drag: 0,
      colors: ['#123456'],
    });

    expect(rafQueue.size).toBe(0);

    confetti.fire({
      origin: { x: 0.25, y: 0.5 },
      particleCount: 2,
      angle: 0,
      spread: 0,
      speed: 2000,
    });
    expect(rafQueue.size).toBe(1);

    // Firing again while already running does not create a second rAF
    confetti.fire({
      origin: { x: 0.25, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 2000,
    });
    expect(rafQueue.size).toBe(1);

    // First tick records timestamp and renders initial spawn positions
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(3);
    expect(fakeCtx?.drawCalls[0]?.x).toBeCloseTo(200, 6);
    expect(fakeCtx?.drawCalls[0]?.y).toBeCloseTo(300, 6);
    expect(fakeCtx?.drawCalls[0]?.color).toBe('#123456');

    // Step until all fast particles exit right edge (> 800 + size)
    let safety = 0;
    while (rafQueue.size > 0 && safety < 100) {
      fakeCtx?.resetDrawCalls();
      stepFrame(50);
      safety++;
    }

    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.drawCalls).toHaveLength(0);

    // Subsequent fire restarts the loop cleanly
    confetti.fire({ particleCount: 1, speed: 100 });
    expect(rafQueue.size).toBe(1);

    confetti.destroy();
  });

  it('tracks container ResizeObserver and devicePixelRatio changes without killing live particles', () => {
    const container = document.createElement('div');
    let width = 400;
    let height = 300;
    vi.spyOn(container, 'getBoundingClientRect').mockImplementation(() => ({
      width,
      height,
      top: 0,
      left: 0,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }));
    document.body.appendChild(container);

    const confetti = spawnController({
      container,
      particleCount: 4,
      gravity: 0,
      drag: 0,
    });
    const canvas = container.querySelector('canvas');

    // Initial render
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(4);

    // Trigger ResizeObserver with new dimensions
    width = 640;
    height = 480;
    fakeCtx?.resetDrawCalls();
    FakeResizeObserver.instances[0]?.trigger();

    expect(canvas?.width).toBe(640);
    expect(canvas?.height).toBe(480);
    // Live particles survived resize and were redrawn
    expect(fakeCtx?.drawCalls).toHaveLength(4);

    // Simulate moving window to a 2x display
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    fakeCtx?.resetDrawCalls();
    getMediaQuery('(resolution: 1dppx)').dispatchChange(false);

    expect(canvas?.width).toBe(1280);
    expect(canvas?.height).toBe(960);
    expect(fakeCtx?.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0);
    expect(fakeCtx?.drawCalls).toHaveLength(4);

    // Simulate moving back to 1.5x display (verifies re-armed listener for 2dppx)
    Object.defineProperty(window, 'devicePixelRatio', { value: 1.5, configurable: true });
    getMediaQuery('(resolution: 2dppx)').dispatchChange(false);

    expect(canvas?.width).toBe(960);
    expect(canvas?.height).toBe(720);
    expect(fakeCtx?.setTransform).toHaveBeenLastCalledWith(1.5, 0, 0, 1.5, 0, 0);

    confetti.destroy();
  });

  it('pauses when hidden, resumes without a time jump, and preserves user pause across visibility changes', () => {
    const confetti = spawnController({
      mode: 'manual',
      gravity: 0,
      wind: 0,
      drag: 0,
    });

    confetti.fire({
      origin: { x: 0.1, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 100,
    });

    // Frame 0 records timestamp; Frame 1 steps 20ms
    stepFrame(16);
    fakeCtx?.resetDrawCalls();
    stepFrame(20);
    const xBeforeHide = fakeCtx?.drawCalls[0]?.x ?? 0;
    expect(xBeforeHide).toBeGreaterThan(80);

    // Hide tab for 30 seconds
    setVisibility('hidden');
    expect(rafQueue.size).toBe(0);
    nowMs += 30_000;

    // Show tab: loop restarts, first frame re-anchors timestamp without stepping
    setVisibility('visible');
    expect(rafQueue.size).toBe(1);

    fakeCtx?.resetDrawCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(1);
    expect(fakeCtx?.drawCalls[0]?.x).toBeCloseTo(xBeforeHide, 9);

    // Next normal frame advances by just 20ms (not 30s)
    fakeCtx?.resetDrawCalls();
    stepFrame(20);
    const xAfterReturn = fakeCtx?.drawCalls[0]?.x ?? 0;
    expect(xAfterReturn - xBeforeHide).toBeGreaterThan(0);
    expect(xAfterReturn - xBeforeHide).toBeLessThan(5);

    // User pauses; hiding and showing tab must NOT resume
    confetti.pause();
    expect(rafQueue.size).toBe(0);
    setVisibility('hidden');
    setVisibility('visible');
    expect(rafQueue.size).toBe(0);

    // Explicit resume restarts the loop
    confetti.resume();
    expect(rafQueue.size).toBe(1);

    confetti.destroy();
  });

  it('respects prefers-reduced-motion on init and clears active particles if enabled mid-animation', () => {
    reducedMotionMatches = true;
    const suppressed = spawnController({ mode: 'burst', particleCount: 10 });

    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.fillRect).not.toHaveBeenCalled();

    suppressed.fire({ particleCount: 10 });
    suppressed.reset();
    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.fillRect).not.toHaveBeenCalled();
    suppressed.destroy();

    // Respect disabled -> animates even when prefers-reduced-motion is active
    const forced = spawnController({
      mode: 'burst',
      particleCount: 3,
      respectReducedMotion: false,
    });
    expect(rafQueue.size).toBe(1);
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(3);
    forced.destroy();

    // Start normally, then enable prefers-reduced-motion mid-animation
    reducedMotionMatches = false;
    mediaQueries.clear();
    fakeCtx?.clearRect.mockClear();
    fakeCtx?.resetDrawCalls();

    const active = spawnController({ mode: 'burst', particleCount: 5 });
    expect(rafQueue.size).toBe(1);
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(5);

    fakeCtx?.clearRect.mockClear();
    getMediaQuery('(prefers-reduced-motion: reduce)').dispatchChange(true);

    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.clearRect).toHaveBeenCalledTimes(1);

    // Firing while reduced motion is active stays silent
    active.fire({ particleCount: 5 });
    expect(rafQueue.size).toBe(0);
    active.destroy();
  });

  it('supports clear, reset, and idempotent destroy with full listener and DOM teardown', () => {
    const windowRemoveSpy = vi.spyOn(window, 'removeEventListener');
    const docRemoveSpy = vi.spyOn(document, 'removeEventListener');

    const confetti = spawnController({ mode: 'burst', particleCount: 4 });
    expect(rafQueue.size).toBe(1);

    // clear removes particles and stops loop
    confetti.clear();
    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.clearRect).toHaveBeenCalled();

    // reset after pause unpauses and re-fires in burst mode
    confetti.pause();
    confetti.reset();
    expect(rafQueue.size).toBe(1);

    // destroy tears down canvas, rAF, ResizeObserver, and all listeners
    confetti.destroy();
    expect(document.body.querySelector('canvas')).toBeNull();
    expect(rafQueue.size).toBe(0);
    expect(FakeResizeObserver.instances[0]?.disconnected).toBe(true);
    expect(windowRemoveSpy).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(docRemoveSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(
      getMediaQuery('(prefers-reduced-motion: reduce)').removeEventListener,
    ).toHaveBeenCalled();
    expect(getMediaQuery('(resolution: 1dppx)').removeEventListener).toHaveBeenCalled();

    // Calling destroy again and any method afterwards is a no-op
    expect(() => {
      confetti.destroy();
      confetti.fire({ particleCount: 10 });
      confetti.pause();
      confetti.resume();
      confetti.clear();
      confetti.reset();
    }).not.toThrow();
    expect(rafQueue.size).toBe(0);
  });

  it('does not re-fire on reset when mode is manual', () => {
    const confetti = spawnController({ mode: 'manual', particleCount: 4 });
    confetti.fire();
    expect(rafQueue.size).toBe(1);

    confetti.reset();
    expect(rafQueue.size).toBe(0);

    confetti.destroy();
  });

  it('returns a safe no-op controller without leaking a canvas when getContext(2d) returns null', () => {
    fakeCtx = null;

    const confetti = spawnController({ mode: 'burst', particleCount: 10 });

    expect(document.body.querySelector('canvas')).toBeNull();
    expect(rafQueue.size).toBe(0);
    expect(() => {
      confetti.fire();
      confetti.pause();
      confetti.resume();
      confetti.clear();
      confetti.reset();
      confetti.destroy();
    }).not.toThrow();
  });

  it('sanitizes invalid config and fire options so NaN/Infinity/negatives/empty colors fall back safely', () => {
    const confetti = spawnController({
      mode: 'burst',
      particleCount: Number.NaN,
      colors: ['', '   '],
      gravity: Number.NaN,
      wind: Number.POSITIVE_INFINITY,
      drag: -5,
    });

    // Frame 0 renders initial spawn with default particleCount and default palette
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(DEFAULT_PARTICLE_COUNT);
    for (const call of fakeCtx?.drawCalls ?? []) {
      expect(Number.isFinite(call.x)).toBe(true);
      expect(Number.isFinite(call.y)).toBe(true);
      expect(DEFAULT_COLORS).toContain(call.color);
    }

    // Frame 1 applies physics (gravity, wind, drag) — all positions must remain finite
    fakeCtx?.resetDrawCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(DEFAULT_PARTICLE_COUNT);
    for (const call of fakeCtx?.drawCalls ?? []) {
      expect(Number.isFinite(call.x)).toBe(true);
      expect(Number.isFinite(call.y)).toBe(true);
      expect(Number.isFinite(call.rotation)).toBe(true);
    }

    // Invalid fire options also fall back cleanly without creating NaN/immortal particles
    confetti.clear();
    fakeCtx?.resetDrawCalls();
    confetti.fire({
      origin: { x: Number.NaN, y: Number.POSITIVE_INFINITY },
      particleCount: -10,
      angle: Number.NaN,
      spread: -30,
      speed: Number.POSITIVE_INFINITY,
    });

    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(DEFAULT_PARTICLE_COUNT);
    fakeCtx?.resetDrawCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls.length).toBeGreaterThan(0);
    for (const call of fakeCtx?.drawCalls ?? []) {
      expect(Number.isFinite(call.x)).toBe(true);
      expect(Number.isFinite(call.y)).toBe(true);
    }

    // Every particle must die within max lifetime (4s => <= 90 steps at 50ms)
    let steps = 0;
    while (rafQueue.size > 0 && steps < 120) {
      stepFrame(50);
      steps++;
    }
    expect(rafQueue.size).toBe(0);

    confetti.destroy();
  });

  it('never spawns default bursts below height + size so particles survive the first step', () => {
    const confetti = spawnController({
      mode: 'burst',
      particleCount: 25,
    });

    // Frame 0 renders spawned positions; Frame 1 steps physics once
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(25);

    fakeCtx?.resetDrawCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(25);

    // Clamped origin y=2 spawns at bottom edge (height), not below height + size
    confetti.clear();
    confetti.fire({
      origin: { x: 0.5, y: 2 },
      particleCount: 5,
      angle: 90,
      spread: 0,
      speed: 500,
    });
    fakeCtx?.resetDrawCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(5);
    expect(fakeCtx?.drawCalls[0]?.y).toBe(600);

    fakeCtx?.resetDrawCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(5);

    confetti.destroy();
  });
});
