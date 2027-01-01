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
  /** Farthest the drawing reaches from the center in CSS pixels. */
  margin: number;
  /** CSS color value. */
  color: string;
  /** Index into the configured shapes. */
  shapeIndex: number;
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
 * Checks whether a particle has left the simulation area on the left, right, or bottom edge.
 * Particles above the top edge (y < 0) stay alive so upward launches can arc back into view.
 */
export function isParticleOutOfBounds(
  particle: Readonly<Pick<Particle, 'x' | 'y' | 'margin'>>,
  bounds: Readonly<SimulationBounds>,
): boolean {
  const margin = Math.max(0, particle.margin);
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
  bounds: Readonly<SimulationBounds>,
): boolean {
  if (particle.age >= particle.lifetime) {
    return false;
  }

  return !isParticleOutOfBounds(particle, bounds);
}
