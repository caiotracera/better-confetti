import { useEffect, useRef, useState } from 'react';
import { createConfetti } from '@/confetti';
import type { ConfettiController, ConfettiOptions, FireOptions } from '@/options';

/** Every controller method except `destroy()`, which the hook calls on unmount. */
export type ConfettiHandle = Omit<ConfettiController, 'destroy'>;

export interface UseConfettiOptions extends Omit<ConfettiOptions, 'container'> {
  /**
   * Element to draw in, or a ref to it. Nothing is drawn while it is `null`. Defaults to the
   * viewport. A ref is read when the component that calls the hook renders, so an element that
   * appears later in a child is only found on the next render.
   */
  container?: HTMLElement | null | { readonly current: HTMLElement | null };
}

/**
 * A burst this recent is fired again when an option changes. React can apply a change made in the
 * same handler a few frames after `fire()`, and the old controller takes the burst with it.
 */
const REPLAY_MS = 200;

function isPlain(value: unknown): value is Record<string, unknown> {
  return (
    Array.isArray(value) ||
    (typeof value === 'object' &&
      value !== null &&
      Object.getPrototypeOf(value) === Object.prototype)
  );
}

/** Compares arrays and plain objects by content, and everything else, such as elements, by identity. */
function isSame(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }

  return (
    isPlain(a) && isPlain(b) && Object.keys({ ...a, ...b }).every((key) => isSame(a[key], b[key]))
  );
}

/**
 * Creates confetti when the component mounts and removes it on unmount. Unlike `createConfetti`,
 * `mode` defaults to `'manual'`, so nothing appears until `fire()`.
 *
 * Changing the value of an option starts over with the new one. A render with equal options does
 * nothing, even if arrays and objects are new. `onComplete` and `drawShape` are the exception: the
 * latest function is always used, without starting over. If `onComplete` changes an option every
 * time and `mode` isn't `'manual'`, the confetti never ends.
 *
 * The returned object is the same on every render. `fire()` works in the same handler that changes
 * an option, unless React takes more than 200 ms to render it, and in effects of this component and
 * its children. After unmount, the methods do
 * nothing.
 */
export function useConfetti(options: UseConfettiOptions = {}): ConfettiHandle {
  const controller = useRef<ConfettiController | null>(null);
  const latest = useRef(options);
  const applied = useRef<unknown>(null);
  const recentBursts = useRef<{ time: number; fireOptions: FireOptions }[]>([]);

  const [handle] = useState<ConfettiHandle>(() => ({
    fire: (fireOptions) => {
      controller.current?.fire(fireOptions);
      const time = Date.now();
      recentBursts.current = recentBursts.current.filter((burst) => time - burst.time < REPLAY_MS);
      recentBursts.current.push({ time, fireOptions: { ...fireOptions } });
    },
    pause: () => {
      recentBursts.current = [];
      controller.current?.pause();
    },
    resume: () => controller.current?.resume(),
    clear: () => {
      recentBursts.current = [];
      controller.current?.clear();
    },
    reset: () => {
      recentBursts.current = [];
      controller.current?.reset();
    },
  }));

  // Runs after every render, because a ref in `container` can point to another element without any
  // option changing
  useEffect(() => {
    latest.current = options;

    const { container, drawShape, onComplete, ...rest } = options;
    const settings: ConfettiOptions = {
      ...rest,
      mode: rest.mode ?? 'manual',
      container: container && 'current' in container ? container.current : container,
    };
    const next = { ...settings, hasDrawShape: drawShape !== undefined };

    if (controller.current !== null && isSame(applied.current, next)) {
      return;
    }

    controller.current?.destroy();
    applied.current = next;
    controller.current = createConfetti({
      ...settings,
      drawShape: drawShape && ((ctx, particle) => latest.current.drawShape?.(ctx, particle)),
      onComplete: () => {
        // With reduced motion this runs right after `fire()`. If it changes an option, firing again
        // would call it forever
        recentBursts.current = [];
        latest.current.onComplete?.();
      },
    });
    for (const { time, fireOptions } of recentBursts.current) {
      if (Date.now() - time < REPLAY_MS) {
        controller.current.fire(fireOptions);
      }
    }
  });

  useEffect(
    () => () => {
      controller.current?.destroy();
      controller.current = null;
      recentBursts.current = [];
    },
    [],
  );

  return handle;
}
