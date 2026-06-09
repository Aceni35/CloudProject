// The actual "digital content manipulation" — all image transforms run here
// with sharp (libvips). This is the CPU work that the container on EC2 does.
import sharp from 'sharp';

function clampNum(v, min, max, dflt) {
  const n = Number(v);
  if (Number.isNaN(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

function applyFormat(pipeline, fmt) {
  switch ((fmt || '').toLowerCase()) {
    case 'jpeg':
    case 'jpg':
      return { pipeline: pipeline.jpeg({ quality: 85 }), contentType: 'image/jpeg', ext: 'jpg' };
    case 'png':
      return { pipeline: pipeline.png(), contentType: 'image/png', ext: 'png' };
    case 'webp':
      return { pipeline: pipeline.webp({ quality: 85 }), contentType: 'image/webp', ext: 'webp' };
    case 'avif':
      return { pipeline: pipeline.avif({ quality: 50 }), contentType: 'image/avif', ext: 'avif' };
    default:
      return null;
  }
}

// Build a full-canvas SVG with the watermark text anchored bottom-right.
function watermarkSvg(text, width, height) {
  const fontSize = Math.max(14, Math.round(width * 0.045));
  const pad = Math.round(fontSize * 0.6);
  const safe = String(text).replace(/[<>&]/g, '').slice(0, 80);
  return Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
       <text x="${width - pad}" y="${height - pad}" text-anchor="end"
             font-family="DejaVu Sans, sans-serif" font-size="${fontSize}" font-weight="bold"
             fill="#ffffff" fill-opacity="0.9"
             stroke="#000000" stroke-opacity="0.35" stroke-width="1">${safe}</text>
     </svg>`
  );
}

/**
 * Apply a chain of operations to an image buffer.
 * @param {Buffer} input raw image bytes
 * @param {object} ops e.g. { resize:{width,height,fit}, rotate, grayscale, blur, flip, flop, watermark, format }
 * @returns {{buffer:Buffer, contentType:string, ext:string}}
 */
export async function processImage(input, ops = {}) {
  const meta = await sharp(input).metadata();
  let pipeline = sharp(input, { failOn: 'none' });

  if (ops.rotate) pipeline = pipeline.rotate(clampNum(ops.rotate, -360, 360, 0));
  if (ops.flip) pipeline = pipeline.flip();
  if (ops.flop) pipeline = pipeline.flop();

  if (ops.resize && (ops.resize.width || ops.resize.height)) {
    pipeline = pipeline.resize({
      width: ops.resize.width ? clampNum(ops.resize.width, 1, 10000, undefined) : undefined,
      height: ops.resize.height ? clampNum(ops.resize.height, 1, 10000, undefined) : undefined,
      fit: ['cover', 'contain', 'fill', 'inside', 'outside'].includes(ops.resize.fit)
        ? ops.resize.fit
        : 'inside',
    });
  }

  if (ops.grayscale) pipeline = pipeline.grayscale();
  if (ops.blur) pipeline = pipeline.blur(clampNum(ops.blur, 0.3, 100, 3));

  // Watermark needs the post-transform dimensions, so materialize first.
  if (ops.watermark) {
    const pre = await pipeline.png().toBuffer({ resolveWithObject: true });
    pipeline = sharp(pre.data).composite([
      { input: watermarkSvg(ops.watermark, pre.info.width, pre.info.height), gravity: 'northwest' },
    ]);
  }

  const targetFmt = ops.format || meta.format || 'jpeg';
  const formatted = applyFormat(pipeline, targetFmt) || applyFormat(pipeline, 'jpeg');
  const buffer = await formatted.pipeline.toBuffer();
  return { buffer, contentType: formatted.contentType, ext: formatted.ext };
}
