import type { Particle } from '@/particle';

export interface PhysicsConfig {
  /** Downward acceleration in CSS pixels per second squared. */
  gravity: number;
  /** Horizontal acceleration in CSS pixels per second squared. */
  wind: number;
  /** Linear drag coefficient in inverse seconds (1/s, >= 0). */
  drag: number;
}

export interface StepCoefficients {
  dt: number;
  decay: number;
  velocityPositionFactor: number;
  accelerationPositionFactor: number;
}

/** Default delta-time ceiling in seconds (50 ms / 20 FPS floor). */
export const DEFAULT_MAX_DELTA_TIME = 0.05;

const SMALL_DRAG_THRESHOLD = 1e-3;

/**
 * Clamps frame delta-time to [0, maxDeltaTime] so negative, NaN, or huge steps
 * cannot corrupt or destabilize the simulation.
 */
export function clampDeltaTime(dt: number, maxDeltaTime = DEFAULT_MAX_DELTA_TIME): number {
  if (Number.isNaN(dt) || dt <= 0) {
    return 0;
  }

  const limit =
    Number.isFinite(maxDeltaTime) && maxDeltaTime > 0 ? maxDeltaTime : DEFAULT_MAX_DELTA_TIME;
  return Math.min(dt, limit);
}

/**
 * Precomputes exact analytical integration coefficients for a step of duration `dt`
 * under constant acceleration and linear drag (`dv/dt = a - k*v`, `dp/dt = v`).
 */
export function computeStepCoefficients(dt: number, drag: number): StepCoefficients {
  const k = Number.isFinite(drag) && drag > 0 ? drag : 0;
  const u = k * dt;

  if (u === 0) {
    return {
      dt,
      decay: 1,
      velocityPositionFactor: dt,
      accelerationPositionFactor: 0.5 * dt * dt,
    };
  }

  const decay = Math.exp(-u);
  let phi1: number;
  let phi2: number;

  if (u < SMALL_DRAG_THRESHOLD) {
    const u2 = u * u;
    const u3 = u2 * u;
    const u4 = u3 * u;
    phi1 = 1 - u / 2 + u2 / 6 - u3 / 24 + u4 / 120;
    phi2 = 0.5 - u / 6 + u2 / 24 - u3 / 120 + u4 / 720;
  } else {
    const oneMinusDecay = -Math.expm1(-u);
    phi1 = oneMinusDecay / u;
    phi2 = (1 - phi1) / u;
  }

  return {
    dt,
    decay,
    velocityPositionFactor: dt * phi1,
    accelerationPositionFactor: dt * dt * phi2,
  };
}

/**
 * Applies precomputed exact integration coefficients to a single particle in-place.
 */
export function applyStepCoefficients(
  particle: Particle,
  coeffs: Readonly<StepCoefficients>,
  physics: Readonly<PhysicsConfig>,
): void {
  const { dt, decay, velocityPositionFactor, accelerationPositionFactor } = coeffs;

  particle.x += particle.vx * velocityPositionFactor + physics.wind * accelerationPositionFactor;
  particle.y += particle.vy * velocityPositionFactor + physics.gravity * accelerationPositionFactor;
  particle.vx = particle.vx * decay + physics.wind * velocityPositionFactor;
  particle.vy = particle.vy * decay + physics.gravity * velocityPositionFactor;
  particle.rotation += particle.rotationSpeed * dt;
  particle.age += dt;
}

/**
 * Advances a single particle by clamped `dt` using exact exponential-drag kinematics.
 */
export function stepParticle(
  particle: Particle,
  dt: number,
  physics: Readonly<PhysicsConfig>,
  maxDeltaTime = DEFAULT_MAX_DELTA_TIME,
): void {
  const safeDt = clampDeltaTime(dt, maxDeltaTime);
  if (safeDt === 0) {
    return;
  }

  const coeffs = computeStepCoefficients(safeDt, physics.drag);
  applyStepCoefficients(particle, coeffs, physics);
}
