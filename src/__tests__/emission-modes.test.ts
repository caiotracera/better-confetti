import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ConfettiController, type ConfettiOptions, createConfetti } from '@/index';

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
  resetCalls: () => void;
}

interface ListenerEntry {
  listener: (event: MediaQueryListEvent) => void;
  once: boolean;
}

interface FakeMediaQueryList {
  media: string;
  matches: boolean;
  entries: ListenerEntry[];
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
    resetCalls: () => {
      drawCalls.length = 0;
    },
  };

  return ctx;
}

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

async function flushTasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('emission modes and onComplete', () => {
  let fakeCtx: FakeContext2D | null;
  let nextRafId: number;
  let rafQueue: Map<number, FrameRequestCallback>;
  let nowMs: number;
  let reducedMotionMatches: boolean;
  let mediaQueries: Map<string, FakeMediaQueryList>;
  let originalResizeObserver: typeof ResizeObserver | undefined;
  let visibilityState: DocumentVisibilityState;
  let activeControllers: ConfettiController[];
  let canvasClientWidth: number;
  let canvasClientHeight: number;
  let randomSpy: ReturnType<typeof vi.spyOn>;

  function spawnController(options?: ConfettiOptions): ConfettiController {
    const controller = createConfetti(options);
    activeControllers.push(controller);
    return controller;
  }

  function setCanvasSize(width: number, height: number): void {
    canvasClientWidth = width;
    canvasClientHeight = height;
  }

  function setVisibility(state: DocumentVisibilityState): void {
    visibilityState = state;
    document.dispatchEvent(new Event('visibilitychange'));
  }

  function stepFrame(deltaMs: number): number {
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

    const entries: ListenerEntry[] = [];
    const mql: FakeMediaQueryList = {
      media: query,
      matches: query === '(prefers-reduced-motion: reduce)' ? reducedMotionMatches : true,
      entries,
      addEventListener: vi.fn(
        (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: { once?: boolean },
        ) => {
          if (type !== 'change' || typeof listener !== 'function') {
            return;
          }
          const fn = listener as (event: MediaQueryListEvent) => void;
          if (!entries.some((entry) => entry.listener === fn)) {
            entries.push({ listener: fn, once: Boolean(options?.once) });
          }
        },
      ),
      removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
        if (type !== 'change' || typeof listener !== 'function') {
          return;
        }
        const index = entries.findIndex((entry) => entry.listener === listener);
        if (index !== -1) {
          entries.splice(index, 1);
        }
      }),
      dispatchChange(matches: boolean) {
        mql.matches = matches;
        const event = { matches, media: mql.media } as MediaQueryListEvent;
        for (const entry of [...entries]) {
          if (entry.once) {
            const index = entries.indexOf(entry);
            if (index !== -1) {
              entries.splice(index, 1);
            }
          }
          entry.listener(event);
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

    setCanvasSize(800, 600);
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });

    randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);

    Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => canvasClientWidth,
    });
    Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', {
      configurable: true,
      get: () => canvasClientHeight,
    });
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

  it('emits rate * duration within 1 particle across 60/120/240 Hz and irregular frames, stops mid-frame, and ignores pause/hidden time', () => {
    // Tall viewport with gravity 0 so no rain particles exit during the 1s emission window
    setCanvasSize(800, 10_000);

    const runEmissionCount = (frameDeltasMs: number[], rate: number, duration: number): number => {
      fakeCtx?.resetCalls();
      const confetti = spawnController({
        mode: 'rain',
        particleCount: rate,
        duration,
        gravity: 0,
        drag: 0,
      });

      // Frame 0 anchors timestamp
      stepFrame(16);
      for (const delta of frameDeltasMs) {
        fakeCtx?.resetCalls();
        stepFrame(delta);
      }

      const count = fakeCtx?.drawCalls.length ?? 0;
      confetti.destroy();
      return count;
    };

    const rate = 47;
    const duration = 1000;
    const expected = 47;

    const at60 = runEmissionCount(Array(62).fill(1000 / 60), rate, duration);
    const at120 = runEmissionCount(Array(122).fill(1000 / 120), rate, duration);
    const at240 = runEmissionCount(Array(242).fill(1000 / 240), rate, duration);
    // Irregular frames including 90ms (clamped to 50ms) summing > 1000ms of clamped time
    const irregular = runEmissionCount(
      [
        13, 37, 90, 7, 41, 19, 80, 29, 44, 11, 48, 33, 27, 49, 17, 46, 38, 42, 35, 50, 50, 50, 50,
        50, 50, 50, 50, 50,
      ],
      rate,
      duration,
    );

    for (const total of [at60, at120, at240, irregular]) {
      expect(Math.abs(total - expected)).toBeLessThanOrEqual(1);
    }

    // Clamped dt: a single 500ms frame must only emit 50ms worth of particles (100 * 0.05 = 5, not 50)
    expect(runEmissionCount([500], 100, 1000)).toBe(5);

    // Exact mid-frame stop: duration 30ms at 100/s must emit 3 (not 5) during a 50ms frame
    const midFrame = runEmissionCount([50, 50], 100, 30);
    expect(midFrame).toBe(3);

    // Pause and hidden tab must not consume duration
    fakeCtx?.resetCalls();
    const onComplete = vi.fn();
    const pausedConfetti = spawnController({
      mode: 'rain',
      particleCount: 20,
      duration: 1000,
      gravity: 0,
      drag: 0,
      onComplete,
    });

    stepFrame(16); // anchor
    for (let i = 0; i < 10; i++) {
      fakeCtx?.resetCalls();
      stepFrame(50); // 500ms emitted => 10 particles
    }
    expect(fakeCtx?.drawCalls).toHaveLength(10);

    // Pause for 10s
    pausedConfetti.pause();
    nowMs += 10_000;
    pausedConfetti.resume();
    stepFrame(16); // re-anchor

    // Hide tab for 10s
    setVisibility('hidden');
    nowMs += 10_000;
    setVisibility('visible');
    stepFrame(16); // re-anchor

    // Remaining 500ms still emits the other 10 particles (total 20)
    for (let i = 0; i < 12; i++) {
      fakeCtx?.resetCalls();
      stepFrame(50);
    }
    expect(fakeCtx?.drawCalls).toHaveLength(20);
    expect(onComplete).not.toHaveBeenCalled();
    pausedConfetti.destroy();

    // Invalid duration (NaN, negative) falls back to 3000ms
    const fallbackNaN = runEmissionCount(Array(62).fill(50), 10, Number.NaN);
    expect(fallbackNaN).toBe(30);
    const fallbackNeg = runEmissionCount(Array(62).fill(50), 10, -500);
    expect(fallbackNeg).toBe(30);

    // duration: 0 has no effect in burst or manual modes
    fakeCtx?.resetCalls();
    const burstZeroDuration = spawnController({
      mode: 'burst',
      particleCount: 2,
      duration: 0,
      gravity: 0,
      drag: 0,
    });
    expect(rafQueue.size).toBe(1);
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(2);
    burstZeroDuration.destroy();

    // duration: Infinity keeps emitting past 3000ms until clear()
    fakeCtx?.resetCalls();
    const infiniteConfetti = spawnController({
      mode: 'rain',
      particleCount: 10,
      duration: Number.POSITIVE_INFINITY,
      gravity: 0,
      drag: 0,
    });
    stepFrame(16);
    for (let i = 0; i < 100; i++) {
      // 5s of clamped time => 50 particles
      fakeCtx?.resetCalls();
      stepFrame(50);
    }
    expect(fakeCtx?.drawCalls).toHaveLength(50);
    expect(rafQueue.size).toBe(1);
    infiniteConfetti.clear();
    expect(rafQueue.size).toBe(0);
  });

  it('spawns rain above the top edge across the full width and cannons split 50/50 from bottom corners inward', () => {
    // Rain: alternating x across [0, width], y = -size < 0, falling downward
    const rainValues = [
      // Particle 1: x=0 (0), angle=0.5 (270°), speed=0.5, color=0, shape=0, size=0.5 (10), rot=0, rotSpd=0.5, life=0.5
      0,
      0.5, 0.5, 0, 0, 0.5, 0, 0.5, 0.5,
      // Particle 2: x=1 (800), then the same values
      1, 0.5, 0.5, 0, 0, 0.5, 0, 0.5, 0.5,
    ];
    let rainIdx = 0;
    randomSpy.mockImplementation(() => rainValues[rainIdx++] ?? 0.5);

    const rain = spawnController({
      mode: 'rain',
      particleCount: 40,
      duration: 50,
      gravity: 0,
      drag: 0,
    });

    stepFrame(16); // anchor
    fakeCtx?.resetCalls();
    stepFrame(50); // emits 2 particles (40 * 0.05)

    expect(fakeCtx?.drawCalls).toHaveLength(2);
    expect(fakeCtx?.drawCalls[0]?.x).toBe(0);
    expect(fakeCtx?.drawCalls[0]?.y).toBe(-10);
    expect(fakeCtx?.drawCalls[1]?.x).toBe(800);
    expect(fakeCtx?.drawCalls[1]?.y).toBe(-10);

    // Next frame moves both strictly downward
    fakeCtx?.resetCalls();
    stepFrame(50);
    expect(fakeCtx?.drawCalls[0]?.y).toBeGreaterThan(-10);
    expect(fakeCtx?.drawCalls[1]?.y).toBeGreaterThan(-10);
    rain.destroy();

    // Cannons: exact 50/50 split from bottom-left (up-right) and bottom-right (up-left)
    randomSpy.mockReturnValue(0.5);
    const cannons = spawnController({
      mode: 'cannons',
      particleCount: 200,
      duration: 50,
      gravity: 0,
      drag: 0,
    });

    stepFrame(16); // anchor
    fakeCtx?.resetCalls();
    stepFrame(50); // emits 10 particles (5 left, 5 right)

    expect(fakeCtx?.drawCalls).toHaveLength(10);
    const leftCount = fakeCtx?.drawCalls.filter((c) => c.x === 0 && c.y === 600).length;
    const rightCount = fakeCtx?.drawCalls.filter((c) => c.x === 800 && c.y === 600).length;
    expect(leftCount).toBe(5);
    expect(rightCount).toBe(5);

    // Next frame: left particles move right & up; right particles move left & up
    fakeCtx?.resetCalls();
    stepFrame(20);
    const movedFromLeft = fakeCtx?.drawCalls.filter((c) => c.x > 0 && c.x < 400 && c.y < 600);
    const movedFromRight = fakeCtx?.drawCalls.filter((c) => c.x > 400 && c.x < 800 && c.y < 600);
    expect(movedFromLeft).toHaveLength(5);
    expect(movedFromRight).toHaveLength(5);

    cannons.destroy();
  });

  it('reaches about the same share of the height on tall canvases', () => {
    const reach = (height: number, width = 1920): number => {
      setCanvasSize(width, height);
      const confetti = spawnController({ mode: 'cannons', particleCount: 20, duration: 50 });
      fakeCtx?.resetCalls();
      for (let i = 0; i < 40; i++) {
        stepFrame(50);
      }
      confetti.destroy();
      const highest = Math.min(...(fakeCtx?.drawCalls.map((call) => call.y) ?? []));
      return (height - highest) / height;
    };

    expect(reach(600)).toBeCloseTo(0.32, 1);
    expect(reach(1080)).toBeGreaterThan(0.35);
    expect(reach(1440)).toBeGreaterThan(0.35);
    // Small canvases keep the minimum speed
    expect(reach(300)).toBeGreaterThan(0.6);
    // Narrow ones limit it, so particles don't fly out through the other side
    expect(reach(1500, 300)).toBeLessThan(0.25);
  });

  it('keeps a single rAF alive while emitting even with zero particles and stops once emission and particles finish', () => {
    const confetti = spawnController({
      mode: 'rain',
      particleCount: 2, // 1 particle every 500ms
      duration: 1000,
      gravity: 700,
      drag: 2.5,
    });

    expect(rafQueue.size).toBe(1);
    stepFrame(16); // anchor
    expect(rafQueue.size).toBe(1);

    // Early frames have 0 particles yet, but loop stays alive because emitting === true
    fakeCtx?.resetCalls();
    stepFrame(50);
    expect(fakeCtx?.drawCalls).toHaveLength(0);
    expect(rafQueue.size).toBe(1);

    // Firing a burst during rain keeps a single rAF
    confetti.fire({ particleCount: 2 });
    expect(rafQueue.size).toBe(1);

    // Run until emission finishes and all particles leave/expire
    let steps = 0;
    while (rafQueue.size > 0 && steps < 400) {
      stepFrame(50);
      steps++;
    }
    expect(rafQueue.size).toBe(0);

    confetti.destroy();
  });

  it('fires onComplete once per cycle, merges overlapping fire() calls into one cycle, and cancels on clear/destroy', async () => {
    const onComplete = vi.fn();
    const confetti = spawnController({
      mode: 'manual',
      gravity: 0,
      wind: 0,
      drag: 0,
      onComplete,
    });

    // Overlapping fire() calls: fast burst + slower burst = single cycle
    confetti.fire({
      origin: { x: 0.99, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 5000,
    });
    confetti.fire({
      origin: { x: 0.5, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 500,
    });

    stepFrame(16); // anchor
    stepFrame(20); // fast particle exits right edge; slower particle still alive
    expect(onComplete).not.toHaveBeenCalled();

    // fire({ particleCount: 0 }) during an active cycle does NOT prematurely call onComplete
    confetti.fire({ particleCount: 0 });
    await flushTasks();
    expect(onComplete).not.toHaveBeenCalled();

    let steps = 0;
    while (rafQueue.size > 0 && steps < 100) {
      stepFrame(50);
      steps++;
    }

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith();

    // No extra calls after natural completion until another fire/reset
    expect(rafQueue.size).toBe(0);
    expect(onComplete).toHaveBeenCalledTimes(1);

    // Second cycle after fire() triggers onComplete once more
    confetti.fire({
      origin: { x: 0.99, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 5000,
    });
    stepFrame(16);
    stepFrame(20);
    expect(onComplete).toHaveBeenCalledTimes(2);

    // clear() cancels cycle without calling onComplete
    confetti.fire({ particleCount: 5 });
    confetti.clear();
    expect(onComplete).toHaveBeenCalledTimes(2);

    // destroy() cancels cycle without calling onComplete
    confetti.fire({ particleCount: 5 });
    confetti.destroy();
    expect(onComplete).toHaveBeenCalledTimes(2);
  });

  it('stops ongoing emission on clear, restarts continuous mode on reset, and lets fire() add a burst during rain', () => {
    const onComplete = vi.fn();
    const confetti = spawnController({
      mode: 'rain',
      particleCount: 20,
      duration: 500,
      gravity: 0,
      drag: 0,
      onComplete,
    });

    stepFrame(16); // anchor
    stepFrame(50); // 1 rain particle emitted

    // fire() during rain adds a burst to the active pool without breaking the cycle
    confetti.fire({ origin: { x: 0.5, y: 0.5 }, particleCount: 4, speed: 0 });
    fakeCtx?.resetCalls();
    stepFrame(50); // +1 rain particle => 2 rain + 4 burst = 6 live
    expect(fakeCtx?.drawCalls).toHaveLength(6);
    expect(onComplete).not.toHaveBeenCalled();

    // clear() halts emission; resume() must not restart emission
    confetti.clear();
    expect(rafQueue.size).toBe(0);
    confetti.resume();
    expect(rafQueue.size).toBe(0);
    expect(onComplete).not.toHaveBeenCalled();

    // reset() unpauses and restarts rain from scratch for the full duration
    confetti.pause();
    confetti.reset();
    expect(rafQueue.size).toBe(1);
    stepFrame(16); // anchor
    fakeCtx?.resetCalls();
    stepFrame(50);
    expect(fakeCtx?.drawCalls).toHaveLength(1);

    // Run to natural completion
    let steps = 0;
    while (rafQueue.size > 0 && steps < 300) {
      stepFrame(50);
      steps++;
    }
    expect(onComplete).toHaveBeenCalledTimes(1);

    confetti.destroy();
  });

  it('calls onComplete asynchronously for reduced motion and zero-emission cycles, and cancels if cleared/destroyed first', async () => {
    // 1. Reduced motion at creation: burst/rain/cannons complete asynchronously; manual does not
    reducedMotionMatches = true;

    const syncChecks: string[] = [];
    let selfDestructController: ConfettiController | undefined;
    selfDestructController = spawnController({
      mode: 'burst',
      onComplete: () => {
        syncChecks.push('burst');
        selfDestructController?.destroy();
      },
    });
    expect(syncChecks).toEqual([]); // Must NOT be called synchronously during createConfetti
    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.fillRect).not.toHaveBeenCalled();
    await flushTasks();
    expect(syncChecks).toEqual(['burst']);

    const onRainComplete = vi.fn();
    spawnController({ mode: 'rain', onComplete: onRainComplete });
    const onCannonsComplete = vi.fn();
    spawnController({ mode: 'cannons', onComplete: onCannonsComplete });
    const onManualComplete = vi.fn();
    const manual = spawnController({ mode: 'manual', onComplete: onManualComplete });

    expect(onRainComplete).not.toHaveBeenCalled();
    expect(onCannonsComplete).not.toHaveBeenCalled();
    await flushTasks();
    expect(onRainComplete).toHaveBeenCalledTimes(1);
    expect(onCannonsComplete).toHaveBeenCalledTimes(1);
    expect(onManualComplete).not.toHaveBeenCalled();

    // Several fire() calls in a row under reduced motion complete once, asynchronously
    manual.fire();
    manual.fire();
    expect(onManualComplete).not.toHaveBeenCalled();
    await flushTasks();
    expect(onManualComplete).toHaveBeenCalledTimes(1);
    manual.fire();
    await flushTasks();
    expect(onManualComplete).toHaveBeenCalledTimes(2);

    // Firing again from onComplete yields to other tasks instead of freezing the page
    let refires = 0;
    const looping = spawnController({
      mode: 'manual',
      onComplete: () => {
        if (++refires < 1000) {
          looping.fire();
        }
      },
    });
    looping.fire();
    await flushTasks();
    expect(refires).toBeLessThan(5);
    looping.destroy();

    // clear() or destroy() before the pending task cancels pending onComplete
    const cancelledByClear = vi.fn();
    const c1 = spawnController({ mode: 'rain', onComplete: cancelledByClear });
    c1.clear();
    const cancelledByDestroy = vi.fn();
    const c2 = spawnController({ mode: 'burst', onComplete: cancelledByDestroy });
    c2.destroy();
    await flushTasks();
    expect(cancelledByClear).not.toHaveBeenCalled();
    expect(cancelledByDestroy).not.toHaveBeenCalled();

    // 2. Reduced motion turned ON mid-animation clears particles and calls onComplete asynchronously
    reducedMotionMatches = false;
    mediaQueries.clear();
    const onMidReduced = vi.fn();
    const running = spawnController({ mode: 'rain', duration: 3000, onComplete: onMidReduced });
    stepFrame(16);
    stepFrame(50);
    expect(rafQueue.size).toBe(1);

    getMediaQuery('(prefers-reduced-motion: reduce)').dispatchChange(true);
    expect(rafQueue.size).toBe(0);
    expect(onMidReduced).not.toHaveBeenCalled();
    await flushTasks();
    expect(onMidReduced).toHaveBeenCalledTimes(1);

    // Turning reduced motion ON while idle must NOT trigger onComplete
    getMediaQuery('(prefers-reduced-motion: reduce)').dispatchChange(false);
    getMediaQuery('(prefers-reduced-motion: reduce)').dispatchChange(true);
    await flushTasks();
    expect(onMidReduced).toHaveBeenCalledTimes(1);
    running.destroy();

    // 3. Zero-emission cycles (particleCount: 0, duration: 0, including duration: Infinity with rate 0)
    reducedMotionMatches = false;
    mediaQueries.clear();
    const zeroBurst = vi.fn();
    const zeroRainDuration = vi.fn();
    const zeroRainRate = vi.fn();
    const zeroManualFire = vi.fn();

    spawnController({ mode: 'burst', particleCount: 0, onComplete: zeroBurst });
    spawnController({ mode: 'rain', duration: 0, onComplete: zeroRainDuration });
    spawnController({
      mode: 'cannons',
      particleCount: 0,
      duration: Number.POSITIVE_INFINITY,
      onComplete: zeroRainRate,
    });
    const manualZero = spawnController({ mode: 'manual', onComplete: zeroManualFire });
    manualZero.fire({ particleCount: 0 });

    expect(rafQueue.size).toBe(0);
    expect(zeroBurst).not.toHaveBeenCalled();
    expect(zeroRainDuration).not.toHaveBeenCalled();
    expect(zeroRainRate).not.toHaveBeenCalled();
    expect(zeroManualFire).not.toHaveBeenCalled();

    await flushTasks();
    expect(zeroBurst).toHaveBeenCalledTimes(1);
    expect(zeroRainDuration).toHaveBeenCalledTimes(1);
    expect(zeroRainRate).toHaveBeenCalledTimes(1);
    expect(zeroManualFire).toHaveBeenCalledTimes(1);
  });

  it('drops a pending immediate onComplete when a real burst starts, and never repeats it after the cycle ends', async () => {
    const onComplete = vi.fn();
    const confetti = spawnController({ mode: 'manual', onComplete });

    confetti.fire({ particleCount: 0 });
    confetti.fire({ particleCount: 1 });
    await flushTasks();
    expect(onComplete).not.toHaveBeenCalled();

    for (let steps = 0; rafQueue.size > 0 && steps < 300; steps++) {
      stepFrame(50);
    }
    expect(onComplete).toHaveBeenCalledTimes(1);

    getMediaQuery('(prefers-reduced-motion: reduce)').dispatchChange(true);
    await flushTasks();
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('accepts fractional emission rates', () => {
    spawnController({ mode: 'rain', particleCount: 0.5, duration: 4000, gravity: 0, drag: 0 });

    stepFrame(16); // anchor
    for (let i = 0; i < 80; i++) {
      stepFrame(50);
    }
    fakeCtx?.resetCalls();
    stepFrame(1);
    expect(fakeCtx?.drawCalls).toHaveLength(2);
  });

  it('handles re-entrant fire/reset/clear/destroy and thrown errors cleanly inside onComplete', () => {
    // Re-entrant fire() inside onComplete: single rAF, no double call
    let fires = 0;
    let reentrantFire: ConfettiController | undefined;
    const onFireComplete = vi.fn(() => {
      if (fires === 0) {
        fires++;
        reentrantFire?.fire({
          origin: { x: 0.99, y: 0.5 },
          particleCount: 1,
          angle: 0,
          spread: 0,
          speed: 5000,
        });
      }
    });
    reentrantFire = spawnController({
      mode: 'manual',
      gravity: 0,
      drag: 0,
      onComplete: onFireComplete,
    });
    reentrantFire.fire({
      origin: { x: 0.99, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 5000,
    });

    stepFrame(16); // anchor cycle 1
    stepFrame(20); // cycle 1 ends -> onComplete fires cycle 2
    expect(onFireComplete).toHaveBeenCalledTimes(1);
    expect(rafQueue.size).toBe(1);

    stepFrame(16); // anchor cycle 2
    stepFrame(20); // cycle 2 ends
    expect(onFireComplete).toHaveBeenCalledTimes(2);
    expect(rafQueue.size).toBe(0);
    reentrantFire.destroy();

    // Re-entrant reset() inside onComplete
    let resets = 0;
    let reentrantReset: ConfettiController | undefined;
    const onResetComplete = vi.fn(() => {
      if (resets === 0) {
        resets++;
        reentrantReset?.reset();
      }
    });
    reentrantReset = spawnController({
      mode: 'burst',
      particleCount: 1,
      gravity: 0,
      drag: 0,
      onComplete: onResetComplete,
    });
    // Exhaust cycle 1
    stepFrame(16);
    let safety = 0;
    while (onResetComplete.mock.calls.length === 0 && safety < 200) {
      stepFrame(50);
      safety++;
    }
    expect(onResetComplete).toHaveBeenCalledTimes(1);
    expect(rafQueue.size).toBe(1);
    reentrantReset.destroy();

    // Re-entrant destroy() inside onComplete
    let reentrantDestroy: ConfettiController | undefined;
    const onDestroyComplete = vi.fn(() => {
      reentrantDestroy?.destroy();
    });
    reentrantDestroy = spawnController({
      mode: 'manual',
      gravity: 0,
      drag: 0,
      onComplete: onDestroyComplete,
    });
    reentrantDestroy.fire({
      origin: { x: 0.99, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 5000,
    });
    stepFrame(16);
    stepFrame(20);
    expect(onDestroyComplete).toHaveBeenCalledTimes(1);
    expect(rafQueue.size).toBe(0);

    // Throwing inside onComplete propagates the error with engine state already consistent
    const throwing = spawnController({
      mode: 'manual',
      gravity: 0,
      drag: 0,
      onComplete: () => {
        throw new Error('user callback failure');
      },
    });
    throwing.fire({
      origin: { x: 0.99, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 5000,
    });
    stepFrame(16);
    expect(() => stepFrame(20)).toThrow('user callback failure');
    expect(rafQueue.size).toBe(0);
    expect(() => throwing.destroy()).not.toThrow();
  });

  it('never calls onComplete on no-op controllers (invalid container or null 2D context) and ignores non-function onComplete', async () => {
    const onInvalidContainer = vi.fn();
    spawnController({
      container: null,
      mode: 'burst',
      particleCount: 0,
      onComplete: onInvalidContainer,
    });

    fakeCtx = null;
    const onNullContext = vi.fn();
    spawnController({
      mode: 'burst',
      particleCount: 0,
      onComplete: onNullContext,
    });

    await flushTasks();
    expect(onInvalidContainer).not.toHaveBeenCalled();
    expect(onNullContext).not.toHaveBeenCalled();

    // Non-function onComplete is ignored without throwing (both immediate and natural tick completion)
    fakeCtx = createFakeContext2D();
    const badCallback = spawnController({
      mode: 'burst',
      particleCount: 0,
      onComplete: 'not-a-function' as unknown as () => void,
    });
    await expect(flushTasks()).resolves.toBeUndefined();
    badCallback.destroy();

    const badNaturalCallback = spawnController({
      mode: 'manual',
      gravity: 0,
      drag: 0,
      onComplete: 123 as unknown as () => void,
    });
    badNaturalCallback.fire({
      origin: { x: 0.99, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 5000,
    });
    stepFrame(16);
    expect(() => stepFrame(20)).not.toThrow();
    badNaturalCallback.destroy();
  });

  it('ensures rain particles reach the bottom of a 1440px viewport with default physics and still terminate with gravity 0', () => {
    // Worst-case slowest/shortest-lived rain particle spawned at center x (not left edge)
    // Order: x=0.5 (400px), angle=0 (255°), speed=0 (min), color=0, shape=0, size=1 (13px), rot=0, rotSpd=0, life=0 (7s)
    const seq = [0.5, 0, 0, 0, 0, 1, 0, 0, 0];
    let idx = 0;
    randomSpy.mockImplementation(() => seq[idx++] ?? 0);
    setCanvasSize(800, 1440);

    const onDefaultComplete = vi.fn();
    const rainDefault = spawnController({
      mode: 'rain',
      particleCount: 20,
      duration: 50,
      onComplete: onDefaultComplete,
    });

    stepFrame(16); // anchor
    fakeCtx?.resetCalls();
    stepFrame(50); // emits 1 particle
    expect(fakeCtx?.drawCalls).toHaveLength(1);

    let maxY = Number.NEGATIVE_INFINITY;
    let steps = 0;
    while (rafQueue.size > 0 && steps < 200) {
      fakeCtx?.resetCalls();
      stepFrame(50);
      for (const call of fakeCtx?.drawCalls ?? []) {
        if (call.y > maxY) {
          maxY = call.y;
        }
      }
      steps++;
    }

    // Particle must actually reach the bottom of the 1440px viewport before dying
    expect(maxY).toBeGreaterThan(1430);
    expect(onDefaultComplete).toHaveBeenCalledTimes(1);
    rainDefault.destroy();

    // With gravity: 0, finite lifetime still terminates the cycle and calls onComplete
    randomSpy.mockReturnValue(0.5);
    setCanvasSize(800, 10_000);
    const onZeroGravityComplete = vi.fn();
    const rainZeroGravity = spawnController({
      mode: 'rain',
      particleCount: 20,
      duration: 50,
      gravity: 0,
      onComplete: onZeroGravityComplete,
    });

    stepFrame(16);
    let zeroGSteps = 0;
    while (rafQueue.size > 0 && zeroGSteps < 300) {
      stepFrame(50);
      zeroGSteps++;
    }

    expect(rafQueue.size).toBe(0);
    expect(onZeroGravityComplete).toHaveBeenCalledTimes(1);
    rainZeroGravity.destroy();
  });
});
