import { createConfetti } from '/dist/index.js';

const TIMEOUT = 15_000;
const results = [];
const images = {};
const errors = [];
addEventListener('error', (event) => errors.push(event.message));
addEventListener('unhandledrejection', (event) => errors.push(String(event.reason)));

const frame = () => new Promise(requestAnimationFrame);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function until(condition, message) {
  const end = performance.now() + TIMEOUT;
  while (!condition()) {
    assert(performance.now() < end, `Timed out: ${message}`);
    await sleep(20);
  }
}

function createContainer(width = 300, height = 200) {
  const container = document.createElement('div');
  // On screen, so browsers don't throttle it
  container.style.cssText = `position:fixed;right:0;bottom:0;width:${width}px;height:${height}px`;
  document.body.append(container);
  return container;
}

function paintedPixels(canvas) {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let painted = 0;
  for (let i = 3; i < data.length; i += 4) {
    painted += data[i] > 0 ? 1 : 0;
  }
  return painted;
}

async function test(name, run) {
  const container = createContainer();
  const controllers = [];
  const create = (options) => {
    const confetti = createConfetti({ container, respectReducedMotion: false, ...options });
    controllers.push(confetti);
    return confetti;
  };
  const result = { name, ok: true, detail: '' };
  errors.length = 0;

  try {
    result.detail = (await run({ container, create })) ?? '';
    assert(errors.length === 0, `Uncaught: ${errors.join('; ')}`);
  } catch (error) {
    result.ok = false;
    result.detail = String(error);
  }

  for (const confetti of controllers) {
    confetti.destroy();
  }
  container.remove();
  results.push(result);

  const item = document.createElement('li');
  item.textContent = `${result.ok ? '✅' : '❌'} ${name}${result.detail ? `: ${result.detail}` : ''}`;
  document.querySelector('#results').append(item);
}

async function finish() {
  const failed = results.filter((result) => !result.ok).length;
  document.querySelector('#status').textContent = failed
    ? `${failed} of ${results.length} failed`
    : `All ${results.length} passed`;

  const report = { userAgent: navigator.userAgent, dpr: devicePixelRatio, results, images };
  // Nothing listens when the page is opened by hand
  await fetch('/report', { method: 'POST', body: JSON.stringify(report) }).catch(() => {});
}

// A covered window or a sleeping screen stops every animation, so the rest would only time out
await test('the browser animates this page', async () => {
  const frames = (async () => {
    for (let i = 0; i < 10; i++) {
      await frame();
    }
    return true;
  })();
  const animates = await Promise.race([frames, sleep(5000)]);
  assert(animates, `fewer than 10 frames in 5 s, page ${document.visibilityState}`);
});
if (!results[0].ok) {
  await finish();
  throw new Error('This page needs a visible window.');
}

const source = document.createElement('canvas');
source.width = 64;
source.height = 32;
const sourceCtx = source.getContext('2d');
sourceCtx.fillStyle = '#2f8cff';
sourceCtx.fillRect(0, 0, 64, 32);
sourceCtx.fillStyle = '#ffffff';
sourceCtx.fillRect(8, 8, 16, 16);

const loaded = new Image();
loaded.src = source.toDataURL();
await loaded.decode();

const shapes = {
  rect: 'rect',
  circle: 'circle',
  strip: 'strip',
  star: 'star',
  text: { text: 'WOW' },
  emoji: { text: '🎉' },
  'image URL': { image: source.toDataURL() },
  'image element': { image: loaded },
  'canvas element': { image: source },
  ImageBitmap: { image: await createImageBitmap(source) },
  'broken image': { image: '/missing.png' },
};

for (const [name, shape] of Object.entries(shapes)) {
  await test(`draws ${name}`, async ({ container, create }) => {
    // Slow enough to stay inside the container for the picture
    create({ mode: 'manual', shapes: [shape], particleCount: 40 }).fire({
      origin: { y: 0.9 },
      speed: 350,
    });
    const canvas = container.querySelector('canvas');
    await until(() => paintedPixels(canvas) > 100, 'nothing was painted');
    await sleep(250);
    images[name] = canvas.toDataURL();
  });
}

await test('draws with drawShape', async ({ container, create }) => {
  create({
    drawShape: (ctx, { size, progress }) => {
      ctx.globalAlpha = 1 - progress;
      ctx.beginPath();
      ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
      ctx.fill();
    },
  });
  await until(() => paintedPixels(container.querySelector('canvas')) > 100, 'nothing was painted');
});

for (const mode of ['burst', 'rain', 'cannons']) {
  await test(`${mode} paints, finishes once and leaves a clean canvas`, async (context) => {
    let completed = 0;
    context.create({ mode, duration: 300, gravity: 3000, onComplete: () => completed++ });
    const canvas = context.container.querySelector('canvas');
    await until(() => paintedPixels(canvas) > 0, 'nothing was painted');
    await until(() => completed > 0, 'onComplete was not called');
    await sleep(100);
    assert(completed === 1, `onComplete ran ${completed} times`);
    assert(paintedPixels(canvas) === 0, 'the canvas is not empty');
  });
}

await test('matches the pixel ratio and follows container resizes', async (context) => {
  context.create({ mode: 'manual' });
  const canvas = context.container.querySelector('canvas');
  const matches = () =>
    canvas.width === Math.round(canvas.clientWidth * devicePixelRatio) &&
    canvas.height === Math.round(canvas.clientHeight * devicePixelRatio);
  assert(canvas.clientWidth === 300 && matches(), `${canvas.width}x${canvas.height}`);
  context.container.style.width = '211px';
  await until(() => canvas.clientWidth === 211 && matches(), 'the canvas did not resize');
});

await test('pause freezes the picture and resume continues', async ({ container, create }) => {
  const confetti = create({});
  const canvas = container.querySelector('canvas');
  await until(() => paintedPixels(canvas) > 0, 'nothing was painted');
  confetti.pause();
  await frame();
  const before = canvas.toDataURL();
  await sleep(150);
  assert(canvas.toDataURL() === before, 'it moved while paused');
  confetti.resume();
  await until(() => canvas.toDataURL() !== before, 'it did not resume');
});

await test('stops while the page is hidden', async ({ container, create }) => {
  create({});
  const canvas = container.querySelector('canvas');
  await until(() => paintedPixels(canvas) > 0, 'nothing was painted');
  const setVisibility = (value) => {
    Object.defineProperty(document, 'visibilityState', { value, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  try {
    setVisibility('hidden');
    const before = canvas.toDataURL();
    await sleep(150);
    assert(canvas.toDataURL() === before, 'it moved while hidden');
    setVisibility('visible');
    await until(() => canvas.toDataURL() !== before, 'it did not resume');
  } finally {
    delete document.visibilityState;
  }
});

await test('draws nothing with reduced motion', async ({ container, create }) => {
  const original = window.matchMedia;
  window.matchMedia = (query) =>
    query.includes('prefers-reduced-motion')
      ? { matches: true, addEventListener() {}, removeEventListener() {} }
      : original.call(window, query);
  try {
    let completed = 0;
    create({ respectReducedMotion: true, onComplete: () => completed++ });
    await until(() => completed === 1, 'onComplete was not called');
    assert(paintedPixels(container.querySelector('canvas')) === 0, 'something was painted');
  } finally {
    window.matchMedia = original;
  }
});

await test('full page: covers the viewport, lets clicks through, and cleans up', async () => {
  const confetti = createConfetti({ respectReducedMotion: false });
  const canvas = document.body.lastElementChild;
  try {
    assert(canvas instanceof HTMLCanvasElement, 'the canvas is not in the body');
    const { top, left, width } = canvas.getBoundingClientRect();
    assert(top === 0 && left === 0, `it starts at ${left},${top}`);
    assert(Math.abs(width - document.documentElement.clientWidth) <= 1, `it is ${width}px wide`);
    assert(getComputedStyle(canvas).zIndex === '9999', 'wrong z-index');
    assert(document.elementFromPoint(20, 20) !== canvas, 'it catches clicks');
  } finally {
    confetti.destroy();
  }
  assert(!canvas.isConnected, 'the canvas is still there');
});

await test('speed with 1000 text particles (not a pass or fail)', async ({ create }) => {
  create({ shapes: [{ text: '🎉' }, { text: 'WOW' }], particleCount: 1000, gravity: 100 });
  const times = [];
  let last = await frame();
  for (let i = 0; i < 60; i++) {
    const now = await frame();
    times.push(now - last);
    last = now;
  }
  times.sort((a, b) => a - b);
  return `median frame ${times[30].toFixed(1)} ms, slowest ${times[59].toFixed(1)} ms`;
});

await finish();
