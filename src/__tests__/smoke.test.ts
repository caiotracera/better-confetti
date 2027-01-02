import { describe, expect, it } from 'vitest';
import { VERSION } from '@/index';

describe('better-confetti entry points', () => {
  it('exports the version from package.json', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
});
