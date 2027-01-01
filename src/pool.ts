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
  type PhysicsConfig,
} from '@/physics';

/**
 * Object pool for particles with O(1) swap-and-pop removal and no per-particle allocations per frame.
 * Active particles live in indices [0, size); inactive particles stay pooled for reuse.
 */
export class ParticlePool {
  private readonly particles: Particle[] = [];
  private activeCount = 0;
  private nextId = 1;

  /** Number of currently active particles. */
  get size(): number {
    return this.activeCount;
  }

  /**
   * Acquires a particle slot (reusing an inactive object when available), assigns a fresh
   * stable id, resets age to 0, and initializes every field from `init`.
   */
  spawn(init: Readonly<ParticleInit>): Particle {
    let particle = this.particles[this.activeCount];

    if (particle === undefined) {
      particle = { ...init, id: 0, age: 0 };
      this.particles.push(particle);
    } else {
      Object.assign(particle, init);
    }

    particle.id = this.nextId++;
    particle.age = 0;
    this.activeCount++;
    return particle;
  }

  /**
   * Marks all active particles as inactive while keeping their objects pooled for reuse.
   */
  clear(): void {
    this.activeCount = 0;
  }

  /**
   * Iterates over all active particles.
   */
  forEach(callback: (particle: Particle) => void): void {
    for (let i = 0; i < this.activeCount; i++) {
      const particle = this.particles[i];
      if (particle !== undefined) {
        callback(particle);
      }
    }
  }

  /**
   * Advances every active particle by clamped `dt` and removes expired or out-of-bounds
   * particles in a single pass without skipping swapped-in particles.
   */
  step(dt: number, physics: Readonly<PhysicsConfig>, bounds?: Readonly<SimulationBounds>): void {
    const safeDt = clampDeltaTime(dt);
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

  private removeAt(index: number): void {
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
  }
}
