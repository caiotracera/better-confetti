// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createConfetti } from '@/index';

describe('SSR safety', () => {
  it('imports and runs createConfetti without window or document as a no-op controller', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');

    const controller = createConfetti({ mode: 'burst', particleCount: 50 });

    expect(() => {
      controller.fire({ origin: { x: 0.5, y: 0.5 }, particleCount: 20 });
      controller.pause();
      controller.resume();
      controller.clear();
      controller.reset();
      controller.destroy();
      controller.destroy();
    }).not.toThrow();
  });
});
