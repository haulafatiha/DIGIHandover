const sharp = require('sharp');
const path = require('path');
const {
  SOS_UPLOAD_DIR,
  MAX_COMPRESSED_BYTES,
  detectImageSignature,
  processSosImages,
  resolveSafeSosFilePath
} = require('../src/middleware/sosUpload');

describe('SOS Upload Middleware & Security Pure Unit Tests', () => {
  test('detectImageSignature mengenali JPEG, PNG, WebP asli dan menolak file palsu/SVG/GIF', async () => {
    const jpegBuf = await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 255, g: 0, b: 0 } } }).jpeg().toBuffer();
    const pngBuf = await sharp({ create: { width: 20, height: 20, channels: 4, background: { r: 0, g: 255, b: 0, alpha: 1 } } }).png().toBuffer();
    const webpBuf = await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 0, g: 0, b: 255 } } }).webp().toBuffer();

    expect(detectImageSignature(jpegBuf)).toBe('jpeg');
    expect(detectImageSignature(pngBuf)).toBe('png');
    expect(detectImageSignature(webpBuf)).toBe('webp');

    expect(detectImageSignature(Buffer.from('<svg></svg>'))).toBeNull();
    expect(detectImageSignature(Buffer.from('GIF89a......'))).toBeNull();
    expect(detectImageSignature(Buffer.from('<?php echo "hack"; ?>'))).toBeNull();
  });

  test('processSosImages mengonversi JPEG/PNG/WebP ke full & thumb WebP dengan nama UUID acak', async () => {
    const jpegBuf = await sharp({ create: { width: 40, height: 40, channels: 3, background: { r: 200, g: 50, b: 50 } } }).jpeg().toBuffer();
    const items = await processSosImages([{ buffer: jpegBuf, originalname: '../../evil.jpg' }]);

    expect(items).toHaveLength(1);
    expect(items[0].mimeType).toBe('image/webp');
    expect(items[0].fileKey).toMatch(/^[0-9a-f-]{36}-full\.webp$/);
    expect(items[0].thumbKey).toMatch(/^[0-9a-f-]{36}-thumb\.webp$/);
    expect(items[0].fileKey).not.toContain('evil');
    expect(items[0].sizeBytes).toBeLessThanOrEqual(MAX_COMPRESSED_BYTES);
  });

  test('processSosImages menolak file rusak dan file palsu', async () => {
    await expect(
      processSosImages([{ buffer: Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88]) }])
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      processSosImages([{ buffer: Buffer.from('not-an-image-at-all-123456') }])
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('resolveSafeSosFilePath mencegah path traversal', () => {
    expect(resolveSafeSosFilePath('../../../etc/passwd')).toBe(
      path.resolve(SOS_UPLOAD_DIR, 'passwd')
    );
    expect(resolveSafeSosFilePath('')).toBeNull();
    expect(resolveSafeSosFilePath('..')).toBeNull();
  });
});
