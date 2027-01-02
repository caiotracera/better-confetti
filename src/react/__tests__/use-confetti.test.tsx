import { cleanup, render, renderHook } from '@testing-library/react';
import { StrictMode, useEffect, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createConfetti } from '@/confetti';
import type { ConfettiOptions, ShapeParticle } from '@/options';
import { type ConfettiHandle, type UseConfettiOptions, useConfetti } from '@/react/index';

vi.mock('@/confetti', () => ({
  createConfetti: vi.fn(() => ({
    fire: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    clear: vi.fn(),
    reset: vi.fn(),
    destroy: vi.fn(),
  })),
}));

const create = vi.mocked(createConfetti);

const optionsOf = (call: number): ConfettiOptions => create.mock.calls[call]?.[0] ?? {};
const controllerOf = (call: number) => {
  const result = create.mock.results[call];
  if (result?.type !== 'return') {
    throw new Error(`createConfetti was not called ${call + 1} times`);
  }
  return vi.mocked(result.value);
};
const liveCount = () =>
  create.mock.calls.filter((_, call) => controllerOf(call).destroy.mock.calls.length === 0).length;

function renderConfetti(initialProps: UseConfettiOptions) {
  return renderHook((props: UseConfettiOptions) => useConfetti(props), { initialProps });
}

function Parent() {
  return <Child confetti={useConfetti()} />;
}

function Child({ confetti }: { confetti: ConfettiHandle }) {
  useEffect(() => confetti.fire({ spread: 10 }), [confetti]);
  return null;
}

function Card({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useConfetti({ container: ref });
  return <div key={id} id={id} ref={ref} />;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  create.mockClear();
});

describe('useConfetti', () => {
  it('waits for fire() over the viewport by default', () => {
    const { result } = renderHook(() => useConfetti());

    expect(create).toHaveBeenCalledTimes(1);
    expect(optionsOf(0)).toMatchObject({ mode: 'manual', container: undefined });

    result.current.fire({ spread: 90 });
    expect(controllerOf(0).fire).toHaveBeenCalledExactlyOnceWith({ spread: 90 });
  });

  it('waits for fire() when mode is undefined', () => {
    renderHook(() => useConfetti({ mode: undefined }));

    expect(optionsOf(0).mode).toBe('manual');
  });

  it('forwards every method and does nothing after unmount', () => {
    const { result, unmount } = renderHook(() => useConfetti());
    const controller = controllerOf(0);
    const methods = ['fire', 'pause', 'resume', 'clear', 'reset'] as const;

    for (const method of methods) {
      result.current[method]();
      expect(controller[method]).toHaveBeenCalledTimes(1);
    }

    unmount();
    expect(controller.destroy).toHaveBeenCalledTimes(1);
    for (const method of methods) {
      result.current[method]();
      expect(controller[method]).toHaveBeenCalledTimes(1);
    }
  });

  it.each([false, true])('fires once from an effect after it (StrictMode: %s)', (strict) => {
    renderHook(
      () => {
        const confetti = useConfetti();
        useEffect(() => confetti.fire(), [confetti]);
      },
      strict ? { wrapper: StrictMode } : {},
    );

    expect(controllerOf(create.mock.calls.length - 1).fire).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('fires once from the effect of a child (StrictMode: %s)', (strict) => {
    const parent = <Parent />;
    render(strict ? <StrictMode>{parent}</StrictMode> : parent);

    const last = create.mock.calls.length - 1;
    expect(controllerOf(last).fire).toHaveBeenCalledExactlyOnceWith({ spread: 10 });
  });

  it('fires again with the new options when one changes right after the burst', () => {
    const { result, rerender } = renderConfetti({ colors: ['red'] });

    result.current.fire({ spread: 90 });
    rerender({ colors: ['blue'] });

    expect(controllerOf(1).fire).toHaveBeenCalledExactlyOnceWith({ spread: 90 });
  });

  it('does not repeat an old burst', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const { result, rerender } = renderConfetti({ colors: ['red'] });

    result.current.fire();
    now.mockReturnValue(1200);
    rerender({ colors: ['blue'] });
    expect(controllerOf(1).fire).not.toHaveBeenCalled();
  });

  it.each(['clear', 'reset', 'pause', 'onComplete'] as const)(
    'does not repeat a burst after %s',
    (ending) => {
      const { result, rerender } = renderConfetti({ colors: ['red'] });

      result.current.fire();
      if (ending === 'onComplete') {
        optionsOf(0).onComplete?.();
      } else {
        result.current[ending]();
      }
      rerender({ colors: ['blue'] });

      expect(controllerOf(1).fire).not.toHaveBeenCalled();
    },
  );

  it('repeats a burst fired by onComplete', () => {
    const onComplete = () => result.current.fire({ spread: 20 });
    const { result, rerender } = renderConfetti({ colors: ['red'], onComplete });

    result.current.fire({ spread: 10 });
    optionsOf(0).onComplete?.();
    rerender({ colors: ['blue'], onComplete });

    expect(controllerOf(1).fire).toHaveBeenCalledExactlyOnceWith({ spread: 20 });
  });

  it('repeats each burst as it was fired when the options object is reused', () => {
    const { result, rerender } = renderConfetti({ colors: ['red'] });
    const burst = { particleCount: 10 };

    result.current.fire(burst);
    burst.particleCount = 99;
    result.current.fire(burst);
    rerender({ colors: ['blue'] });

    expect(controllerOf(1).fire.mock.calls).toEqual([
      [{ particleCount: 10 }],
      [{ particleCount: 99 }],
    ]);
  });

  it('leaves one controller alive in StrictMode', () => {
    const { result, unmount } = renderHook(() => useConfetti({ mode: 'burst' }), {
      wrapper: StrictMode,
    });

    expect(create).toHaveBeenCalledTimes(2);
    expect(liveCount()).toBe(1);

    result.current.fire();
    expect(controllerOf(1).fire).toHaveBeenCalledTimes(1);

    unmount();
    expect(liveCount()).toBe(0);
  });

  it('keeps going when a render passes equal options in new arrays and objects', () => {
    const options = (): UseConfettiOptions => ({
      colors: ['red', 'blue'],
      shapes: ['star', { text: '🎉' }],
      gravity: Number.NaN,
      onComplete: () => {},
      drawShape: () => {},
    });
    const { result, rerender } = renderConfetti(options());
    const first = result.current;

    rerender(options());

    expect(create).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(first);
  });

  it.each<[string, UseConfettiOptions, UseConfettiOptions]>([
    ['mode', { mode: 'rain' }, { mode: 'cannons' }],
    ['a new option', {}, { wind: 50 }],
    ['a removed option', { wind: 50 }, {}],
    ['one color', { colors: ['red', 'blue'] }, { colors: ['red', 'green'] }],
    ['the number of colors', { colors: ['red'] }, { colors: ['red', 'green'] }],
    ['the text of a shape', { shapes: [{ text: 'a' }] }, { shapes: [{ text: 'b' }] }],
    [
      'the element of an image shape',
      { shapes: [{ image: document.createElement('canvas') }] },
      { shapes: [{ image: document.createElement('canvas') }] },
    ],
    ['whether drawShape exists', {}, { drawShape: () => {} }],
  ])('starts over when it changes: %s', (_name, before, after) => {
    const { rerender } = renderConfetti(before);

    rerender(after);

    expect(create).toHaveBeenCalledTimes(2);
    expect(controllerOf(0).destroy).toHaveBeenCalledTimes(1);
    expect(liveCount()).toBe(1);
  });

  it('calls the latest onComplete and drawShape', () => {
    const before = { onComplete: vi.fn(), drawShape: vi.fn() };
    const after = { onComplete: vi.fn(), drawShape: vi.fn() };
    const { rerender } = renderConfetti(before);
    rerender(after);

    const ctx = {} as CanvasRenderingContext2D;
    const particle = { id: 1 } as ShapeParticle;
    optionsOf(0).onComplete?.();
    optionsOf(0).drawShape?.(ctx, particle);

    expect(before.onComplete).not.toHaveBeenCalled();
    expect(before.drawShape).not.toHaveBeenCalled();
    expect(after.onComplete).toHaveBeenCalledTimes(1);
    expect(after.drawShape).toHaveBeenCalledExactlyOnceWith(ctx, particle);
  });

  it('draws in the element of a ref and follows it to another element', () => {
    const { container, rerender } = render(<Card id="a" />);
    expect(optionsOf(0).container).toBe(container.querySelector('#a'));

    rerender(<Card id="b" />);
    expect(create).toHaveBeenCalledTimes(2);
    expect(optionsOf(1).container).toBe(container.querySelector('#b'));
    expect(liveCount()).toBe(1);
  });

  it('accepts an element, and passes null on instead of using the viewport', () => {
    const element = document.createElement('div');
    const { rerender } = renderConfetti({ container: element });
    expect(optionsOf(0).container).toBe(element);

    rerender({ container: { current: null } });
    expect(optionsOf(1).container).toBeNull();

    rerender({ container: null });
    expect(create).toHaveBeenCalledTimes(2);
  });
});
