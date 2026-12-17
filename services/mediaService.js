const sharp = require('sharp');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const UPLOADS_DIR = path.resolve(__dirname, '../uploads');

function escapeXml(str) {
  return String(str).replace(/[&<>'"]/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&apos;',
    '"': '&quot;'
  }[ch]));
}

function createWatermarkSvg(text, maxWidth, maxHeight) {
  const safeText = escapeXml(text);
  const svgWidth = Math.min(maxWidth, 400);
  const svgHeight = 48;
  const svg = `<svg width="${svgWidth}" height="${svgHeight}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${svgWidth}" height="${svgHeight}" rx="6" fill="rgba(0,0,0,0.45)" />
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle"
          font-family="Arial, sans-serif" font-size="18" fill="rgba(255,255,255,0.9)">
      ${safeText}
    </text>
  </svg>`;
  return Buffer.from(svg);
}

async function processImage(buffer, options = {}) {
  const id = crypto.randomUUID();
  const watermarkText = options.watermarkText || '';
  const quality = Math.max(30, Math.min(95, options.quality || 80));

  let meta;
  try {
    meta = await sharp(buffer).rotate().metadata();
  } catch (err) {
    throw new Error('Изображение повреждено или не может быть декодировано');
  }

  const originalWidth = meta.width;
  const originalHeight = meta.height;
  const originalSize = buffer.length;

  const thumbPath = path.join(UPLOADS_DIR, `${id}-thumb.webp`);
  const fullPath = path.join(UPLOADS_DIR, `${id}-full.webp`);

  await sharp(buffer)
    .rotate()
    .resize(300, 300, { fit: 'cover' })
    .webp({ quality: 75 })
    .toFile(thumbPath);

  let pipeline = sharp(buffer).rotate().resize(1200, null, { withoutEnlargement: true });

  if (watermarkText.trim()) {
    const safeText = watermarkText.slice(0, 30);
    const svgBuf = createWatermarkSvg(safeText, meta.width, meta.height);
    pipeline = pipeline.composite([{ input: svgBuf, gravity: 'southeast' }]);
  }

  await pipeline.webp({ quality }).toFile(fullPath);

  const fullStat = await fs.promises.stat(fullPath);
  const thumbStat = await fs.promises.stat(thumbPath);
  const finalSize = fullStat.size;
  const compressionPercent = ((1 - finalSize / originalSize) * 100).toFixed(1);

  const finalMeta = await sharp(fullPath).metadata();

  return {
    id,
    originalFormat: options.originalFormat,
    originalSize,
    finalSize,
    compressionPercent,
    width: finalMeta.width,
    height: finalMeta.height,
    thumbUrl: `/uploads/${id}-thumb.webp`,
    fullUrl: `/uploads/${id}-full.webp`
  };
}

module.exports = { processImage, UPLOADS_DIR };