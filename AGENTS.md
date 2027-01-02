# better-confetti

Zero-dependency TypeScript confetti engine (`better-confetti`) with an optional React wrapper (`better-confetti/react`).

## Architecture boundaries

- Keep `src/` outside `src/react/` framework-agnostic with zero runtime dependencies.
- Keep all entry points SSR-safe: guard `window`, `document`, `ResizeObserver`, and `matchMedia` before access.
- Keep `playground/` excluded from the published npm package.
- Use `@/*` path imports across `src/` instead of parent relative paths (`../`).

## Engine invariants

- Drive every physics update, including rotation and drag, from clamped frame delta-time so 60Hz, 120Hz, and 240Hz displays behave identically.
- Reuse particles through an object pool with O(1) swap-and-pop removal to avoid per-frame allocations.
- Scale canvas backing stores by `devicePixelRatio` while keeping physics coordinates in CSS pixels.
- Respect `prefers-reduced-motion` by default and pause simulation when the page is hidden (`visibilitychange`).
- Teardown every `requestAnimationFrame`, `ResizeObserver`, and DOM listener on destroy or unmount.

## Repository conventions

- Write all code, comments, docs, and commit messages in English.
- Keep commits free of AI co-author trailers or generator footers.
- Add a changeset (`npx changeset`) to every pull request that changes the published package, written for its users. `CONTRIBUTING.md` says when to pick `patch` or `minor`. Never edit the version by hand.
- Run `npm run check` (`lint`, `typecheck`, `test`, `build`) before finishing changes.
