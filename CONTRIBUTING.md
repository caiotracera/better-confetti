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
| `src/react/`                     | React entry point, a placeholder that isn't published yet.        |
| `src/__tests__/`                 | Tests.                                                            |
| `browser-tests/`                 | Tests that run in real browsers.                                  |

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

`browser-tests/` covers that part. It opens the built package in a page that tests itself and reports back, so it works in any browser that can open a URL. CI runs it in Chrome, Firefox, Edge, an iPhone simulator and an Android emulator. Safari on macOS isn't covered, because the page stalls on GitHub's Mac runners before the tests start. Open it by hand on a Mac when a change could affect Safari. To run it yourself:

```sh
npm run build
node browser-tests/run.mjs firefox --headless {url}
```

Leave out the browser command to get a URL that you can open by hand.

## Commits and pull requests

- Name the branch after the type of change, such as `feat/star-shape` or `fix/resize-blur`.
- Write commits as `<type>: <summary>`, with `feat`, `fix`, `docs`, `test`, `refactor` or `chore`.
- Keep one change per pull request, and update the README when the public API changes.
- Say what you tested and what you couldn't test.

By contributing, you agree that your work is released under the [MIT license](./LICENSE).
