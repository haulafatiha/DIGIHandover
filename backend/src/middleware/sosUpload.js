const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const sharp = require('sharp');

const SOS_UPLOAD_DIR = path.resolve(__dirname, '../../private_uploads/sos');
const MAX_SOS_ATTACHMENTS = 3;
const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 MB sebelum kompresi
const MAX_COMPRESSED_BYTES = 5 * 1024 * 1024; // 5 MB setelah kompresi
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Memeriksa magic bytes (binary signature) untuk JPEG, PNG, dan WebP.
 * Tidak mempercayai MIME type atau ekstensi dari klien.
 * @param {Buffer} buffer
 * @returns {'jpeg'|'png'|'webp'|null}
 */
function detectImageSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  return null;
}

const sosMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RAW_FILE_BYTES,
    files: MAX_SOS_ATTACHMENTS
  },
  fileFilter: (req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (!ALLOWED_MIME_TYPES.includes(mime)) {
      const err = new Error('Format foto tidak didukung. Hanya JPEG, PNG, dan WebP yang diizinkan.');
      err.statusCode = 400;
      return cb(err, false);
    }
    return cb(null, true);
  }
});

const parseSosMultipart = (req, res, next) => {
  sosMulter.array('photos', MAX_SOS_ATTACHMENTS)(req, res, (err) => {
    if (!err) return next();

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Ukuran setiap foto maksimal 10 MB sebelum kompresi.' });
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return res.status(400).json({ error: `Maksimal ${MAX_SOS_ATTACHMENTS} foto dalam satu unggahan (field: photos).` });
      }
      return res.status(400).json({ error: 'Gagal memproses unggahan foto.' });
    }

    return res.status(err.statusCode || 400).json({
      error: err.message || 'File foto tidak valid.'
    });
  });
};

/**
 * Memvalidasi magic bytes + Sharp dan mengonversi seluruh foto ke buffer WebP (full + thumb)
 * di memori sebelum menyentuh disk.
 * @param {Array} files
 */
async function processSosImages(files) {
  if (!Array.isArray(files) || files.length === 0) {
    const err = new Error('Minimal 1 foto wajib dilampirkan.');
    err.statusCode = 400;
    throw err;
  }

  if (files.length > MAX_SOS_ATTACHMENTS) {
    const err = new Error(`Maksimal ${MAX_SOS_ATTACHMENTS} foto per laporan SOS.`);
    err.statusCode = 400;
    throw err;
  }

  const processed = [];

  for (const file of files) {
    const sig = detectImageSignature(file.buffer);
    if (!sig) {
      const err = new Error('Signature file gambar tidak valid atau file bukan JPEG/PNG/WebP asli.');
      err.statusCode = 400;
      throw err;
    }

    let fullBuffer;
    let thumbBuffer;
    try {
      [fullBuffer, thumbBuffer] = await Promise.all([
        sharp(file.buffer)
          .rotate()
          .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 })
          .toBuffer(),
        sharp(file.buffer)
          .rotate()
          .resize(300, 300, { fit: 'cover' })
          .webp({ quality: 80 })
          .toBuffer()
      ]);
    } catch (_) {
      const err = new Error('File gambar rusak atau gagal diproses.');
      err.statusCode = 400;
      throw err;
    }

    if (fullBuffer.length > MAX_COMPRESSED_BYTES || thumbBuffer.length > MAX_COMPRESSED_BYTES) {
      const err = new Error('Ukuran foto setelah kompresi melebihi batas maksimal 5 MB.');
      err.statusCode = 400;
      throw err;
    }

    const randomId = crypto.randomUUID();
    processed.push({
      fileKey: `${randomId}-full.webp`,
      thumbKey: `${randomId}-thumb.webp`,
      fullBuffer,
      thumbBuffer,
      sizeBytes: fullBuffer.length,
      mimeType: 'image/webp'
    });
  }

  return processed;
}

function resolveSafeSosFilePath(key) {
  const safeName = path.basename(String(key || ''));
  if (!safeName || safeName === '.' || safeName === '..') {
    return null;
  }
  const resolved = path.resolve(SOS_UPLOAD_DIR, safeName);
  if (!resolved.startsWith(SOS_UPLOAD_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

async function cleanupSosFiles(filePaths) {
  if (!Array.isArray(filePaths) || filePaths.length === 0) return;
  await Promise.all(
    filePaths.map(async (p) => {
      try {
        if (p && p.startsWith(SOS_UPLOAD_DIR + path.sep)) {
          await fs.promises.unlink(p);
        }
      } catch (_) {
        // Abaikan jika file sudah tidak ada
      }
    })
  );
}

async function writeSosFilesToDisk(processedItems) {
  await fs.promises.mkdir(SOS_UPLOAD_DIR, { recursive: true });
  const writtenPaths = [];

  try {
    for (const item of processedItems) {
      const fullPath = resolveSafeSosFilePath(item.fileKey);
      const thumbPath = resolveSafeSosFilePath(item.thumbKey);
      if (!fullPath || !thumbPath) {
        throw new Error('Gagal menyusun lokasi penyimpanan privat.');
      }

      await fs.promises.writeFile(fullPath, item.fullBuffer);
      writtenPaths.push(fullPath);

      await fs.promises.writeFile(thumbPath, item.thumbBuffer);
      writtenPaths.push(thumbPath);
    }
    return writtenPaths;
  } catch (err) {
    await cleanupSosFiles(writtenPaths);
    throw err;
  }
}

module.exports = {
  SOS_UPLOAD_DIR,
  MAX_SOS_ATTACHMENTS,
  MAX_RAW_FILE_BYTES,
  MAX_COMPRESSED_BYTES,
  ALLOWED_MIME_TYPES,
  detectImageSignature,
  parseSosMultipart,
  processSosImages,
  writeSosFilesToDisk,
  cleanupSosFiles,
  resolveSafeSosFilePath
};
