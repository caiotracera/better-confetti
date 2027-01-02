// @vitest-environment node
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createConfetti } from '@/index';
import { Confetti, useConfetti } from '@/react/index';

function Celebration() {
  useConfetti({ mode: 'rain' }).fire();
  return 'done';
}

describe('SSR safety', () => {
  it('imports and runs createConfetti without window or document as a no-op controller without calling onComplete', async () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');

    const onComplete = vi.fn();
    const controller = createConfetti({ mode: 'burst', particleCount: 0, onComplete });

    expect(() => {
      controller.fire({ origin: { x: 0.5, y: 0.5 }, particleCount: 20 });
      controller.pause();
      controller.resume();
      controller.clear();
      controller.reset();
      controller.destroy();
      controller.destroy();
    }).not.toThrow();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('renders useConfetti and Confetti on the server', () => {
    expect(renderToString(createElement(Celebration))).toBe('done');
    expect(renderToString(createElement(Confetti))).toBe('');
  });
});
