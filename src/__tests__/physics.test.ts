import { describe, expect, it } from 'vitest';
import {
  getParticleProgress,
  isParticleAlive,
  isParticleOutOfBounds,
  type Particle,
  type SimulationBounds,
} from '@/particle';
import {
  clampDeltaTime,
  DEFAULT_MAX_DELTA_TIME,
  type PhysicsConfig,
  stepParticle,
} from '@/physics';

function createParticle(overrides: Partial<Particle> = {}): Particle {
  return {
    id: 1,
    x: 100,
    y: 200,
    vx: 320,
    vy: -540,
    rotation: 0.25,
    rotationSpeed: 4.5,
    size: 10,
    color: '#ff4d4f',
    age: 0,
    lifetime: 5,
    ...overrides,
  };
}

function simulateSeconds(
  initial: Particle,
  durationSeconds: number,
  hz: number,
  physics: PhysicsConfig,
): Particle {
  const particle: Particle = { ...initial };
  const steps = Math.round(durationSeconds * hz);
  const dt = durationSeconds / steps;

  for (let i = 0; i < steps; i++) {
    stepParticle(particle, dt, physics);
  }

  return particle;
}

describe('physics simulation', () => {
  it('produces identical position, velocity, and rotation over 1s at 60, 120, and 240 Hz with drag', () => {
    const initial = createParticle();
    const physics: PhysicsConfig = {
      gravity: 900,
      wind: 120,
      drag: 2.4,
    };

    const at60 = simulateSeconds(initial, 1, 60, physics);
    const at120 = simulateSeconds(initial, 1, 120, physics);
    const at240 = simulateSeconds(initial, 1, 240, physics);

    // Closed-form analytical reference at t = 1s
    const k = physics.drag;
    const decay = Math.exp(-k);
    const phi1 = (1 - decay) / k;
    const phi2 = (k - (1 - decay)) / (k * k);
    const expectedX = initial.x + initial.vx * phi1 + physics.wind * phi2;
    const expectedY = initial.y + initial.vy * phi1 + physics.gravity * phi2;
    const expectedVx = initial.vx * decay + physics.wind * phi1;
    const expectedVy = initial.vy * decay + physics.gravity * phi1;
    const expectedRotation = initial.rotation + initial.rotationSpeed;

    for (const result of [at60, at120, at240]) {
      expect(result.x).toBeCloseTo(expectedX, 9);
      expect(result.y).toBeCloseTo(expectedY, 9);
      expect(result.vx).toBeCloseTo(expectedVx, 9);
      expect(result.vy).toBeCloseTo(expectedVy, 9);
      expect(result.rotation).toBeCloseTo(expectedRotation, 9);
      expect(result.age).toBeCloseTo(1, 9);
    }

    expect(at60.x).toBeCloseTo(at120.x, 9);
    expect(at60.x).toBeCloseTo(at240.x, 9);
    expect(at60.y).toBeCloseTo(at120.y, 9);
    expect(at60.y).toBeCloseTo(at240.y, 9);
    expect(at60.vx).toBeCloseTo(at240.vx, 9);
    expect(at60.vy).toBeCloseTo(at240.vy, 9);
    expect(at60.rotation).toBeCloseTo(at240.rotation, 9);
  });

  it('produces identical position, velocity, and rotation over 1s at 60, 120, and 240 Hz without drag', () => {
    const initial = createParticle({ vx: 250, vy: -400, rotationSpeed: -3.2 });
    const physics: PhysicsConfig = {
      gravity: 900,
      wind: -80,
      drag: 0,
    };

    const at60 = simulateSeconds(initial, 1, 60, physics);
    const at120 = simulateSeconds(initial, 1, 120, physics);
    const at240 = simulateSeconds(initial, 1, 240, physics);

    const expectedX = initial.x + initial.vx + 0.5 * physics.wind;
    const expectedY = initial.y + initial.vy + 0.5 * physics.gravity;
    const expectedVx = initial.vx + physics.wind;
    const expectedVy = initial.vy + physics.gravity;
    const expectedRotation = initial.rotation + initial.rotationSpeed;

    for (const result of [at60, at120, at240]) {
      expect(Number.isFinite(result.x)).toBe(true);
      expect(Number.isFinite(result.y)).toBe(true);
      expect(result.x).toBeCloseTo(expectedX, 9);
      expect(result.y).toBeCloseTo(expectedY, 9);
      expect(result.vx).toBeCloseTo(expectedVx, 9);
      expect(result.vy).toBeCloseTo(expectedVy, 9);
      expect(result.rotation).toBeCloseTo(expectedRotation, 9);
    }

    expect(at60.x).toBeCloseTo(at240.x, 9);
    expect(at60.y).toBeCloseTo(at240.y, 9);
    expect(at60.vx).toBeCloseTo(at240.vx, 9);
    expect(at60.vy).toBeCloseTo(at240.vy, 9);
    expect(at60.rotation).toBeCloseTo(at240.rotation, 9);
  });

  it('stays numerically accurate for very small non-zero drag across frame rates', () => {
    const initial = createParticle();
    const physics: PhysicsConfig = {
      gravity: 800,
      wind: 50,
      drag: 1e-4,
    };

    const at60 = simulateSeconds(initial, 1, 60, physics);
    const at240 = simulateSeconds(initial, 1, 240, physics);

    expect(at60.x).toBeCloseTo(at240.x, 9);
    expect(at60.y).toBeCloseTo(at240.y, 9);
    expect(at60.vx).toBeCloseTo(at240.vx, 9);
    expect(at60.vy).toBeCloseTo(at240.vy, 9);
    expect(at60.rotation).toBeCloseTo(at240.rotation, 9);
  });

  it('clamps negative, NaN, and huge delta-times safely', () => {
    expect(clampDeltaTime(-1)).toBe(0);
    expect(clampDeltaTime(-Infinity)).toBe(0);
    expect(clampDeltaTime(Number.NaN)).toBe(0);
    expect(clampDeltaTime(0)).toBe(0);
    expect(clampDeltaTime(0.016)).toBe(0.016);
    expect(clampDeltaTime(10)).toBe(DEFAULT_MAX_DELTA_TIME);
    expect(clampDeltaTime(Infinity)).toBe(DEFAULT_MAX_DELTA_TIME);
    expect(clampDeltaTime(0.2, 0.1)).toBe(0.1);
    expect(clampDeltaTime(0.2, -1)).toBe(DEFAULT_MAX_DELTA_TIME);

    const physics: PhysicsConfig = { gravity: 900, wind: 40, drag: 1.5 };

    const unchanged = createParticle();
    stepParticle(unchanged, -0.5, physics);
    stepParticle(unchanged, Number.NaN, physics);
    expect(unchanged).toEqual(createParticle());

    const clamped = createParticle();
    const reference = createParticle();
    stepParticle(clamped, 5, physics);
    stepParticle(reference, DEFAULT_MAX_DELTA_TIME, physics);
    expect(clamped).toEqual(reference);
  });
});

describe('particle lifecycle and bounds helpers', () => {
  it('computes progress clamped to [0, 1]', () => {
    expect(getParticleProgress({ age: 0, lifetime: 2 })).toBe(0);
    expect(getParticleProgress({ age: 0.5, lifetime: 2 })).toBe(0.25);
    expect(getParticleProgress({ age: 2, lifetime: 2 })).toBe(1);
    expect(getParticleProgress({ age: 3, lifetime: 2 })).toBe(1);
    expect(getParticleProgress({ age: -0.5, lifetime: 2 })).toBe(0);
    expect(getParticleProgress({ age: 0, lifetime: 0 })).toBe(1);
  });

  it('detects left, right, and bottom exits while keeping particles above the top edge alive', () => {
    const bounds: SimulationBounds = { width: 800, height: 600 };

    expect(isParticleOutOfBounds({ x: 400, y: 300, size: 10 }, bounds)).toBe(false);
    expect(isParticleOutOfBounds({ x: -10, y: 300, size: 10 }, bounds)).toBe(false);
    expect(isParticleOutOfBounds({ x: -11, y: 300, size: 10 }, bounds)).toBe(true);
    expect(isParticleOutOfBounds({ x: 810, y: 300, size: 10 }, bounds)).toBe(false);
    expect(isParticleOutOfBounds({ x: 811, y: 300, size: 10 }, bounds)).toBe(true);
    expect(isParticleOutOfBounds({ x: 400, y: 610, size: 10 }, bounds)).toBe(false);
    expect(isParticleOutOfBounds({ x: 400, y: 611, size: 10 }, bounds)).toBe(true);

    // Above the top edge is never out of bounds
    expect(isParticleOutOfBounds({ x: 400, y: -500, size: 10 }, bounds)).toBe(false);
    expect(
      isParticleAlive(createParticle({ x: 400, y: -500, age: 0.5, lifetime: 3 }), bounds),
    ).toBe(true);
  });
});
