import {
  isParticleAlive,
  type Particle,
  type ParticleInit,
  type SimulationBounds,
} from '@/particle';
import {
  applyStepCoefficients,
  clampDeltaTime,
  computeStepCoefficients,
  DEFAULT_MAX_DELTA_TIME,
  type PhysicsConfig,
} from '@/physics';

/**
 * Object pool for particles with O(1) swap-and-pop removal and zero per-frame allocations.
 * Active particles live in indices [0, size); inactive particles stay in [size, capacity) for reuse.
 */
export class ParticlePool {
  private readonly particles: Particle[] = [];
  private activeCount = 0;
  private nextId = 1;

  /** Number of currently active particles. */
  get size(): number {
    return this.activeCount;
  }

  /** Total allocated particle slots in the pool (active + reusable). */
  get capacity(): number {
    return this.particles.length;
  }

  /**
   * Acquires a particle slot (reusing an inactive object when available), assigns a fresh
   * stable id, resets age to 0, and initializes every field from `init`.
   */
  spawn(init: Readonly<ParticleInit>): Particle {
    const id = this.nextId++;
    const recycled = this.particles[this.activeCount];

    if (recycled !== undefined) {
      recycled.id = id;
      recycled.x = init.x;
      recycled.y = init.y;
      recycled.vx = init.vx;
      recycled.vy = init.vy;
      recycled.rotation = init.rotation;
      recycled.rotationSpeed = init.rotationSpeed;
      recycled.size = init.size;
      recycled.color = init.color;
      recycled.age = 0;
      recycled.lifetime = init.lifetime;
      this.activeCount++;
      return recycled;
    }

    const particle: Particle = {
      id,
      x: init.x,
      y: init.y,
      vx: init.vx,
      vy: init.vy,
      rotation: init.rotation,
      rotationSpeed: init.rotationSpeed,
      size: init.size,
      color: init.color,
      age: 0,
      lifetime: init.lifetime,
    };

    this.particles.push(particle);
    this.activeCount++;
    return particle;
  }

  /**
   * Returns the active particle at `index`, or `undefined` if out of range.
   */
  at(index: number): Particle | undefined {
    if (index < 0 || index >= this.activeCount) {
      return undefined;
    }

    return this.particles[index];
  }

  /**
   * Removes the active particle at `index` in O(1) time via swap-and-pop.
   * Returns true if a particle was removed.
   */
  removeAt(index: number): boolean {
    if (index < 0 || index >= this.activeCount) {
      return false;
    }

    const lastIndex = this.activeCount - 1;
    if (index !== lastIndex) {
      const removed = this.particles[index];
      const last = this.particles[lastIndex];
      if (removed !== undefined && last !== undefined) {
        this.particles[index] = last;
        this.particles[lastIndex] = removed;
      }
    }

    this.activeCount = lastIndex;
    return true;
  }

  /**
   * Marks all active particles as inactive while keeping their objects pooled for reuse.
   */
  clear(): void {
    this.activeCount = 0;
  }

  /**
   * Iterates over all active particles. Calling `removeAt(index)` for the current particle
   * during iteration visits the swapped-in replacement without skipping it.
   */
  forEach(callback: (particle: Particle, index: number) => void): void {
    for (let i = 0; i < this.activeCount; ) {
      const particle = this.particles[i];
      if (particle === undefined) {
        break;
      }

      callback(particle, i);

      if (this.particles[i] === particle) {
        i++;
      }
    }
  }

  /**
   * Advances every active particle by clamped `dt` and removes expired or out-of-bounds
   * particles in a single pass without skipping swapped-in particles.
   */
  step(
    dt: number,
    physics: Readonly<PhysicsConfig>,
    bounds?: Readonly<SimulationBounds>,
    maxDeltaTime = DEFAULT_MAX_DELTA_TIME,
  ): void {
    const safeDt = clampDeltaTime(dt, maxDeltaTime);
    if (safeDt === 0) {
      return;
    }

    const coeffs = computeStepCoefficients(safeDt, physics.drag);
    for (let i = 0; i < this.activeCount; ) {
      const particle = this.particles[i];
      if (particle === undefined) {
        break;
      }

      applyStepCoefficients(particle, coeffs, physics);

      if (!isParticleAlive(particle, bounds)) {
        this.removeAt(i);
      } else {
        i++;
      }
    }
  }
}
