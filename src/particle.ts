export interface Particle {
  /** Stable identifier while the particle is alive. */
  id: number;
  /** Horizontal position in CSS pixels. */
  x: number;
  /** Vertical position in CSS pixels. */
  y: number;
  /** Horizontal velocity in CSS pixels per second. */
  vx: number;
  /** Vertical velocity in CSS pixels per second. */
  vy: number;
  /** Rotation angle in radians. */
  rotation: number;
  /** Angular velocity in radians per second. */
  rotationSpeed: number;
  /** Base size in CSS pixels. */
  size: number;
  /** CSS color value. */
  color: string;
  /** Elapsed time since spawn in seconds. */
  age: number;
  /** Maximum lifetime in seconds. */
  lifetime: number;
}

export type ParticleInit = Omit<Particle, 'id' | 'age'>;

export interface SimulationBounds {
  /** Viewport width in CSS pixels. */
  width: number;
  /** Viewport height in CSS pixels. */
  height: number;
}

/**
 * Computes normalized lifecycle progress in [0, 1] as age / lifetime.
 */
export function getParticleProgress(
  particle: Readonly<Pick<Particle, 'age' | 'lifetime'>>,
): number {
  if (particle.lifetime <= 0) {
    return 1;
  }

  const ratio = particle.age / particle.lifetime;
  if (Number.isNaN(ratio) || ratio <= 0) {
    return 0;
  }

  return Math.min(ratio, 1);
}

/**
 * Checks whether a particle has left the simulation area on the left, right, or bottom edge.
 * Particles above the top edge (y < 0) stay alive so upward launches can arc back into view.
 */
export function isParticleOutOfBounds(
  particle: Readonly<Pick<Particle, 'x' | 'y' | 'size'>>,
  bounds: Readonly<SimulationBounds>,
): boolean {
  const margin = Math.max(0, particle.size);
  return (
    particle.x + margin < 0 ||
    particle.x - margin > bounds.width ||
    particle.y - margin > bounds.height
  );
}

/**
 * Returns true while the particle has remaining lifetime and has not exited the bounds.
 */
export function isParticleAlive(
  particle: Readonly<Particle>,
  bounds?: Readonly<SimulationBounds>,
): boolean {
  if (particle.age >= particle.lifetime) {
    return false;
  }

  if (bounds !== undefined && isParticleOutOfBounds(particle, bounds)) {
    return false;
  }

  return true;
}
