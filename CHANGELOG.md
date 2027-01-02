# better-confetti

## 0.1.0

### Minor Changes

- f70d870: Add the `<Confetti />` component to `better-confetti/react`. It fires when it mounts, and its `ref` has `fire`, `pause`, `resume`, `clear` and `reset`.
- ce4d714: Add `better-confetti/react` with the `useConfetti` hook. It works with React 16.14 and newer.

## 0.0.2

### Patch Changes

- 3fd5c8f: Call `onComplete` once when `fire()` runs several times in a row and the user prefers reduced motion.
- 3fd5c8f: Make `cannons` shoot higher on tall screens.
- 3fd5c8f: Add circles, strips, stars, text, emoji and images with the `shapes` option. Use `drawShape` to draw each particle yourself, and `rotationRange` and `rotationSpeed` to control the spin.
