const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const sharp = require('sharp');
const { detectImageSignature } = require('./sosUpload');

const EVIDENCE_UPLOAD_DIR = path.resolve(__dirname, '../../private_uploads/evidences');
const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_COMPRESSED_BYTES = 8 * 1024 * 1024; // 8 MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const evidenceMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RAW_FILE_BYTES,
    files: 1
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

const parseEvidenceMultipart = (req, res, next) => {
  evidenceMulter.single('photo')(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Ukuran foto maksimal 15 MB sebelum optimasi.' });
      }
      return res.status(400).json({ error: `Gagal memproses unggahan bukti foto: ${err.message}` });
    }
    return res.status(err.statusCode || 400).json({ error: err.message || 'File bukti foto tidak valid.' });
  });
};

/**
 * Hitung SHA-256 hex digest dari buffer gambar asli.
 * Digunakan untuk membuktikan integritas file asli dan deteksi duplikasi persis.
 */
function computeSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Hitung 64-bit Perceptual dHash (Difference Hash) dalam format hex 16-karakter.
 * Mengubah gambar menjadi 9x8 grayscale lalu membandingkan piksel horizontal bersebelahan.
 */
async function computePerceptualHash(buffer) {
  try {
    const { data } = await sharp(buffer)
      .rotate()
      .resize(9, 8, { fit: 'fill' })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    let bits = '';
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const left = data[row * 9 + col];
        const right = data[row * 9 + col + 1];
        bits += left > right ? '1' : '0';
      }
    }

    let hex = '';
    for (let i = 0; i < 64; i += 4) {
      hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
    return hex;
  } catch (_) {
    return null;
  }
}

/**
 * Hitung Hamming Distance antara dua perceptual hash hex 16-karakter (0..64).
 */
function computeHammingDistance(hashA, hashB) {
  if (!hashA || !hashB || hashA.length !== hashB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hashA.length; i++) {
    const xor = parseInt(hashA[i], 16) ^ parseInt(hashB[i], 16);
    for (let b = 0; b < 4; b++) {
      if ((xor >> b) & 1) dist++;
    }
  }
  return dist;
}

/**
 * Validasi binary magic bytes, ukur dimensi & integritas gambar, buat preview & thumb
 * secara terpisah tanpa menimpa file asli, serta hitung SHA-256 + dHash.
 */
async function processEvidenceImage(file) {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    const err = new Error('File foto bukti wajib diunggah (field: photo).');
    err.statusCode = 400;
    throw err;
  }

  const detectedSig = detectImageSignature(file.buffer);
  if (!detectedSig) {
    const err = new Error('Signature binary gambar tidak valid. Hanya JPEG, PNG, atau WebP asli yang diterima.');
    err.statusCode = 400;
    throw err;
  }

  const sha256Hash = computeSha256(file.buffer);

  let metadata;
  let previewBuffer;
  let thumbBuffer;
  let perceptualHash;

  try {
    metadata = await sharp(file.buffer).metadata();
    [previewBuffer, thumbBuffer, perceptualHash] = await Promise.all([
      sharp(file.buffer)
        .rotate()
        .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer(),
      sharp(file.buffer)
        .rotate()
        .resize(320, 320, { fit: 'cover' })
        .webp({ quality: 80 })
        .toBuffer(),
      computePerceptualHash(file.buffer)
    ]);
  } catch (_) {
    const err = new Error('File gambar rusak atau gagal dibaca oleh Sharp image processor.');
    err.statusCode = 400;
    throw err;
  }

  if (previewBuffer.length > MAX_COMPRESSED_BYTES) {
    const err = new Error('Ukuran preview hasil kompresi melebihi batas maksimal 8 MB.');
    err.statusCode = 400;
    throw err;
  }

  const ext = detectedSig === 'jpeg' ? 'jpg' : detectedSig;
  const origMime = `image/${detectedSig}`;
  const randomId = crypto.randomUUID();

  return {
    originalFileKey: `${randomId}-orig.${ext}`,
    previewFileKey: `${randomId}-prev.webp`,
    thumbFileKey: `${randomId}-thumb.webp`,
    originalBuffer: file.buffer,
    previewBuffer,
    thumbBuffer,
    originalMimeType: origMime,
    mimeType: 'image/webp',
    originalSizeBytes: file.buffer.length,
    width: metadata?.width || null,
    height: metadata?.height || null,
    sha256Hash,
    perceptualHash
  };
}

function resolveSafeEvidencePath(fileKey) {
  const safeName = path.basename(String(fileKey || ''));
  if (!safeName || safeName === '.' || safeName === '..') {
    return null;
  }
  const resolved = path.resolve(EVIDENCE_UPLOAD_DIR, safeName);
  if (!resolved.startsWith(EVIDENCE_UPLOAD_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

async function writeEvidenceFilesToDisk(processed) {
  await fs.promises.mkdir(EVIDENCE_UPLOAD_DIR, { recursive: true });
  const written = [];
  try {
    const origPath = resolveSafeEvidencePath(processed.originalFileKey);
    const prevPath = resolveSafeEvidencePath(processed.previewFileKey);
    const thumbPath = resolveSafeEvidencePath(processed.thumbFileKey);

    if (!origPath || !prevPath || !thumbPath) {
      throw new Error('Path penyimpanan bukti foto privat tidak valid.');
    }

    await fs.promises.writeFile(origPath, processed.originalBuffer);
    written.push(origPath);

    await fs.promises.writeFile(prevPath, processed.previewBuffer);
    written.push(prevPath);

    await fs.promises.writeFile(thumbPath, processed.thumbBuffer);
    written.push(thumbPath);

    return written;
  } catch (err) {
    await Promise.all(written.map(p => fs.promises.unlink(p).catch(() => {})));
    throw err;
  }
}

module.exports = {
  EVIDENCE_UPLOAD_DIR,
  MAX_RAW_FILE_BYTES,
  MAX_COMPRESSED_BYTES,
  parseEvidenceMultipart,
  computeSha256,
  computePerceptualHash,
  computeHammingDistance,
  processEvidenceImage,
  writeEvidenceFilesToDisk,
  resolveSafeEvidencePath
};
