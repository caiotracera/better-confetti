import { useEffect, useRef, useState } from 'react';
import { createConfetti } from '@/confetti';
import type { ConfettiController, ConfettiOptions } from '@/options';

/** Every controller method except `destroy()`, which the hook calls on unmount. */
export type ConfettiHandle = Omit<ConfettiController, 'destroy'>;

export interface UseConfettiOptions extends Omit<ConfettiOptions, 'container'> {
  /**
   * Element to draw in, or a ref to it. Nothing is drawn while it is `null`. Defaults to the
   * viewport.
   */
  container?: HTMLElement | null | { readonly current: HTMLElement | null };
}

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
 * latest function is always used, without starting over.
 *
 * The returned object is the same on every render. Its methods do nothing before mount and after
 * unmount. Effects of child components run before this one mounts, so a `fire()` there is lost.
 */
export function useConfetti(options: UseConfettiOptions = {}): ConfettiHandle {
  const controller = useRef<ConfettiController | null>(null);
  const latest = useRef(options);
  const applied = useRef<unknown>(null);

  const [handle] = useState<ConfettiHandle>(() => ({
    fire: (fireOptions) => controller.current?.fire(fireOptions),
    pause: () => controller.current?.pause(),
    resume: () => controller.current?.resume(),
    clear: () => controller.current?.clear(),
    reset: () => controller.current?.reset(),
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
      onComplete: () => latest.current.onComplete?.(),
    });
  });

  useEffect(
    () => () => {
      controller.current?.destroy();
      controller.current = null;
    },
    [],
  );

  return handle;
}
