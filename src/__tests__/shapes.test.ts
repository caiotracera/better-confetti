import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ConfettiController,
  type ConfettiOptions,
  createConfetti,
  type ShapeParticle,
} from '@/index';

function createFakeContext() {
  return {
    fillStyle: '',
    font: '',
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 100 })),
    drawImage: vi.fn(),
  };
}

type FakeContext = ReturnType<typeof createFakeContext>;

describe('shapes', () => {
  /** One context per canvas: the first is the main one, the rest are cached sprites. */
  let contexts: FakeContext[];
  let controllers: ConfettiController[];
  let frames: FrameRequestCallback[];
  let now: number;
  let randomSpy: ReturnType<typeof vi.spyOn>;
  let resize: () => void;

  const main = (): FakeContext => contexts[0] as FakeContext;

  function spawn(options: ConfettiOptions): ConfettiController {
    const controller = createConfetti({ particleCount: 1, gravity: 0, drag: 0, ...options });
    controllers.push(controller);
    return controller;
  }

  function step(deltaMs: number): void {
    now += deltaMs;
    const pending = frames;
    frames = [];
    for (const frame of pending) {
      frame(now);
    }
  }

  beforeEach(() => {
    contexts = [];
    controllers = [];
    frames = [];
    now = 1000;
    randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5); // size 10, no spin, upright
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
    vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(600);

    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );

    const byCanvas = new WeakMap<HTMLCanvasElement, FakeContext>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      let ctx = byCanvas.get(this);
      if (ctx === undefined) {
        ctx = createFakeContext();
        byCanvas.set(this, ctx);
        contexts.push(ctx);
      }
      return ctx as never;
    } as never);

    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
      frames = [];
    });
  });

  afterEach(() => {
    for (const controller of controllers) {
      controller.destroy();
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('draws each built-in shape at the particle size', () => {
    spawn({ shapes: ['rect'] });
    step(16);
    expect(main().fillRect).toHaveBeenLastCalledWith(-5, -2.75, 10, 5.5);

    contexts = [];
    spawn({ shapes: ['strip'] });
    step(16);
    expect(main().fillRect).toHaveBeenLastCalledWith(-8, -1.5, 16, 3);

    contexts = [];
    spawn({ shapes: ['circle'] });
    step(16);
    expect(main().arc).toHaveBeenLastCalledWith(0, 0, 4, 0, Math.PI * 2);
    expect(main().fill).toHaveBeenCalledTimes(1);
    expect(main().fillRect).not.toHaveBeenCalled();

    contexts = [];
    spawn({ shapes: ['star'] });
    step(16);
    expect(main().lineTo).toHaveBeenCalledTimes(10);
    const radii = main().lineTo.mock.calls.map(([x, y]) => Math.hypot(x, y));
    expect(radii[0]).toBeCloseTo(6, 9);
    expect(radii[1]).toBeCloseTo(2.7, 9);
    expect(main().lineTo.mock.calls[0]?.[1]).toBeCloseTo(-6, 9); // points up
    expect(main().fill).toHaveBeenCalledTimes(1);
  });

  it('samples every shape and keeps valid entries only', () => {
    const indexes: number[] = [];
    const drawShape = (_ctx: unknown, particle: ShapeParticle): void => {
      indexes.push(particle.shapeIndex);
    };
    randomSpy.mockReturnValue(0.999);
    spawn({
      shapes: ['circle', 'nope', { text: ' ' }, { image: '' }, null, 'star'] as never,
      drawShape,
    });
    step(16);
    randomSpy.mockReturnValue(0);
    spawn({ shapes: ['circle', 'star'], drawShape });
    step(16);
    expect(indexes).toEqual([1, 1, 0]);

    contexts = [];
    for (const shapes of [[], 'circle', ['nope']]) {
      contexts = [];
      spawn({ shapes: shapes as never });
      step(16);
      expect(main().fillRect).toHaveBeenCalled();
    }
  });

  it('rasterizes text once per color and again when the pixel ratio changes', () => {
    spawn({ shapes: [{ text: 'A' }], colors: ['#111111'], particleCount: 3 });
    step(16);
    step(16);

    expect(contexts).toHaveLength(2);
    const sprite = contexts[1] as FakeContext;
    expect(sprite.fillText).toHaveBeenCalledTimes(1);
    expect(sprite.fillText.mock.calls[0]?.[0]).toBe('A');
    expect(sprite.fillStyle).toBe('#111111');
    expect(sprite.font).toBe('26px sans-serif');
    expect(main().drawImage).toHaveBeenCalledTimes(6);
    // Size 10 doubled, 1.5em wide and tall
    expect(main().drawImage.mock.calls[0]?.slice(1)).toEqual([-15, -15, 30, 30]);

    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    resize();
    expect(contexts).toHaveLength(3);
    expect(contexts[2]?.font).toBe('52px sans-serif');

    // A second color gets its own sprite
    contexts = [];
    const twoColors = spawn({
      mode: 'manual',
      shapes: [{ text: 'A' }],
      colors: ['#111111', '#222222'],
    });
    randomSpy.mockReturnValue(0);
    twoColors.fire();
    randomSpy.mockReturnValue(0.5);
    twoColors.fire();
    step(16);
    expect(contexts.slice(1).map((ctx) => ctx.fillStyle)).toEqual(['#111111', '#222222']);
  });

  it('waits for images, caches them keeping the aspect ratio, and falls back to a rectangle', () => {
    const image = document.createElement('img');
    let complete = false;
    let natural = { width: 400, height: 200 };
    Object.defineProperty(image, 'complete', { get: () => complete });
    Object.defineProperty(image, 'naturalWidth', { get: () => natural.width });
    Object.defineProperty(image, 'naturalHeight', { get: () => natural.height });

    spawn({ shapes: [{ image }] });
    step(16);
    expect(main().drawImage).not.toHaveBeenCalled();
    expect(main().fillRect).not.toHaveBeenCalled();

    complete = true;
    step(16);
    step(16);
    expect(contexts).toHaveLength(2);
    expect(contexts[1]?.drawImage.mock.calls).toEqual([[image, 0, 0, 26, 13]]);
    expect(main().drawImage.mock.calls[0]?.slice(1)).toEqual([-10, -5, 20, 10]);

    // Failed to load: complete, without a size
    contexts = [];
    natural = { width: 0, height: 0 };
    spawn({ shapes: [{ image }] });
    step(16);
    expect(main().drawImage).not.toHaveBeenCalled();
    expect(main().fillRect).toHaveBeenLastCalledWith(-5, -2.75, 10, 5.5);
  });

  it('loads image URLs on creation', () => {
    const created: HTMLImageElement[] = [];
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      const element = createElement(tag);
      if (tag === 'img') {
        created.push(element as HTMLImageElement);
      }
      return element;
    }) as never);

    spawn({ mode: 'manual', shapes: ['rect', { image: 'data:image/gif;base64,AAAA' }] });
    expect(created).toHaveLength(1);
    expect(created[0]?.src).toBe('data:image/gif;base64,AAAA');
  });

  it('gives drawShape stable particle data, progress, and a prepared context', () => {
    const seen: ShapeParticle[] = [];
    const drawShape = vi.fn((ctx: CanvasRenderingContext2D, particle: ShapeParticle) => {
      expect(ctx.fillStyle).toBe('#abcdef');
      seen.push({ ...particle });
    });
    spawn({ shapes: ['circle', 'star'], colors: ['#abcdef'], drawShape });
    step(16);
    step(50);

    // Lifetime 3.25 s
    expect(seen[0]).toEqual({ id: 1, color: '#abcdef', size: 10, shapeIndex: 1, progress: 0 });
    expect(seen[1]).toEqual({ ...seen[0], progress: expect.closeTo(0.05 / 3.25, 9) });
    expect(main().translate).toHaveBeenCalledTimes(2);
    expect(main().fill).not.toHaveBeenCalled();
    expect(main().fillRect).not.toHaveBeenCalled();

    contexts = [];
    spawn({ drawShape: 'nope' as never });
    step(16);
    expect(main().fillRect).toHaveBeenCalled();
  });

  it('restores the context when drawShape throws and keeps the controller usable', () => {
    let broken = true;
    const onComplete = vi.fn();
    const confetti = spawn({
      onComplete,
      drawShape: () => {
        if (broken) {
          throw new Error('boom');
        }
      },
    });
    expect(() => step(16)).toThrow('boom');
    expect(main().restore).toHaveBeenCalledTimes(main().save.mock.calls.length);
    expect(frames).toHaveLength(1);

    broken = false;
    expect(() => step(16)).not.toThrow();

    // Still broken until the end: the cycle completes anyway
    broken = true;
    confetti.reset();
    for (let i = 0; i < 100 && frames.length > 0; i++) {
      try {
        step(50);
      } catch {}
    }
    expect(frames).toHaveLength(0);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('keeps a single animation loop when drawShape fires or resets', () => {
    let action: 'fire' | 'reset' | undefined = 'fire';
    const confetti: ConfettiController = spawn({
      drawShape: () => {
        const next = action;
        action = undefined;
        if (next !== undefined) {
          confetti[next]();
        }
      },
    });
    step(16);
    expect(frames).toHaveLength(1);
    action = 'reset';
    step(16);
    expect(frames).toHaveLength(1);
  });

  it('ignores images that are neither a URL nor a drawable element', () => {
    const invalid = [5, true, { src: '/a.png', width: 1, height: 1 }, document.createElement('p')];
    for (const image of invalid) {
      contexts = [];
      spawn({ shapes: [{ image }] as never });
      expect(() => step(16)).not.toThrow();
      expect(main().fillRect).toHaveBeenLastCalledWith(-5, -2.75, 10, 5.5);
    }

    contexts = [];
    const source = document.createElement('canvas');
    spawn({ shapes: [{ image: source }] });
    step(16);
    expect(main().drawImage).toHaveBeenCalledTimes(1);

    contexts = [];
    const bitmap = { width: 20, height: 10, [Symbol.toStringTag]: 'ImageBitmap' };
    spawn({ shapes: [{ image: bitmap as never }] });
    step(16);
    expect(main().drawImage).toHaveBeenCalledTimes(1);
  });

  it('keeps following the pixel ratio when drawShape throws during a change', () => {
    const queries: string[] = [];
    let change = (): void => {};
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      addEventListener: (_type: string, listener: () => void) => {
        if (query.includes('dppx')) {
          queries.push(query);
          change = listener;
        }
      },
      removeEventListener: () => {},
    }));
    spawn({
      drawShape: () => {
        throw new Error('boom');
      },
    });
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    expect(() => change()).toThrow('boom');
    expect(queries).toEqual(['(resolution: 1dppx)', '(resolution: 2dppx)']);
  });

  it('keeps wide text alive until it is fully outside', () => {
    const drawnFrames = (width: number): number => {
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
        const ctx = createFakeContext();
        ctx.measureText.mockReturnValue({ width });
        contexts.push(ctx);
        return ctx as never;
      });
      contexts = [];
      const confetti = spawn({ mode: 'manual', shapes: [{ text: 'A' }] });
      confetti.fire({ origin: { x: 1 }, angle: 0, spread: 0, speed: 100 });
      for (let i = 0; i < 40 && frames.length > 0; i++) {
        step(50);
      }
      return main().drawImage.mock.calls.length;
    };
    expect(drawnFrames(950)).toBeGreaterThan(drawnFrames(50) + 10);
  });

  it('applies rotationRange around upright and limits spin to rotationSpeed', () => {
    const angles = (random: number, options: ConfettiOptions): number[] => {
      contexts = [];
      randomSpy.mockReturnValue(random);
      spawn({ spread: 0, ...options } as ConfettiOptions);
      step(16);
      step(50);
      return main().rotate.mock.calls.map(([angle]) => (angle * 180) / Math.PI);
    };

    const low = angles(0, { rotationRange: 60, rotationSpeed: 100 });
    expect(low[0]).toBeCloseTo(-30, 9);
    expect(low[1]).toBeCloseTo(-35, 9);
    const high = angles(0.9999999, { rotationRange: 60, rotationSpeed: 100 });
    expect(high[0]).toBeCloseTo(30, 4);
    expect(high[1]).toBeCloseTo(35, 4);
    expect(angles(0, { rotationRange: 0, rotationSpeed: 0 }).map(Math.abs)).toEqual([0, 0]);

    for (const rotationSpeed of [Number.NaN, -1]) {
      const fallback = angles(0, { rotationRange: -1, rotationSpeed });
      expect(fallback[0]).toBeCloseTo(-180, 9);
      expect(fallback[1]).toBeCloseTo(-202.5, 9);
    }
  });

  it('starts rain text fully above the top edge', () => {
    spawn({ mode: 'rain', particleCount: 20, duration: 50, shapes: [{ text: 'A' }] });
    step(16);
    step(50);
    expect(main().translate.mock.calls[0]?.[1]).toBeCloseTo(-20 * Math.hypot(0.75, 0.75), 9);
  });
});
