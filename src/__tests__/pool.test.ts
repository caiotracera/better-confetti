import { describe, expect, it } from 'vitest';
import type { ParticleInit, SimulationBounds } from '@/particle';
import type { PhysicsConfig } from '@/physics';
import { ParticlePool } from '@/pool';

function createInit(overrides: Partial<ParticleInit> = {}): ParticleInit {
  return {
    x: 400,
    y: 300,
    vx: 0,
    vy: 0,
    rotation: 0,
    rotationSpeed: 1,
    size: 10,
    color: '#22c55e',
    lifetime: 2,
    ...overrides,
  };
}

describe('ParticlePool', () => {
  it('reuses the same object instance without leaking stale state', () => {
    const pool = new ParticlePool();
    const first = pool.spawn(
      createInit({
        x: 120,
        y: 240,
        vx: 80,
        vy: -150,
        rotation: 1.5,
        rotationSpeed: 6,
        size: 14,
        color: '#ef4444',
        lifetime: 1.5,
      }),
    );

    const firstId = first.id;
    pool.step(0.05, { gravity: 900, wind: 50, drag: 1 });
    expect(first.age).toBeCloseTo(0.05, 9);

    expect(pool.removeAt(0)).toBe(true);
    expect(pool.size).toBe(0);
    expect(pool.capacity).toBe(1);
    expect(pool.at(0)).toBeUndefined();

    const secondInit = createInit({
      x: 10,
      y: 20,
      vx: -30,
      vy: 40,
      rotation: 0.1,
      rotationSpeed: -2,
      size: 8,
      color: '#3b82f6',
      lifetime: 4,
    });
    const second = pool.spawn(secondInit);

    expect(second).toBe(first);
    expect(pool.capacity).toBe(1);
    expect(second.id).not.toBe(firstId);
    expect(second).toEqual({
      id: second.id,
      age: 0,
      ...secondInit,
    });
  });

  it('keeps particle ids stable when swap-and-pop moves another particle into place', () => {
    const pool = new ParticlePool();
    const a = pool.spawn(createInit({ x: 10 }));
    const b = pool.spawn(createInit({ x: 20 }));
    const c = pool.spawn(createInit({ x: 30 }));
    const cId = c.id;

    expect(pool.removeAt(0)).toBe(true);
    expect(pool.size).toBe(2);
    expect(pool.at(0)).toBe(c);
    expect(pool.at(0)?.id).toBe(cId);
    expect(pool.at(1)).toBe(b);
    expect(a.id).not.toBe(cId);
  });

  it('does not skip swapped particles when multiple particles die in the same step', () => {
    const pool = new ParticlePool();
    const physics: PhysicsConfig = { gravity: 100, wind: 0, drag: 0 };

    // Indices 0, 1, 3, 5 die on the first 0.05s step; indices 2 and 4 survive
    pool.spawn(createInit({ x: 1, lifetime: 0.04 }));
    pool.spawn(createInit({ x: 2, lifetime: 0.05 }));
    const survivorA = pool.spawn(createInit({ x: 3, lifetime: 2 }));
    pool.spawn(createInit({ x: 4, lifetime: 0.01 }));
    const survivorB = pool.spawn(createInit({ x: 5, lifetime: 2 }));
    pool.spawn(createInit({ x: 6, lifetime: 0.05 }));

    const survivorAId = survivorA.id;
    const survivorBId = survivorB.id;

    pool.step(0.05, physics);

    expect(pool.size).toBe(2);
    const remainingIds = new Set<number>();
    pool.forEach((particle) => {
      remainingIds.add(particle.id);
      // Verify every survivor was stepped exactly once
      expect(particle.age).toBeCloseTo(0.05, 9);
      expect(particle.vy).toBeCloseTo(5, 9);
      expect(particle.y).toBeCloseTo(300 + 0.5 * 100 * 0.05 * 0.05, 9);
    });

    expect(remainingIds).toEqual(new Set([survivorAId, survivorBId]));
  });

  it('does not skip any particle when removing multiple entries during forEach', () => {
    const pool = new ParticlePool();
    const spawnedIds: number[] = [];
    for (let i = 0; i < 6; i++) {
      spawnedIds.push(pool.spawn(createInit({ x: i })).id);
    }

    const visited: number[] = [];
    const idsToRemove = new Set([spawnedIds[0], spawnedIds[1], spawnedIds[3], spawnedIds[5]]);

    pool.forEach((particle, index) => {
      visited.push(particle.id);
      if (idsToRemove.has(particle.id)) {
        pool.removeAt(index);
      }
    });

    expect(visited).toHaveLength(spawnedIds.length);
    expect(new Set(visited)).toEqual(new Set(spawnedIds));
    expect(pool.size).toBe(2);
  });

  it('removes particles when lifetime expires inside bounds', () => {
    const pool = new ParticlePool();
    const bounds: SimulationBounds = { width: 800, height: 600 };
    const physics: PhysicsConfig = { gravity: 0, wind: 0, drag: 0 };

    pool.spawn(createInit({ x: 400, y: 300, lifetime: 0.1 }));

    pool.step(0.05, physics, bounds);
    expect(pool.size).toBe(1);

    pool.step(0.05, physics, bounds);
    expect(pool.size).toBe(0);
  });

  it('removes particles that exit left, right, or bottom before lifetime ends', () => {
    const pool = new ParticlePool();
    const bounds: SimulationBounds = { width: 800, height: 600 };
    const physics: PhysicsConfig = { gravity: 0, wind: 0, drag: 0 };

    pool.spawn(createInit({ x: -5, y: 300, vx: -200, size: 10, lifetime: 10 }));
    pool.spawn(createInit({ x: 805, y: 300, vx: 200, size: 10, lifetime: 10 }));
    pool.spawn(createInit({ x: 400, y: 605, vy: 200, size: 10, lifetime: 10 }));

    pool.step(0.05, physics, bounds);
    expect(pool.size).toBe(0);
  });

  it('keeps an upward-launched particle alive above the top edge until it falls back down', () => {
    const pool = new ParticlePool();
    const bounds: SimulationBounds = { width: 800, height: 600 };
    const physics: PhysicsConfig = { gravity: 800, wind: 0, drag: 0 };

    const particle = pool.spawn(
      createInit({
        x: 400,
        y: 20,
        vx: 0,
        vy: -400,
        size: 10,
        lifetime: 5,
      }),
    );

    let wentAboveTop = false;
    let returnedIntoBounds = false;

    for (let i = 0; i < 60; i++) {
      pool.step(1 / 60, physics, bounds);
      expect(pool.size).toBe(1);

      if (particle.y < -50) {
        wentAboveTop = true;
      }
      if (wentAboveTop && particle.y > 0) {
        returnedIntoBounds = true;
      }
    }

    expect(wentAboveTop).toBe(true);
    expect(returnedIntoBounds).toBe(true);
  });

  it('clears active particles while retaining allocated pool capacity', () => {
    const pool = new ParticlePool();
    const first = pool.spawn(createInit());
    pool.spawn(createInit());

    pool.clear();
    expect(pool.size).toBe(0);
    expect(pool.capacity).toBe(2);
    expect(pool.removeAt(0)).toBe(false);

    const reused = pool.spawn(createInit({ x: 99 }));
    expect(reused).toBe(first);
    expect(pool.capacity).toBe(2);
  });
});
