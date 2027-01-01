<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./.github/assets/logo-dark.svg">
    <img src="./.github/assets/logo-light.svg" alt="better-confetti" width="100%">
  </picture>
</p>

<p align="center">
  Canvas confetti for the browser. No dependencies, and the same speed on every screen.
</p>

<p align="center">
  <a href="https://github.com/caiotracera/better-confetti/actions/workflows/ci.yml"><img src="https://github.com/caiotracera/better-confetti/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="./package.json"><img src="https://img.shields.io/badge/runtime_dependencies-0-3ecf6e" alt="0 runtime dependencies"></a>
  <a href="./tsconfig.json"><img src="https://img.shields.io/badge/TypeScript-strict-2f8cff?logo=typescript&logoColor=white" alt="TypeScript in strict mode"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/caiotracera/better-confetti?color=9b5cff" alt="MIT license"></a>
  <a href="./CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-ff4d5e" alt="Pull requests welcome"></a>
</p>

|                                             `burst`                                              |                                           `rain`                                           |                                                   `cannons`                                                    |
| :----------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------: | :------------------------------------------------------------------------------------------------------------: |
| <img src="./.github/assets/burst.gif" alt="A burst of confetti opening and falling" width="280"> | <img src="./.github/assets/rain.gif" alt="Confetti raining from the top edge" width="280"> | <img src="./.github/assets/cannons.gif" alt="Two confetti cannons firing from the bottom corners" width="280"> |

> [!NOTE]
> better-confetti is in development and isn't on npm yet. The API can change before the first release. See [Try it now](#try-it-now).

## Why another confetti library

- **Same motion at any refresh rate.** Gravity, wind, drag and rotation follow elapsed time, so 60 Hz and 240 Hz screens show the same fall.
- **Sharp on HiDPI screens.** The canvas follows `devicePixelRatio`, browser zoom and container resizes.
- **Accessible by default.** With `prefers-reduced-motion`, nothing is drawn and `onComplete` still runs.
- **Idle when it should be.** The animation loop stops when the last particle is gone and pauses in hidden tabs.
- **Safe on the server.** You can import and call it without a DOM.

## Quick start

```ts
import { createConfetti } from 'better-confetti';

createConfetti();
```

That fires one burst over the whole viewport. To decide when it fires, use `manual` mode:

```ts
const confetti = createConfetti({ mode: 'manual' });

button.addEventListener('click', () => {
  confetti.fire({ origin: { x: 0.5, y: 0.7 }, spread: 90 });
});
```

Call `confetti.destroy()` when you no longer need it. It removes the canvas and every listener.

### Try it now

Until the first release, build the package from source:

```sh
git clone https://github.com/caiotracera/better-confetti.git
cd better-confetti
npm ci
npm run build
npm pack
```

Then install the generated file in your project:

```sh
npm install ../better-confetti/better-confetti-0.0.1.tgz
```

## Recipes

### Rain for five seconds, then do something

```ts
createConfetti({
  mode: 'rain',
  particleCount: 120, // per second
  duration: 5000,
  onComplete: () => console.log('the floor is clean'),
});
```

### Cannons inside an element

```ts
createConfetti({
  container: document.querySelector<HTMLElement>('#card'),
  mode: 'cannons',
});
```

The element must already be in the document. If its `position` is `static`, it gets `position: relative` until `destroy()`.

### Shapes, emoji and images

```ts
createConfetti({
  shapes: ['circle', 'star', { text: '🎉' }, { image: '/logo.png' }],
  rotationRange: 60,
  rotationSpeed: 90,
});
```

Text and images are drawn twice as large as paper pieces. Nothing appears for an image until it loads, and one that fails to load becomes a rectangle.

### Draw your own

```ts
createConfetti({
  drawShape: (ctx, { size, progress }) => {
    ctx.globalAlpha = 1 - progress; // fade out with age
    ctx.beginPath();
    ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
    ctx.fill();
  },
});
```

The canvas is already centered on the particle and rotated, with `fillStyle` set to its color. You also get `id`, `color` and `shapeIndex`, which stay the same for the particle's whole life.

### React

A `<Confetti />` component is planned. Until then, use an effect:

```tsx
import { createConfetti } from 'better-confetti';
import { useEffect, useRef } from 'react';

export function Celebration() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const confetti = createConfetti({ container: ref.current, mode: 'cannons' });
    return () => confetti.destroy();
  }, []);

  return <div ref={ref} style={{ height: 400 }} />;
}
```

## API

### `createConfetti(options?)`

Every option is optional. Apart from `container` and the color strings, an invalid value falls back to its default.

| Option                 | Default    | Description                                                                                                                                       |
| ---------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `container`            | viewport   | Element to draw in. `null` or an invalid element returns a controller that does nothing.                                                          |
| `mode`                 | `'burst'`  | `'burst'` fires once on creation, `'manual'` waits for `fire()`, `'rain'` falls from the top edge and `'cannons'` shoots from the bottom corners. |
| `particleCount`        | `80`       | Particles per burst. In `rain` and `cannons`, particles per second.                                                                               |
| `duration`             | `3000`     | How long `rain` and `cannons` emit, in ms. `Infinity` emits until `clear()` or `destroy()`.                                                       |
| `colors`               | 6 colors   | Array of CSS colors. A string that isn't a valid color draws black.                                                                               |
| `shapes`               | `['rect']` | Any mix of `'rect'`, `'circle'`, `'strip'`, `'star'`, `{ text }` and `{ image }`. Repeat one to make it more common.                              |
| `drawShape`            | none       | Function that draws each particle itself. It replaces `shapes`.                                                                                   |
| `rotationRange`        | `360`      | Range of starting angles in degrees, centered on upright. `0` starts every particle upright.                                                      |
| `rotationSpeed`        | `450`      | Maximum spin in degrees per second, in either direction. `0` disables it.                                                                         |
| `gravity`              | `700`      | Downward acceleration, in px/s².                                                                                                                  |
| `wind`                 | `0`        | Horizontal acceleration, in px/s². Positive values push to the right.                                                                             |
| `drag`                 | `2.5`      | Air resistance, in 1/s. Higher values slow particles sooner.                                                                                      |
| `zIndex`               | `9999`     | CSS `z-index` of the canvas, as an integer. Inside a `container`, none is set by default.                                                         |
| `respectReducedMotion` | `true`     | Draws nothing when the user prefers reduced motion.                                                                                               |
| `onComplete`           | none       | Called after emission ends and the last particle is gone. `clear()` and `destroy()` cancel it.                                                    |

### Controller

| Method                 | Description                                                      |
| ---------------------- | ---------------------------------------------------------------- |
| `fire(options?)`       | Adds a burst, in any mode.                                       |
| `pause()` / `resume()` | Freezes and continues the animation.                             |
| `clear()`              | Removes all particles and stops emission.                        |
| `reset()`              | Clears, unpauses and starts the mode again.                      |
| `destroy()`            | Removes the canvas, observers and listeners. Safe to call twice. |

### `fire(options?)`

| Option          | Default               | Description                                            |
| --------------- | --------------------- | ------------------------------------------------------ |
| `origin`        | `{ x: 0.5, y: 0.6 }`  | Start point, from 0 to 1, relative to the canvas size. |
| `particleCount` | from `createConfetti` | Particles in this burst.                               |
| `angle`         | `90`                  | Direction in degrees. `90` is up, `0` is right.        |
| `spread`        | `70`                  | Width of the cone, in degrees.                         |
| `speed`         | `1000`                | Base launch speed, in px/s.                            |

## Browser support

It needs Canvas 2D and `ResizeObserver`, and the build targets ES2022. So far it has only been tested in Chrome. Reports from Firefox, Safari and real phones are welcome.

A modal `<dialog>` always appears in front of viewport confetti, whatever its `zIndex`. To celebrate inside one, pass the dialog as `container`.

## Roadmap

- [x] Physics, particle pool and canvas lifecycle
- [x] `burst`, `manual`, `rain` and `cannons` modes
- [x] Circles, strips, stars, emoji, images and custom shapes
- [ ] React component and hook
- [ ] Playground
- [ ] First npm release
- [ ] Rendering in a Web Worker

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](./CONTRIBUTING.md) covers the setup and the rules the engine follows.

## License

[MIT](./LICENSE) © Caio Tracera
