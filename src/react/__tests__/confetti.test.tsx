import { cleanup, render } from '@testing-library/react';
import { createRef, StrictMode, useEffect, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createConfetti } from '@/confetti';
import { Confetti, type ConfettiHandle } from '@/react/index';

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

const lastController = () => vi.mocked(create.mock.results.at(-1)?.value);

function Card() {
  const card = useRef<HTMLDivElement>(null);
  const confetti = useRef<ConfettiHandle>(null);
  useEffect(() => confetti.current?.fire({ spread: 10 }), []);

  return (
    <div ref={card} id="card">
      <Confetti ref={confetti} container={card} mode="manual" />
    </div>
  );
}

afterEach(() => {
  cleanup();
  create.mockClear();
});

describe('Confetti', () => {
  it('fires a burst over the viewport by default and renders no element', () => {
    const { container, unmount } = render(<Confetti />);

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.lastCall?.[0]).toMatchObject({ mode: 'burst', container: undefined });
    expect(container.innerHTML).toBe('');

    unmount();
    expect(lastController().destroy).toHaveBeenCalledTimes(1);
  });

  it('passes its props on, and treats an undefined mode as a burst', () => {
    const { rerender } = render(<Confetti mode="rain" wind={50} />);
    expect(create.mock.lastCall?.[0]).toMatchObject({ mode: 'rain', wind: 50 });

    rerender(<Confetti mode={undefined} />);
    expect(create.mock.lastCall?.[0]).toMatchObject({ mode: 'burst' });
  });

  it('exposes the methods through the ref, and empties it on unmount', () => {
    const ref = createRef<ConfettiHandle>();
    const { unmount } = render(<Confetti ref={ref} />);

    for (const method of ['fire', 'pause', 'resume', 'clear', 'reset'] as const) {
      ref.current?.[method]();
      expect(lastController()[method]).toHaveBeenCalledTimes(1);
    }

    unmount();
    expect(ref.current).toBeNull();
  });

  it.each([false, true])(
    'draws in the element around it and fires from its effect (StrictMode: %s)',
    (strict) => {
      const card = <Card />;
      const { container } = render(strict ? <StrictMode>{card}</StrictMode> : card);

      expect(create.mock.lastCall?.[0]?.container).toBe(container.querySelector('#card'));
      expect(lastController().fire).toHaveBeenCalledExactlyOnceWith({ spread: 10 });
    },
  );
});
