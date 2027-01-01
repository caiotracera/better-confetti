import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ConfettiController, type ConfettiOptions, createConfetti } from '@/index';
import { DEFAULT_COLORS, DEFAULT_DRAG, DEFAULT_PARTICLE_COUNT } from '@/options';

interface DrawCall {
  x: number;
  y: number;
  rotation: number;
  color: string;
  width: number;
  height: number;
}

interface ClearCall {
  x: number;
  y: number;
  width: number;
  height: number;
  transform: readonly [number, number, number, number, number, number];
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
  clearCalls: ClearCall[];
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
  let currentTransform: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const drawCalls: DrawCall[] = [];
  const clearCalls: ClearCall[] = [];

  const ctx: FakeContext2D = {
    fillStyle: '',
    setTransform: vi.fn((a: number, b: number, c: number, d: number, e: number, f: number) => {
      currentTransform = [a, b, c, d, e, f];
    }),
    clearRect: vi.fn((x: number, y: number, width: number, height: number) => {
      clearCalls.push({
        x,
        y,
        width,
        height,
        transform: [...currentTransform],
      });
    }),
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
    clearCalls,
    resetCalls: () => {
      drawCalls.length = 0;
      clearCalls.length = 0;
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
  let canvasClientWidth: number;
  let canvasClientHeight: number;
  let randomSpy: ReturnType<typeof vi.spyOn>;

  function spawnController(options?: ConfettiOptions | null): ConfettiController {
    const controller = createConfetti(options);
    activeControllers.push(controller);
    return controller;
  }

  function setCanvasSize(width: number, height: number, dpr = 1): void {
    canvasClientWidth = width;
    canvasClientHeight = height;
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
    FakeResizeObserver.instances = [];

    setCanvasSize(800, 600, 1);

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

    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (element: Element) =>
        ({
          position: (element as HTMLElement).style.position || 'static',
        }) as CSSStyleDeclaration,
    );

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

  it('measures the mounted canvas clientWidth/clientHeight and observes the canvas directly', () => {
    // Simulate viewport with scrollbar (innerWidth 1000 vs canvas clientWidth 985)
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 713, configurable: true });
    setCanvasSize(985, 713, 2);

    const viewportConfetti = spawnController({ particleCount: 4 });
    const viewportCanvas = document.body.querySelector('canvas');

    expect(viewportCanvas).not.toBeNull();
    expect(viewportCanvas?.getAttribute('aria-hidden')).toBe('true');
    expect(viewportCanvas?.style.pointerEvents).toBe('none');
    expect(viewportCanvas?.style.position).toBe('fixed');
    expect(viewportCanvas?.width).toBe(1970);
    expect(viewportCanvas?.height).toBe(1426);
    expect(FakeResizeObserver.instances[0]?.observed.has(viewportCanvas as Element)).toBe(true);

    // Container with 20px border: bounding rect is 340x240, canvas client box is 300x200
    const container = document.createElement('div');
    container.style.position = 'relative';
    vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({
      width: 340,
      height: 240,
      top: 0,
      left: 0,
      right: 340,
      bottom: 240,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    document.body.appendChild(container);
    setCanvasSize(300, 200, 1);

    const containerConfetti = spawnController({ container, mode: 'manual' });
    const containerCanvas = container.querySelector('canvas');

    expect(containerCanvas).not.toBeNull();
    expect(containerCanvas?.style.position).toBe('absolute');
    expect(containerCanvas?.width).toBe(300);
    expect(containerCanvas?.height).toBe(200);
    expect(FakeResizeObserver.instances[1]?.observed.has(containerCanvas as Element)).toBe(true);

    viewportConfetti.destroy();
    containerConfetti.destroy();
  });

  it('puts viewport confetti in front by default and accepts an integer zIndex', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const zIndexOf = (options: ConfettiOptions): string | undefined => {
      const controller = spawnController({ mode: 'manual', ...options });
      const value = document.querySelector('canvas')?.style.zIndex;
      controller.destroy();
      return value;
    };

    expect(zIndexOf({})).toBe('9999');
    expect(zIndexOf({ container })).toBe('');
    expect(zIndexOf({ zIndex: -1 })).toBe('-1');
    expect(zIndexOf({ container, zIndex: 5 })).toBe('5');
    expect(zIndexOf({ zIndex: Number.NaN })).toBe('9999');
    expect(zIndexOf({ zIndex: 1.5 })).toBe('9999');
    expect(zIndexOf({ zIndex: 1e21 })).toBe('9999');
  });

  it('sets position: relative on static containers and restores inline position across multiple instances in any destroy order', () => {
    const staticContainer = document.createElement('div');
    document.body.appendChild(staticContainer);

    // Two instances destroyed in FIFO order (a then b)
    const a = spawnController({ container: staticContainer, mode: 'manual' });
    expect(staticContainer.style.position).toBe('relative');

    const b = spawnController({ container: staticContainer, mode: 'manual' });
    expect(staticContainer.style.position).toBe('relative');

    a.destroy();
    expect(staticContainer.style.position).toBe('relative');

    b.destroy();
    expect(staticContainer.style.position).toBe('');

    // Inline `position: static` destroyed in LIFO order (d then c)
    staticContainer.style.position = 'static';
    const c = spawnController({ container: staticContainer, mode: 'manual' });
    const d = spawnController({ container: staticContainer, mode: 'manual' });
    expect(staticContainer.style.position).toBe('relative');

    d.destroy();
    expect(staticContainer.style.position).toBe('relative');

    c.destroy();
    expect(staticContainer.style.position).toBe('static');

    // A position the app set while mounted survives destroy
    const moved = spawnController({ container: staticContainer, mode: 'manual' });
    staticContainer.style.position = 'fixed';
    moved.destroy();
    expect(staticContainer.style.position).toBe('fixed');

    // Non-static container (inline or via stylesheet) is never modified
    const positioned = document.createElement('div');
    positioned.style.position = 'absolute';
    document.body.appendChild(positioned);

    const e = spawnController({ container: positioned, mode: 'manual' });
    expect(positioned.style.position).toBe('absolute');
    e.destroy();
    expect(positioned.style.position).toBe('absolute');

    const cssPositioned = document.createElement('div');
    document.body.appendChild(cssPositioned);
    vi.spyOn(window, 'getComputedStyle').mockReturnValueOnce({
      position: 'relative',
    } as CSSStyleDeclaration);

    const f = spawnController({ container: cssPositioned, mode: 'manual' });
    expect(cssPositioned.style.position).toBe('');
    f.destroy();
    expect(cssPositioned.style.position).toBe('');
  });

  it('returns a no-op controller without touching the DOM for null or non-element container', () => {
    const invalidInputs = [
      null,
      {} as unknown as HTMLElement,
      document.createTextNode('text') as unknown as HTMLElement,
    ];

    for (const container of invalidInputs) {
      const controller = spawnController({ container, mode: 'burst', particleCount: 10 });

      expect(document.body.querySelector('canvas')).toBeNull();
      expect(rafQueue.size).toBe(0);
      expect(() => {
        controller.fire();
        controller.pause();
        controller.resume();
        controller.clear();
        controller.reset();
        controller.destroy();
      }).not.toThrow();
    }
  });

  it('treats createConfetti(null) as default options', () => {
    const controller = spawnController(null);

    expect(document.body.querySelector('canvas')).not.toBeNull();
    expect(rafQueue.size).toBe(1);

    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(DEFAULT_PARTICLE_COUNT);

    controller.destroy();
  });

  it('clears the full physical backing store in identity transform when DPR is fractional', () => {
    // 501 * 1.5 = 751.5 -> backing store rounds to 752; 301 * 1.5 = 451.5 -> 452
    setCanvasSize(501, 301, 1.5);

    const confetti = spawnController({ mode: 'burst', particleCount: 2 });
    const canvas = document.body.querySelector('canvas');
    expect(canvas?.width).toBe(752);
    expect(canvas?.height).toBe(452);

    fakeCtx?.resetCalls();
    stepFrame(16);

    expect(fakeCtx?.clearCalls).toHaveLength(1);
    expect(fakeCtx?.clearCalls[0]).toEqual({
      x: 0,
      y: 0,
      width: 752,
      height: 452,
      transform: [1, 0, 0, 1, 0, 0],
    });
    // Transform restored to DPR before drawing particles
    expect(fakeCtx?.setTransform).toHaveBeenLastCalledWith(1.5, 0, 0, 1.5, 0, 0);

    confetti.destroy();
  });

  it('launches upward for angle 90, honors spread deterministically, and steps exact per-frame dt', () => {
    const confetti = spawnController({
      mode: 'manual',
      gravity: 0,
      wind: 0,
      drag: 0,
      colors: ['#123456'],
    });

    // Math.random = 0.5 => speed factor = 0.55 + 0.5 * 0.6 = 0.85 => speed = 850 px/s
    confetti.fire({
      origin: { x: 0.5, y: 0.5 },
      particleCount: 1,
      angle: 90,
      spread: 0,
      speed: 1000,
    });

    // Frame 0 anchors timestamp and draws initial position (400, 300)
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(1);
    expect(fakeCtx?.drawCalls[0]?.x).toBeCloseTo(400, 9);
    expect(fakeCtx?.drawCalls[0]?.y).toBeCloseTo(300, 9);
    expect(fakeCtx?.drawCalls[0]?.color).toBe('#123456');

    // Frame 1 advances by exact dt = 0.02s => y = 300 - 850 * 0.02 = 283 (strictly upward)
    fakeCtx?.resetCalls();
    stepFrame(20);
    expect(fakeCtx?.drawCalls).toHaveLength(1);
    expect(fakeCtx?.drawCalls[0]?.x).toBeCloseTo(400, 9);
    expect(fakeCtx?.drawCalls[0]?.y).toBeCloseTo(283, 9);

    // Spread check: particle 1 uses angle rand=0 (45° up-right), particle 2 uses angle rand=1 (135° up-left)
    confetti.clear();
    const values = [
      // Particle 1: angle=0, speed=0.5, color=0, rotation=0, rotSpeed=0.5, size=0.5, lifetime=0.5
      0, 0.5, 0, 0, 0.5, 0.5, 0.5,
      // Particle 2: angle=1, speed=0.5, color=0, rotation=0, rotSpeed=0.5, size=0.5, lifetime=0.5
      1, 0.5, 0, 0, 0.5, 0.5, 0.5,
    ];
    let idx = 0;
    randomSpy.mockImplementation(() => values[idx++] ?? 0.5);

    confetti.fire({
      origin: { x: 0.5, y: 0.5 },
      particleCount: 2,
      angle: 90,
      spread: 90,
      speed: 1000,
    });

    stepFrame(16);
    fakeCtx?.resetCalls();
    stepFrame(20);

    const delta = 850 * 0.02 * Math.SQRT1_2;
    expect(fakeCtx?.drawCalls).toHaveLength(2);
    expect(fakeCtx?.drawCalls[0]?.x).toBeCloseTo(400 + delta, 9);
    expect(fakeCtx?.drawCalls[0]?.y).toBeCloseTo(300 - delta, 9);
    expect(fakeCtx?.drawCalls[1]?.x).toBeCloseTo(400 - delta, 9);
    expect(fakeCtx?.drawCalls[1]?.y).toBeCloseTo(300 - delta, 9);

    confetti.destroy();
  });

  it('uses a single rAF, skips rAF for particleCount 0, and clears the canvas on the final death tick', () => {
    const confetti = spawnController({
      mode: 'manual',
      gravity: 0,
      wind: 0,
      drag: 0,
    });

    confetti.fire({ particleCount: 0 });
    expect(rafQueue.size).toBe(0);

    // Spawn near right edge moving fast right so it dies on the very first physics step
    confetti.fire({
      origin: { x: 0.99, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 5000,
    });
    expect(rafQueue.size).toBe(1);

    // Firing again while active does not schedule a second rAF
    confetti.fire({
      origin: { x: 0.99, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 5000,
    });
    expect(rafQueue.size).toBe(1);

    // Frame 0 draws both particles
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(2);
    expect(rafQueue.size).toBe(1);

    // Frame 1: both particles exit right edge and die; canvas must still be cleared and loop stopped
    fakeCtx?.resetCalls();
    stepFrame(20);
    expect(fakeCtx?.clearCalls).toHaveLength(1);
    expect(fakeCtx?.drawCalls).toHaveLength(0);
    expect(rafQueue.size).toBe(0);

    // Next fire restarts the loop
    confetti.fire({ particleCount: 1, speed: 100 });
    expect(rafQueue.size).toBe(1);

    confetti.destroy();
  });

  it('tracks ResizeObserver and DPR changes without killing live particles and removes DPR listener on destroy', () => {
    const confetti = spawnController({
      particleCount: 3,
      gravity: 0,
      drag: 0,
    });
    const canvas = document.body.querySelector('canvas');

    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(3);

    // Resize canvas CSS box via ResizeObserver
    setCanvasSize(640, 480, 1);
    fakeCtx?.resetCalls();
    FakeResizeObserver.instances[0]?.trigger();

    expect(canvas?.width).toBe(640);
    expect(canvas?.height).toBe(480);
    expect(fakeCtx?.drawCalls).toHaveLength(3);

    // Move window to 2x display
    setCanvasSize(640, 480, 2);
    fakeCtx?.resetCalls();
    getMediaQuery('(resolution: 1dppx)').dispatchChange(false);

    expect(canvas?.width).toBe(1280);
    expect(canvas?.height).toBe(960);
    expect(fakeCtx?.drawCalls).toHaveLength(3);

    const twoDppx = getMediaQuery('(resolution: 2dppx)');
    expect(twoDppx.entries).toHaveLength(1);

    // Destroy must detach the active 2dppx listener
    confetti.destroy();
    expect(twoDppx.entries).toHaveLength(0);

    setCanvasSize(640, 480, 3);
    fakeCtx?.setTransform.mockClear();
    twoDppx.dispatchChange(false);
    expect(canvas?.width).toBe(1280);
    expect(fakeCtx?.setTransform).not.toHaveBeenCalled();
  });

  it('does not schedule rAF when created or fired while hidden, resumes without time jump, and preserves user pause', () => {
    // Created while tab is already hidden
    visibilityState = 'hidden';
    const hiddenStart = spawnController({
      mode: 'burst',
      particleCount: 2,
      gravity: 0,
      wind: 0,
      drag: 0,
    });
    expect(rafQueue.size).toBe(0);

    // Calling fire() while hidden queues particles without scheduling rAF
    hiddenStart.fire({ particleCount: 1, angle: 0, spread: 0, speed: 100 });
    expect(rafQueue.size).toBe(0);

    // Returning to visible starts the loop and draws all 3 particles
    setVisibility('visible');
    expect(rafQueue.size).toBe(1);
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(3);
    hiddenStart.destroy();

    // Active animation hidden for 30s resumes without time jump and preserves user pause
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

    stepFrame(16);
    fakeCtx?.resetCalls();
    stepFrame(20);
    // Exact expected x = 80 + 85 * 0.02 = 81.7
    expect(fakeCtx?.drawCalls[0]?.x).toBeCloseTo(81.7, 9);

    setVisibility('hidden');
    expect(rafQueue.size).toBe(0);
    nowMs += 30_000;

    setVisibility('visible');
    expect(rafQueue.size).toBe(1);

    // First frame after return re-anchors timestamp (no jump)
    fakeCtx?.resetCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls[0]?.x).toBeCloseTo(81.7, 9);

    // Next 20ms frame advances by exact 1.7px
    fakeCtx?.resetCalls();
    stepFrame(20);
    expect(fakeCtx?.drawCalls[0]?.x).toBeCloseTo(83.4, 9);

    // User pause survives visibility hide/show
    confetti.pause();
    expect(rafQueue.size).toBe(0);
    setVisibility('hidden');
    setVisibility('visible');
    expect(rafQueue.size).toBe(0);

    confetti.resume();
    expect(rafQueue.size).toBe(1);

    confetti.destroy();
  });

  it('respects prefers-reduced-motion without accumulating particles and clears if enabled mid-animation', () => {
    reducedMotionMatches = true;
    const confetti = spawnController({ mode: 'burst', particleCount: 10 });

    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.fillRect).not.toHaveBeenCalled();

    // Firing while reduced motion is active must not accumulate hidden particles
    confetti.fire({ particleCount: 5 });
    confetti.reset();
    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.fillRect).not.toHaveBeenCalled();

    // Turning OFF reduced motion later must not draw any previously suppressed bursts
    getMediaQuery('(prefers-reduced-motion: reduce)').dispatchChange(false);
    confetti.resume();
    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.fillRect).not.toHaveBeenCalled();

    // New fire after preference is turned off works normally
    confetti.fire({ particleCount: 3 });
    expect(rafQueue.size).toBe(1);
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(3);

    // Turning ON reduced motion mid-animation clears active particles and canvas
    fakeCtx?.resetCalls();
    getMediaQuery('(prefers-reduced-motion: reduce)').dispatchChange(true);
    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.clearCalls).toHaveLength(1);

    confetti.destroy();

    // respectReducedMotion: false ignores the preference
    reducedMotionMatches = true;
    const forced = spawnController({
      mode: 'burst',
      particleCount: 2,
      respectReducedMotion: false,
    });
    expect(rafQueue.size).toBe(1);
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(2);
    forced.destroy();
  });

  it('supports clear, reset, and idempotent destroy with full teardown', () => {
    const docRemoveSpy = vi.spyOn(document, 'removeEventListener');

    const confetti = spawnController({ mode: 'burst', particleCount: 4 });
    expect(rafQueue.size).toBe(1);

    confetti.clear();
    expect(rafQueue.size).toBe(0);
    expect(fakeCtx?.clearRect).toHaveBeenCalled();

    confetti.pause();
    confetti.reset();
    expect(rafQueue.size).toBe(1);

    confetti.destroy();
    expect(document.body.querySelector('canvas')).toBeNull();
    expect(rafQueue.size).toBe(0);
    expect(FakeResizeObserver.instances[0]?.disconnected).toBe(true);
    expect(docRemoveSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(getMediaQuery('(prefers-reduced-motion: reduce)').entries).toHaveLength(0);
    expect(getMediaQuery('(resolution: 1dppx)').entries).toHaveLength(0);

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

    // Manual mode reset does not re-fire
    const manual = spawnController({ mode: 'manual', particleCount: 4 });
    manual.fire();
    expect(rafQueue.size).toBe(1);
    manual.reset();
    expect(rafQueue.size).toBe(0);
    manual.destroy();
  });

  it('returns a safe no-op controller without leaking a canvas when getContext(2d) returns null', () => {
    fakeCtx = null;
    const container = document.createElement('div');
    document.body.appendChild(container);

    const confetti = spawnController({ container, mode: 'burst', particleCount: 10 });

    expect(container.querySelector('canvas')).toBeNull();
    expect(container.style.position).toBe('');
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

  it('sanitizes invalid options including negative drag falling back to DEFAULT_DRAG', () => {
    // Negative drag must match DEFAULT_DRAG exactly
    const negativeDrag = spawnController({
      mode: 'manual',
      gravity: 0,
      wind: 0,
      drag: -5,
    });
    const defaultDrag = spawnController({
      mode: 'manual',
      gravity: 0,
      wind: 0,
      drag: DEFAULT_DRAG,
    });

    negativeDrag.fire({
      origin: { x: 0.1, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 1000,
    });
    defaultDrag.fire({
      origin: { x: 0.1, y: 0.5 },
      particleCount: 1,
      angle: 0,
      spread: 0,
      speed: 1000,
    });

    stepFrame(16);
    for (let i = 0; i < 5; i++) {
      fakeCtx?.resetCalls();
      stepFrame(20);
    }

    expect(fakeCtx?.drawCalls).toHaveLength(2);
    const xFromNegativeDrag = fakeCtx?.drawCalls[0]?.x ?? 0;
    const xFromDefaultDrag = fakeCtx?.drawCalls[1]?.x ?? 0;
    expect(xFromNegativeDrag).toBeCloseTo(xFromDefaultDrag, 9);
    // Must be strictly less than zero-drag distance (80 + 850 * 0.1 = 165)
    expect(xFromNegativeDrag).toBeLessThan(160);

    negativeDrag.destroy();
    defaultDrag.destroy();

    // NaN/Infinity/negatives/empty colors in createConfetti and fire fall back safely
    fakeCtx?.resetCalls();
    const sanitized = spawnController({
      mode: 'burst',
      particleCount: Number.NaN,
      colors: ['', '   '],
      gravity: Number.NaN,
      wind: Number.POSITIVE_INFINITY,
      drag: Number.NaN,
    });

    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(DEFAULT_PARTICLE_COUNT);
    for (const call of fakeCtx?.drawCalls ?? []) {
      expect(DEFAULT_COLORS).toContain(call.color);
    }

    fakeCtx?.resetCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(DEFAULT_PARTICLE_COUNT);
    for (const call of fakeCtx?.drawCalls ?? []) {
      expect(Number.isFinite(call.x)).toBe(true);
      expect(Number.isFinite(call.y)).toBe(true);
      expect(Number.isFinite(call.rotation)).toBe(true);
    }

    sanitized.clear();
    fakeCtx?.resetCalls();
    sanitized.fire({
      origin: { x: Number.NaN, y: Number.POSITIVE_INFINITY },
      particleCount: -10,
      angle: Number.NaN,
      spread: -30,
      speed: Number.POSITIVE_INFINITY,
    });

    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(DEFAULT_PARTICLE_COUNT);

    // Every particle expires cleanly (lifetime = 3.25s with Math.random = 0.5 => 65 steps at 50ms)
    let steps = 0;
    while (rafQueue.size > 0 && steps < 80) {
      stepFrame(50);
      steps++;
    }
    expect(rafQueue.size).toBe(0);

    sanitized.destroy();
  });

  it('never spawns default bursts below height + size so all particles survive the first step', () => {
    const confetti = spawnController({ mode: 'burst', particleCount: 25 });

    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(25);

    fakeCtx?.resetCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(25);

    // Clamped origin y=2 spawns at bottom edge (600) and moves up, surviving step 1
    confetti.clear();
    confetti.fire({
      origin: { x: 0.5, y: 2 },
      particleCount: 5,
      angle: 90,
      spread: 0,
      speed: 500,
    });
    fakeCtx?.resetCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(5);
    expect(fakeCtx?.drawCalls[0]?.y).toBe(600);

    fakeCtx?.resetCalls();
    stepFrame(16);
    expect(fakeCtx?.drawCalls).toHaveLength(5);

    confetti.destroy();
  });
});
