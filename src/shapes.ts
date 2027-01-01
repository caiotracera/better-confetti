import type { ConfettiShape, DrawShape, ShapeParticle } from '@/options';
import type { Particle } from '@/particle';

const RECT_ASPECT_RATIO = 0.55;
const CIRCLE_RADIUS = 0.4;
const STRIP_LENGTH = 1.6;
const STRIP_THICKNESS = 0.3;
const STAR_OUTER_RADIUS = 0.6;
const STAR_INNER_RADIUS = 0.27;
/** Text and images need more room than paper pieces to stay recognizable. */
const SPRITE_SIZE_FACTOR = 2;
/** Backing size of one sprite em in CSS pixels; the largest text or image particle. */
const SPRITE_EM = 26;
/** Room for glyphs that overflow their em box. */
const TEXT_LINE_HEIGHT = 1.5;

interface Sprite {
  canvas: HTMLCanvasElement;
  /** Drawn size relative to the particle size. */
  width: number;
  height: number;
}

type ImageSource = Exclude<Extract<ConfettiShape, { image: unknown }>['image'], string>;

/** How much larger than a paper piece the particles of this shape are. */
export function shapeSizeFactor(shape: ConfettiShape | undefined): number {
  return typeof shape === 'object' ? SPRITE_SIZE_FACTOR : 1;
}

/** Text width in ems, with room for glyph overflow. */
function measureTextWidth(ctx: CanvasRenderingContext2D, text: string): number {
  ctx.save();
  ctx.font = '100px sans-serif';
  const width = ctx.measureText(text).width / 100 + TEXT_LINE_HEIGHT - 1;
  ctx.restore();
  return width;
}

/** Farthest a shape reaches from its center at any rotation, relative to the particle size. */
export function shapeMarginFactor(
  ctx: CanvasRenderingContext2D,
  shape: ConfettiShape | undefined,
): number {
  return typeof shape === 'object' && 'text' in shape
    ? Math.max(1, Math.hypot(measureTextWidth(ctx, shape.text), TEXT_LINE_HEIGHT) / 2)
    : 1;
}

function createSprite(
  width: number,
  height: number,
  dpr: number,
  paint: (ctx: CanvasRenderingContext2D, em: number, canvas: HTMLCanvasElement) => void,
): Sprite | null {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return null;
  }

  const em = SPRITE_EM * dpr;
  canvas.width = Math.max(1, Math.ceil(width * em));
  canvas.height = Math.max(1, Math.ceil(height * em));
  paint(ctx, em, canvas);
  return { canvas, width, height };
}

function createTextSprite(
  measureCtx: CanvasRenderingContext2D,
  text: string,
  color: string,
  dpr: number,
): Sprite | null {
  const width = measureTextWidth(measureCtx, text);
  return createSprite(width, TEXT_LINE_HEIGHT, dpr, (ctx, em, canvas) => {
    ctx.font = `${em}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  });
}

function createImageSprite(image: ImageSource, dpr: number): Sprite | null {
  const width = 'naturalWidth' in image ? image.naturalWidth : image.width;
  const height = 'naturalHeight' in image ? image.naturalHeight : image.height;
  if (!(width > 0 && height > 0)) {
    return null;
  }

  const longest = Math.max(width, height);
  return createSprite(width / longest, height / longest, dpr, (ctx, _em, canvas) => {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  });
}

function loadImage(url: string): HTMLImageElement {
  const image = document.createElement('img');
  image.src = url;
  return image;
}

function drawStar(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const radius = size * (i % 2 === 0 ? STAR_OUTER_RADIUS : STAR_INNER_RADIUS);
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
}

/**
 * Returns a function that draws one particle at the context origin. Text and images are
 * rasterized once per color and pixel ratio, then reused.
 */
export function createShapeRenderer(
  ctx: CanvasRenderingContext2D,
  shapes: readonly ConfettiShape[],
  drawShape: DrawShape | undefined,
): (particle: Readonly<Particle>, dpr: number) => void {
  if (drawShape !== undefined) {
    // One reused view, so custom drawing doesn't allocate per particle
    const view: { -readonly [K in keyof ShapeParticle]: ShapeParticle[K] } = {
      id: 0,
      color: '',
      size: 0,
      shapeIndex: 0,
      progress: 0,
    };

    return (particle) => {
      view.id = particle.id;
      view.color = particle.color;
      view.size = particle.size;
      view.shapeIndex = particle.shapeIndex;
      view.progress = Math.min(1, particle.age / particle.lifetime);
      drawShape(ctx, view);
    };
  }

  const images = shapes.map((shape) => {
    if (typeof shape !== 'object' || !('image' in shape)) {
      return undefined;
    }
    return typeof shape.image === 'string' ? loadImage(shape.image) : shape.image;
  });
  /** One map per shape, keyed by color; images use a single empty key. */
  const sprites = shapes.map(() => new Map<string, Sprite | null>());
  let spriteDpr = 0;

  const drawRect = (size: number): void => {
    const height = size * RECT_ASPECT_RATIO;
    ctx.fillRect(-size * 0.5, -height * 0.5, size, height);
  };

  const drawSprite = (sprite: Sprite | null, size: number): void => {
    if (sprite === null) {
      drawRect(size / SPRITE_SIZE_FACTOR);
      return;
    }

    const width = sprite.width * size;
    const height = sprite.height * size;
    ctx.drawImage(sprite.canvas, -width * 0.5, -height * 0.5, width, height);
  };

  return (particle, dpr) => {
    if (dpr !== spriteDpr) {
      for (const cache of sprites) {
        cache.clear();
      }
      spriteDpr = dpr;
    }

    const { size, color, shapeIndex } = particle;
    const shape = shapes[shapeIndex];

    if (shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, size * CIRCLE_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    } else if (shape === 'strip') {
      const length = size * STRIP_LENGTH;
      const thickness = size * STRIP_THICKNESS;
      ctx.fillRect(-length * 0.5, -thickness * 0.5, length, thickness);
    } else if (shape === 'star') {
      drawStar(ctx, size);
    } else if (typeof shape === 'object' && 'text' in shape) {
      let sprite = sprites[shapeIndex]?.get(color);
      if (sprite === undefined) {
        sprite = createTextSprite(ctx, shape.text, color, dpr);
        sprites[shapeIndex]?.set(color, sprite);
      }
      drawSprite(sprite, size);
    } else if (typeof shape === 'object') {
      const image = images[shapeIndex];
      // Nothing to draw until the image loads; a failed one is `complete` with no size
      if (image !== undefined && !('complete' in image && !image.complete)) {
        let sprite = sprites[shapeIndex]?.get('');
        if (sprite === undefined) {
          sprite = createImageSprite(image, dpr);
          sprites[shapeIndex]?.set('', sprite);
        }
        drawSprite(sprite, size);
      }
    } else {
      drawRect(size);
    }
  };
}
