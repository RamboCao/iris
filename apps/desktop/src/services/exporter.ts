import { IrisWebGLRenderer, type IrisRecipe } from '@iris/color-engine';
import type { PhotoItem } from '../types/app';

export type ExportFormat = 'jpeg' | 'png' | 'tiff16';
export type ExportColorSpace = 'srgb' | 'display-p3';

export interface ExportOptions {
  format: ExportFormat;
  quality: number; // 0.8 .. 1.0 for jpeg
  colorSpace: ExportColorSpace;
  maxLongEdge: 0 | 4096 | 2048; // 0 = original
  exifWatermark: boolean;
  stripGps: boolean;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`加载图片失败: ${src}`));
    img.src = src;
  });
}

/**
 * Renders a photo with its full IrisRecipe through the exact shared WebGL2 shader pipeline
 * onto a 2D canvas, optionally compositing a minimalist gallery EXIF white-border frame.
 */
export async function renderPhotoForExport(
  photo: PhotoItem,
  options: ExportOptions,
  overrideRecipe?: IrisRecipe,
): Promise<HTMLCanvasElement> {
  const img = await loadImageElement(photo.src);
  const srcW = img.naturalWidth || 1;
  const srcH = img.naturalHeight || 1;

  const scale =
    options.maxLongEdge > 0
      ? Math.min(1, options.maxLongEdge / Math.max(srcW, srcH))
      : 1;
  const outW = Math.max(2, Math.round(srcW * scale));
  const outH = Math.max(2, Math.round(srcH * scale));

  const glCanvas = document.createElement('canvas');
  glCanvas.width = outW;
  glCanvas.height = outH;

  const renderer = new IrisWebGLRenderer(glCanvas);
  try {
    renderer.setImage(img);
    renderer.render(overrideRecipe ?? photo.recipe, {
      showOriginal: false,
      heatmapMaskIndex: -1,
    });
  } finally {
    renderer.dispose();
  }

  // Copy to 2D canvas with target colorSpace (and optional EXIF white-border frame)
  if (!options.exifWatermark) {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const ctx =
      outCanvas.getContext('2d', { colorSpace: options.colorSpace }) ??
      outCanvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas 上下文不可用');
    ctx.drawImage(glCanvas, 0, 0, outW, outH);
    return outCanvas;
  }

  return composeExifWhiteFrame(glCanvas, photo, options.colorSpace);
}

/** Minimalist gallery-style EXIF white border frame (toggleable, off by default) */
export function composeExifWhiteFrame(
  photoCanvas: HTMLCanvasElement,
  photo: Pick<PhotoItem, 'camera' | 'lens' | 'settings' | 'name'>,
  colorSpace: ExportColorSpace = 'srgb',
): HTMLCanvasElement {
  const w = photoCanvas.width;
  const h = photoCanvas.height;
  const sidePad = Math.max(20, Math.round(Math.min(w, h) * 0.036));
  const bottomBar = Math.max(64, Math.round(Math.min(w, h) * 0.115));

  const framed = document.createElement('canvas');
  framed.width = w + sidePad * 2;
  framed.height = h + sidePad + bottomBar;

  const ctx =
    framed.getContext('2d', { colorSpace }) ?? framed.getContext('2d');
  if (!ctx) throw new Error('2D canvas 上下文不可用');

  // Pure gallery warm-neutral paper white
  ctx.fillStyle = '#FAFAFA';
  ctx.fillRect(0, 0, framed.width, framed.height);

  // Subtle hairline around image
  ctx.drawImage(photoCanvas, sidePad, sidePad, w, h);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.06)';
  ctx.lineWidth = Math.max(1, Math.round(sidePad * 0.03));
  ctx.strokeRect(sidePad, sidePad, w, h);

  // Typography in bottom bar
  const centerY = sidePad + h + bottomBar * 0.5;
  const titleSize = Math.max(12, Math.round(bottomBar * 0.24));
  const subSize = Math.max(10, Math.round(bottomBar * 0.175));

  ctx.textBaseline = 'middle';

  // Left: Camera + Lens
  ctx.textAlign = 'left';
  ctx.fillStyle = '#18181B';
  ctx.font = `600 ${titleSize}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", sans-serif`;
  ctx.fillText(photo.camera || 'IRIS DARKROOM', sidePad, centerY - subSize * 0.62);

  ctx.fillStyle = '#71717A';
  ctx.font = `400 ${subSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif`;
  ctx.fillText(photo.lens || photo.name, sidePad, centerY + titleSize * 0.58);

  // Right: Exposure settings + subtle Iris mark
  ctx.textAlign = 'right';
  ctx.fillStyle = '#27272A';
  ctx.font = `500 ${Math.round(titleSize * 0.88)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(photo.settings || '', framed.width - sidePad, centerY - subSize * 0.58);

  ctx.fillStyle = '#A1A1AA';
  ctx.font = `500 ${Math.round(subSize * 0.92)}px -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.fillText(
    `IRIS · ${colorSpace === 'display-p3' ? 'DISPLAY P3' : 'sRGB'}`,
    framed.width - sidePad,
    centerY + titleSize * 0.58,
  );

  return framed;
}

/**
 * Pure TypeScript uncompressed 16-bit-per-channel RGB TIFF encoder (little-endian).
 * Produces standard 48-bit TIFF files readable by macOS Preview, Photoshop, and Lightroom.
 */
export function encode16BitTiff(rgba8: Uint8ClampedArray, width: number, height: number): Blob {
  const pixelCount = width * height;
  const stripByteCount = pixelCount * 3 * 2;
  const numEntries = 11;
  const headerSize = 8;
  const ifdOffset = headerSize;
  const ifdSize = 2 + numEntries * 12 + 4;
  const bpsOffset = ifdOffset + ifdSize; // 3 x uint16 (6 bytes)
  const xResOffset = bpsOffset + 6; // 2 x uint32 (8 bytes)
  const yResOffset = xResOffset + 8; // 2 x uint32 (8 bytes)
  const pixelDataOffset = yResOffset + 8;

  const totalSize = pixelDataOffset + stripByteCount;
  const buffer = new ArrayBuffer(totalSize);
  const view = new DataView(buffer);

  // TIFF Little-Endian Header ("II", magic 42, first IFD offset)
  view.setUint8(0, 0x49);
  view.setUint8(1, 0x49);
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdOffset, true);

  let pos = ifdOffset;
  view.setUint16(pos, numEntries, true);
  pos += 2;

  const writeTag = (tag: number, type: number, count: number, valueOrOffset: number) => {
    view.setUint16(pos, tag, true);
    view.setUint16(pos + 2, type, true);
    view.setUint32(pos + 4, count, true);
    if (type === 3 && count === 1) {
      view.setUint16(pos + 8, valueOrOffset, true);
      view.setUint16(pos + 10, 0, true);
    } else {
      view.setUint32(pos + 8, valueOrOffset, true);
    }
    pos += 12;
  };

  // Tags MUST be sorted in ascending tag ID order per TIFF 6.0 spec
  writeTag(256, 4, 1, width); // ImageWidth
  writeTag(257, 4, 1, height); // ImageLength
  writeTag(258, 3, 3, bpsOffset); // BitsPerSample -> [16, 16, 16]
  writeTag(259, 3, 1, 1); // Compression = None
  writeTag(262, 3, 1, 2); // PhotometricInterpretation = RGB
  writeTag(273, 4, 1, pixelDataOffset); // StripOffsets
  writeTag(277, 3, 1, 3); // SamplesPerPixel = 3
  writeTag(278, 4, 1, height); // RowsPerStrip
  writeTag(279, 4, 1, stripByteCount); // StripByteCounts
  writeTag(282, 5, 1, xResOffset); // XResolution (300 dpi)
  writeTag(283, 5, 1, yResOffset); // YResolution (300 dpi)

  view.setUint32(pos, 0, true); // Next IFD = 0

  // BitsPerSample [16, 16, 16]
  view.setUint16(bpsOffset, 16, true);
  view.setUint16(bpsOffset + 2, 16, true);
  view.setUint16(bpsOffset + 4, 16, true);

  // XResolution & YResolution = 300/1
  view.setUint32(xResOffset, 300, true);
  view.setUint32(xResOffset + 4, 1, true);
  view.setUint32(yResOffset, 300, true);
  view.setUint32(yResOffset + 4, 1, true);

  // Expand 8-bit RGB channels cleanly to 16-bit (v * 257 = 0..65535)
  const u16 = new Uint16Array(buffer, pixelDataOffset, pixelCount * 3);
  for (let i = 0, j = 0; i < rgba8.length; i += 4, j += 3) {
    u16[j] = rgba8[i] * 257;
    u16[j + 1] = rgba8[i + 1] * 257;
    u16[j + 2] = rgba8[i + 2] * 257;
  }

  return new Blob([buffer], { type: 'image/tiff' });
}

export async function exportPhotoToBlob(
  photo: PhotoItem,
  options: ExportOptions,
): Promise<{ blob: Blob; filename: string; width: number; height: number }> {
  const canvas = await renderPhotoForExport(photo, options);
  const baseName = photo.name.replace(/\.[^.]+$/, '');
  const suffix = options.exifWatermark ? '_iris_frame' : '_iris';

  if (options.format === 'tiff16') {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法读取导图像素数据');
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const blob = encode16BitTiff(imgData.data, canvas.width, canvas.height);
    return { blob, filename: `${baseName}${suffix}.tif`, width: canvas.width, height: canvas.height };
  }

  const mime = options.format === 'png' ? 'image/png' : 'image/jpeg';
  const ext = options.format === 'png' ? 'png' : 'jpg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('导出图片编码失败'))),
      mime,
      options.format === 'jpeg' ? options.quality : undefined,
    );
  });

  return {
    blob,
    filename: `${baseName}${suffix}.${ext}`,
    width: canvas.width,
    height: canvas.height,
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
