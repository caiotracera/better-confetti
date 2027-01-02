import { version } from '../package.json';

export { createConfetti } from '@/confetti';
export type {
  ConfettiController,
  ConfettiMode,
  ConfettiOptions,
  ConfettiOrigin,
  ConfettiShape,
  DrawShape,
  FireOptions,
  ShapeParticle,
} from '@/options';

export const VERSION: string = version;
