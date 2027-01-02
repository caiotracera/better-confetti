# Contributing to better-confetti

Thanks for helping. Small fixes can go straight to a pull request. For a new feature or an API change, open an issue first so we can agree on the design before you write the code.

## Setup

You need Node.js and npm. CI runs on Node 26, so use that version if something behaves differently on yours.

```sh
git clone https://github.com/caiotracera/better-confetti.git
cd better-confetti
npm ci
npm run check
```

| Command              | What it does                                             |
| -------------------- | -------------------------------------------------------- |
| `npm run check`      | Lint, types, tests and build. CI runs this same command. |
| `npm run lint:fix`   | Fixes formatting and import order with Biome.            |
| `npm run test:watch` | Runs the tests again on every change.                    |
| `npm run build`      | Writes the package to `dist/`.                           |

`npm ci` also turns on a pre-commit hook that formats your staged files with Biome. If you have unstaged changes, it only checks the formatting and asks you to fix it.

## Where things are

| Path                             | Contents                                                          |
| -------------------------------- | ----------------------------------------------------------------- |
| `src/confetti.ts`                | `createConfetti()`: canvas, animation loop, emission and cleanup. |
| `src/options.ts`                 | Public types, defaults and input validation.                      |
| `src/physics.ts`                 | Motion for one time step.                                         |
| `src/pool.ts`, `src/particle.ts` | Particle storage and lifetime.                                    |
| `src/react/`                     | React entry point, published as `better-confetti/react`.          |
| `src/__tests__/`                 | Tests.                                                            |

## Rules for the engine

- No runtime dependencies. Code outside `src/react/` can't import React.
- Every movement uses elapsed time, never the number of frames.
- Importing any entry point must work without `window` or `document`.
- Physics uses CSS pixels. Only the canvas backing store uses `devicePixelRatio`.
- `destroy()` removes every listener, observer and animation frame you add.
- Inside `src/`, import with `@/` instead of `../`.

## Tests

Add a test for each behavior you change, and check that it fails when you break the code on purpose. Control `Math.random` when the result depends on it, so the test can't pass by luck.

The tests run in `happy-dom`, which has no layout or Canvas 2D. If you change what appears on screen, also try it in a real browser and attach a screenshot or recording to the pull request.

## Commits and pull requests

- Name the branch after the type of change, such as `feat/star-shape` or `fix/resize-blur`.
- Write commits as `<type>: <summary>`, with `feat`, `fix`, `docs`, `test`, `refactor` or `chore`.
- Keep one change per pull request, and update the README when the public API changes.
- Say what you tested and what you couldn't test.

If your change affects people who use the package, run `npx changeset` and commit the file it creates. While the version is 0.0.x, always pick `patch`. From 0.1.0 on, pick `patch` for fixes and `minor` for features or breaking changes. Describe the change for someone who uses the library. Changes to docs, tests or CI don't need one.

## Releases

Nobody edits the version or `CHANGELOG.md` by hand. When changesets reach `main`, a workflow opens a pull request named `chore: release` with the new version and changelog. Merging it publishes to npm and creates the GitHub release. GitHub doesn't start CI on that pull request by itself, so click "Approve workflows to run" first.

By contributing, you agree that your work is released under the [MIT license](./LICENSE).
