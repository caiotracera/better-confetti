import { describe, expect, it } from 'vitest';
import { VERSION } from '@/index';
import { REACT_WRAPPER_VERSION } from '@/react/index';

describe('better-confetti entry points', () => {
  it('exports core and react entry points via path alias', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
    expect(REACT_WRAPPER_VERSION).toBe(VERSION);
  });
});
