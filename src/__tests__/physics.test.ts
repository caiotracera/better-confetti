import { describe, expect, it } from 'vitest';
import {
  isParticleAlive,
  isParticleOutOfBounds,
  type Particle,
  type ParticleInit,
  type SimulationBounds,
} from '@/particle';
import { MAX_DELTA_TIME, type PhysicsConfig } from '@/physics';
import { ParticlePool } from '@/pool';

const LARGE_BOUNDS: SimulationBounds = { width: 10_000, height: 10_000 };

function createInit(overrides: Partial<ParticleInit> = {}): ParticleInit {
  return {
    x: 100,
    y: 200,
    vx: 320,
    vy: -540,
    rotation: 0.25,
    rotationSpeed: 4.5,
    size: 10,
    color: '#ff4d4f',
    margin: 10,
    shapeIndex: 0,
    lifetime: 5,
    ...overrides,
  };
}

function simulateSeconds(
  init: ParticleInit,
  durationSeconds: number,
  hz: number,
  physics: PhysicsConfig,
): Particle {
  const pool = new ParticlePool();
  const particle = pool.spawn(init);
  const steps = Math.round(durationSeconds * hz);
  const dt = durationSeconds / steps;

  for (let i = 0; i < steps; i++) {
    pool.step(dt, physics, LARGE_BOUNDS);
  }

  return particle;
}

describe('physics simulation via ParticlePool.step', () => {
  it('produces identical position, velocity, and rotation over 1s at 60, 120, and 240 Hz with drag', () => {
    const initial = createInit();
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
    const phi2 = (1 - phi1) / k;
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
    const initial = createInit({ vx: 250, vy: -400, rotationSpeed: -3.2 });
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
    const initial = createInit();
    const physics: PhysicsConfig = {
      gravity: 800,
      wind: 50,
      drag: 1e-4,
    };

    const at60 = simulateSeconds(initial, 1, 60, physics);
    const at120 = simulateSeconds(initial, 1, 120, physics);
    const at240 = simulateSeconds(initial, 1, 240, physics);

    const k = physics.drag;
    const k2 = k * k;
    const k3 = k2 * k;
    const decay = Math.exp(-k);
    const phi1 = 1 - k / 2 + k2 / 6 - k3 / 24;
    const phi2 = 0.5 - k / 6 + k2 / 24 - k3 / 120;
    const expectedVx = initial.vx * decay + physics.wind * phi1;
    const expectedVy = initial.vy * decay + physics.gravity * phi1;
    const expectedX = initial.x + initial.vx * phi1 + physics.wind * phi2;
    const expectedY = initial.y + initial.vy * phi1 + physics.gravity * phi2;

    for (const result of [at60, at120, at240]) {
      expect(result.x).toBeCloseTo(expectedX, 9);
      expect(result.y).toBeCloseTo(expectedY, 9);
      expect(result.vx).toBeCloseTo(expectedVx, 9);
      expect(result.vy).toBeCloseTo(expectedVy, 9);
    }

    expect(at60.x).toBeCloseTo(at240.x, 9);
    expect(at60.y).toBeCloseTo(at240.y, 9);
    expect(at60.vx).toBeCloseTo(at240.vx, 9);
    expect(at60.vy).toBeCloseTo(at240.vy, 9);
    expect(at60.rotation).toBeCloseTo(at240.rotation, 9);
  });

  it('clamps negative, NaN, and huge delta-times in ParticlePool.step', () => {
    const physics: PhysicsConfig = { gravity: 900, wind: 40, drag: 1.5 };

    const unchangedPool = new ParticlePool();
    const unchanged = unchangedPool.spawn(createInit());
    const snapshot = { ...unchanged };

    unchangedPool.step(-0.5, physics, LARGE_BOUNDS);
    unchangedPool.step(-Infinity, physics, LARGE_BOUNDS);
    unchangedPool.step(Number.NaN, physics, LARGE_BOUNDS);
    unchangedPool.step(0, physics, LARGE_BOUNDS);

    expect(unchangedPool.size).toBe(1);
    expect(unchanged).toEqual(snapshot);

    const clampedPool = new ParticlePool();
    const clamped = clampedPool.spawn(createInit({ lifetime: 2 }));

    const referencePool = new ParticlePool();
    const reference = referencePool.spawn(createInit({ lifetime: 2 }));

    clampedPool.step(5, physics, LARGE_BOUNDS);
    referencePool.step(MAX_DELTA_TIME, physics, LARGE_BOUNDS);

    expect(clampedPool.size).toBe(1);
    expect(clamped.x).toBeCloseTo(reference.x, 12);
    expect(clamped.y).toBeCloseTo(reference.y, 12);
    expect(clamped.vx).toBeCloseTo(reference.vx, 12);
    expect(clamped.vy).toBeCloseTo(reference.vy, 12);
    expect(clamped.rotation).toBeCloseTo(reference.rotation, 12);
    expect(clamped.age).toBeCloseTo(MAX_DELTA_TIME, 12);

    clampedPool.step(Infinity, physics, LARGE_BOUNDS);
    referencePool.step(MAX_DELTA_TIME, physics, LARGE_BOUNDS);

    expect(clampedPool.size).toBe(1);
    expect(clamped.age).toBeCloseTo(MAX_DELTA_TIME * 2, 12);
    expect(clamped.y).toBeCloseTo(reference.y, 12);
  });
});

describe('particle bounds helpers', () => {
  it('detects left, right, and bottom exits while keeping particles above the top edge alive', () => {
    const bounds: SimulationBounds = { width: 800, height: 600 };

    expect(isParticleOutOfBounds({ x: 400, y: 300, margin: 10 }, bounds)).toBe(false);
    expect(isParticleOutOfBounds({ x: -10, y: 300, margin: 10 }, bounds)).toBe(false);
    expect(isParticleOutOfBounds({ x: -11, y: 300, margin: 10 }, bounds)).toBe(true);
    expect(isParticleOutOfBounds({ x: 810, y: 300, margin: 10 }, bounds)).toBe(false);
    expect(isParticleOutOfBounds({ x: 811, y: 300, margin: 10 }, bounds)).toBe(true);
    expect(isParticleOutOfBounds({ x: 400, y: 610, margin: 10 }, bounds)).toBe(false);
    expect(isParticleOutOfBounds({ x: 400, y: 611, margin: 10 }, bounds)).toBe(true);

    // Above the top edge is never out of bounds
    expect(isParticleOutOfBounds({ x: 400, y: -500, margin: 10 }, bounds)).toBe(false);
    expect(
      isParticleAlive({ id: 1, age: 0.5, ...createInit({ x: 400, y: -500, lifetime: 3 }) }, bounds),
    ).toBe(true);
  });
});
