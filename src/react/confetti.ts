import { forwardRef, useImperativeHandle } from 'react';
import { type ConfettiHandle, type UseConfettiOptions, useConfetti } from '@/react/use-confetti';

export type ConfettiProps = UseConfettiOptions;

/**
 * Shows confetti while it is mounted. It takes the same options as `createConfetti`, with the same
 * defaults, and `container` also accepts a ref. See `useConfetti` for what happens when they change.
 *
 * It renders no element of its own. The `ref` gives you `fire()`, `pause()`, `resume()`, `clear()`
 * and `reset()`.
 */
export const Confetti = forwardRef<ConfettiHandle, ConfettiProps>(function Confetti(props, ref) {
  const confetti = useConfetti({ ...props, mode: props.mode ?? 'burst' });
  useImperativeHandle(ref, () => confetti, [confetti]);
  return null;
});
