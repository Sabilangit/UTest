import sharp from 'sharp';

export interface CompressedImage {
  buf: Buffer;
  mimeType: string;
}

const MAX_IMAGE_WIDTH_PX = 1440;
const WEBP_QUALITY = 76;
const WEBP_ALPHA_QUALITY = 90;
const WEBP_PASSTHROUGH_BYTES = 200 * 1024;

/**
 * Compresses uploaded/imported prototype screen images into WebP while preserving
 * alpha transparency and logical aspect ratio. Falls back to the original buffer
 * if conversion fails or does not save bytes.
 */
export async function compressScreenImage(
  buf: Buffer,
  mimeType: string,
): Promise<CompressedImage> {
  if (!buf || buf.length === 0) {
    return { buf, mimeType: mimeType || 'image/png' };
  }

  const normalizedMime = (mimeType || 'image/png').split(';')[0].trim().toLowerCase();
  if (normalizedMime === 'image/webp' && buf.length <= WEBP_PASSTHROUGH_BYTES) {
    return { buf, mimeType: 'image/webp' };
  }

  try {
    const meta = await sharp(buf, { failOn: 'none' }).metadata();
    const needsResize = (meta.width ?? 0) > MAX_IMAGE_WIDTH_PX;

    if (normalizedMime === 'image/webp' && !needsResize) {
      return { buf, mimeType: 'image/webp' };
    }

    let pipeline = sharp(buf, { failOn: 'none' }).rotate();
    if (needsResize) {
      pipeline = pipeline.resize({ width: MAX_IMAGE_WIDTH_PX, withoutEnlargement: true });
    }

    const webp = await pipeline
      .webp({
        quality: WEBP_QUALITY,
        alphaQuality: WEBP_ALPHA_QUALITY,
        effort: 4,
      })
      .toBuffer();

    if (webp.length > 0 && webp.length < buf.length) {
      return { buf: webp, mimeType: 'image/webp' };
    }
    return { buf, mimeType: normalizedMime };
  } catch {
    return { buf, mimeType: normalizedMime };
  }
}
