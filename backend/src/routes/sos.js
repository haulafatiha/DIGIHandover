const express = require('express');
const fs = require('fs');
const router = express.Router();
const prisma = require('../config/prisma');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { createSosSchema, resolveSosSchema } = require('../validators/schemas');
const { sendSosCreatedNotifications, sendSosStatusNotification } = require('../services/notificationService');
const geocodingService = require('../services/geocodingService');
const {
  MAX_SOS_ATTACHMENTS,
  parseSosMultipart,
  processSosImages,
  writeSosFilesToDisk,
  cleanupSosFiles,
  resolveSafeSosFilePath
} = require('../middleware/sosUpload');

const ALLOWED_SOS_STATUSES = ['ACTIVE', 'RESPONDING', 'RESOLVED'];

const ATTACHMENT_PUBLIC_SELECT = {
  id: true,
  sosId: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true
};

const formatAttachment = (att) => ({
  id: att.id,
  sosId: att.sosId,
  mimeType: att.mimeType,
  sizeBytes: att.sizeBytes,
  createdAt: att.createdAt,
  url: `/api/sos/${att.sosId}/attachments/${att.id}/file?variant=full`,
  thumbUrl: `/api/sos/${att.sosId}/attachments/${att.id}/file?variant=thumb`
});

const formatSosWithAttachments = (sos) => {
  if (!sos) return sos;
  return {
    ...sos,
    attachments: Array.isArray(sos.attachments) ? sos.attachments.map(formatAttachment) : []
  };
};

const requireAmtOnly = (req, res, next) => {
  if (!req.user || !['AMT', 'USER'].includes(req.user.role)) {
    return res.status(403).json({
      error: `Akses ditolak: Peran '${req.user?.role || 'UNKNOWN'}' tidak diizinkan mengirim atau mengakses endpoint khusus AMT`
    });
  }
  return next();
};

const normalizeExactName = (name) => {
  if (!name) return '';
  return String(name).trim().replace(/\s+/g, ' ').toLowerCase();
};

const generateSosNo = async () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const datePrefix = `SOS-${year}${month}${day}-`;
  try {
    const count = await prisma.sosAlert.count({
      where: { sosNo: { startsWith: datePrefix } }
    });
    return `${datePrefix}${String(count + 1).padStart(4, '0')}`;
  } catch (_) {
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    return `${datePrefix}${randomSuffix}`;
  }
};

const isHandoverActive = async (handover) => {
  if (!handover || handover.type !== 'mulai') return false;
  const subsequentAkhiri = await prisma.handover.findFirst({
    where: {
      noPolisi: handover.noPolisi,
      type: 'akhiri',
      OR: [
        { timestamp: { gt: handover.timestamp } },
        { timestamp: handover.timestamp, createdAt: { gt: handover.createdAt } }
      ]
    },
    orderBy: [{ timestamp: 'desc' }, { createdAt: 'desc' }]
  });
  return !subsequentAkhiri;
};

/**
 * Mencari handover 'mulai' aktif milik AMT (mendukung AMT 1 dan AMT 2).
 * - Prioritaskan pencocokan via userId dan pastikan belum diakhiri.
 * - Jika belum ditemukan aktif, untuk AMT 2 yang tidak membuat handover, gunakan exact
 *   normalized full-name dan hanya cocokkan jika nama user unik di tabel user.
 */
const findActiveHandoverForAmt = async (user) => {
  if (!user || !user.id) return null;

  const ownLatest = await prisma.handover.findFirst({
    where: { userId: user.id },
    orderBy: [{ timestamp: 'desc' }, { createdAt: 'desc' }]
  });

  if (await isHandoverActive(ownLatest)) {
    return ownLatest;
  }

  const normalizedUserName = normalizeExactName(user.name);
  if (normalizedUserName) {
    const sameNameCount = await prisma.user.count({
      where: {
        name: user.name,
        deletedAt: null
      }
    });

    if (sameNameCount <= 1) {
      const nameCandidates = await prisma.handover.findMany({
        where: {
          type: 'mulai',
          OR: [
            { amt1: user.name },
            { amt2: user.name }
          ]
        },
        orderBy: [{ timestamp: 'desc' }, { createdAt: 'desc' }],
        take: 5
      });

      for (const candidate of nameCandidates) {
        const matchesExact =
          normalizeExactName(candidate.amt1) === normalizedUserName ||
          normalizeExactName(candidate.amt2) === normalizedUserName;
        if (matchesExact && (await isHandoverActive(candidate))) {
          return candidate;
        }
      }
    }
  }

  return null;
};

// 1. POST /api/sos — Kirim SOS (Khusus AMT / USER legacy)
router.post('/', authenticateToken, requireAmtOnly, async (req, res) => {
  try {
    const { error, value } = createSosSchema.validate(req.body || {}, { stripUnknown: true });
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    // Identitas pelapor selalu diambil dari token autentikasi (req.user.id)
    const reporter = await prisma.user.findFirst({
      where: { id: req.user.id, deletedAt: null },
      select: { id: true, username: true, name: true, role: true, jabatan: true }
    });
    if (!reporter) {
      return res.status(403).json({ error: 'Akun pelapor tidak valid atau tidak aktif' });
    }

    // Cari handover aktif (opsional, tidak menghambat pengiriman SOS)
    let activeHandover = null;
    try {
      activeHandover = await findActiveHandoverForAmt(reporter);
    } catch (lookupErr) {
      console.warn('Non-fatal: gagal mencari handover aktif saat SOS:', lookupErr.message);
    }

    let linkedVehicle = null;
    if (activeHandover?.noPolisi) {
      try {
        linkedVehicle = await prisma.vehicle.findUnique({
          where: { noPolisi: activeHandover.noPolisi },
          select: { id: true, noPolisi: true }
        });
      } catch (_) {}
    }

    const normalizedReporterName = normalizeExactName(reporter.name);
    let amtRole = reporter.jabatan || null;
    let partnerName = null;
    if (activeHandover) {
      if (normalizeExactName(activeHandover.amt2) === normalizedReporterName) {
        amtRole = 'AMT_2';
        partnerName = activeHandover.amt1 || null;
      } else if (normalizeExactName(activeHandover.amt1) === normalizedReporterName || activeHandover.userId === reporter.id) {
        amtRole = 'AMT_1';
        partnerName = activeHandover.amt2 || null;
      }
    }

    const hasCoords = value.locationLat !== undefined && value.locationLat !== null &&
      value.locationLng !== undefined && value.locationLng !== null;
    let locationAddress = value.locationAddress || null;
    if (!locationAddress && hasCoords) {
      const cached = geocodingService.getCachedAddress(value.locationLat, value.locationLng);
      if (cached?.address) {
        locationAddress = cached.address;
      }
    }

    const sosNo = await generateSosNo();
    // shift, noPolisi, handoverId, vehicleId, partnerName hanya boleh berasal dari database
    const resolvedShift = activeHandover?.shift || null;

    // Simpan SOS + AuditLog secara atomik sebelum mengirim notifikasi
    const createdSos = await prisma.$transaction(async (tx) => {
      const sos = await tx.sosAlert.create({
        data: {
          sosNo,
          userId: reporter.id,
          handoverId: activeHandover?.id || null,
          vehicleId: linkedVehicle?.id || null,
          noPolisi: activeHandover?.noPolisi || null,
          shift: resolvedShift,
          amtRole,
          partnerName,
          status: 'ACTIVE',
          description: value.description || null,
          locationLat: hasCoords ? Number(value.locationLat) : null,
          locationLng: hasCoords ? Number(value.locationLng) : null,
          locationAddress,
          triggeredAt: new Date()
        },
        include: {
          reporter: { select: { id: true, username: true, name: true, role: true, jabatan: true } },
          handover: { select: { id: true, handoverNo: true, noPolisi: true, shift: true, type: true } },
          vehicle: { select: { id: true, noPolisi: true, brand: true, jenisKendaraan: true } }
        }
      });

      await tx.auditLog.create({
        data: {
          userId: reporter.id,
          action: 'SOS_CREATED',
          actionType: 'SOS',
          actionId: sos.id,
          noPolisi: sos.noPolisi || null,
          details: JSON.stringify({
            sosNo: sos.sosNo,
            reporterUsername: reporter.username,
            handoverId: sos.handoverId,
            shift: sos.shift,
            hasGps: hasCoords
          })
        }
      });

      return sos;
    });

    // Kirim notifikasi in-app + FCM secara terisolasi (gagal FCM tidak menggagalkan SOS)
    try {
      await sendSosCreatedNotifications(createdSos, reporter);
    } catch (notifErr) {
      console.warn('Non-fatal: error sending SOS notifications:', notifErr.message);
    }

    return res.status(201).json({ success: true, sos: createdSos });
  } catch (err) {
    console.error('Error creating SOS:', err);
    return res.status(500).json({ error: 'Gagal menyimpan laporan SOS' });
  }
});

// 2. GET /api/sos/my — Riwayat & Status SOS milik AMT yang login
router.get('/my', authenticateToken, requireAmtOnly, async (req, res) => {
  try {
    const { status } = req.query;
    const where = { userId: req.user.id };

    if (status && status !== 'ALL') {
      const upperStatus = String(status).toUpperCase();
      if (!ALLOWED_SOS_STATUSES.includes(upperStatus)) {
        return res.status(400).json({ error: 'Status filter tidak valid. Gunakan ACTIVE, RESPONDING, atau RESOLVED.' });
      }
      where.status = upperStatus;
    }

    const sosList = await prisma.sosAlert.findMany({
      where,
      include: {
        handover: { select: { id: true, handoverNo: true, noPolisi: true, shift: true } },
        vehicle: { select: { id: true, noPolisi: true, brand: true } },
        acknowledgedBy: { select: { id: true, name: true, role: true } },
        resolvedBy: { select: { id: true, name: true, role: true } },
        attachments: { select: ATTACHMENT_PUBLIC_SELECT, orderBy: { createdAt: 'asc' } }
      },
      orderBy: { triggeredAt: 'desc' }
    });

    return res.json({ success: true, data: sosList.map(formatSosWithAttachments) });
  } catch (err) {
    console.error('Error fetching my SOS:', err);
    return res.status(500).json({ error: 'Gagal mengambil riwayat SOS' });
  }
});

// 3. GET /api/sos/summary — Ringkasan SOS aktif untuk Dashboard Pengawas/Admin/Super Admin
router.get('/summary', authenticateToken, authorizeRole('PENGAWAS', 'ADMIN', 'SUPER_ADMIN'), async (req, res) => {
  try {
    const [active, responding, resolved] = await Promise.all([
      prisma.sosAlert.count({ where: { status: 'ACTIVE' } }),
      prisma.sosAlert.count({ where: { status: 'RESPONDING' } }),
      prisma.sosAlert.count({ where: { status: 'RESOLVED' } })
    ]);

    return res.json({
      success: true,
      summary: {
        active,
        responding,
        resolved,
        openTotal: active + responding
      }
    });
  } catch (err) {
    console.error('Error fetching SOS summary:', err);
    return res.status(500).json({ error: 'Gagal mengambil ringkasan SOS' });
  }
});

// 4. GET /api/sos — Daftar seluruh SOS (Khusus PENGAWAS, ADMIN, SUPER_ADMIN)
router.get('/', authenticateToken, authorizeRole('PENGAWAS', 'ADMIN', 'SUPER_ADMIN'), async (req, res) => {
  try {
    const { status, search } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const skip = (page - 1) * limit;

    const where = {};
    if (status && status !== 'ALL') {
      const upperStatus = String(status).toUpperCase();
      if (!ALLOWED_SOS_STATUSES.includes(upperStatus)) {
        return res.status(400).json({ error: 'Status filter tidak valid. Gunakan ACTIVE, RESPONDING, atau RESOLVED.' });
      }
      where.status = upperStatus;
    }

    if (search && String(search).trim()) {
      const q = String(search).trim();
      where.OR = [
        { sosNo: { contains: q } },
        { noPolisi: { contains: q } },
        { description: { contains: q } },
        { reporter: { name: { contains: q } } },
        { reporter: { username: { contains: q } } }
      ];
    }

    const [items, total] = await Promise.all([
      prisma.sosAlert.findMany({
        where,
        include: {
          reporter: { select: { id: true, username: true, name: true, role: true, jabatan: true } },
          handover: { select: { id: true, handoverNo: true, noPolisi: true, shift: true, type: true } },
          vehicle: { select: { id: true, noPolisi: true, brand: true, jenisKendaraan: true } },
          acknowledgedBy: { select: { id: true, name: true, role: true } },
          resolvedBy: { select: { id: true, name: true, role: true } },
          attachments: { select: ATTACHMENT_PUBLIC_SELECT, orderBy: { createdAt: 'asc' } }
        },
        orderBy: [{ triggeredAt: 'desc' }],
        skip,
        take: limit
      }),
      prisma.sosAlert.count({ where })
    ]);

    return res.json({
      success: true,
      data: items.map(formatSosWithAttachments),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (err) {
    console.error('Error fetching SOS list:', err);
    return res.status(500).json({ error: 'Gagal mengambil daftar laporan SOS' });
  }
});

// 5. GET /api/sos/:id — Detail SOS (AMT hanya milik sendiri; Pengawas/Admin/SuperAdmin semua)
router.get('/:id', authenticateToken, authorizeRole('AMT', 'USER', 'PENGAWAS', 'ADMIN', 'SUPER_ADMIN'), async (req, res) => {
  try {
    const sos = await prisma.sosAlert.findUnique({
      where: { id: req.params.id },
      include: {
        reporter: { select: { id: true, username: true, name: true, role: true, jabatan: true } },
        handover: { select: { id: true, handoverNo: true, noPolisi: true, shift: true, type: true, amt1: true, amt2: true } },
        vehicle: { select: { id: true, noPolisi: true, brand: true, jenisKendaraan: true } },
        acknowledgedBy: { select: { id: true, name: true, role: true } },
        resolvedBy: { select: { id: true, name: true, role: true } },
        attachments: { select: ATTACHMENT_PUBLIC_SELECT, orderBy: { createdAt: 'asc' } }
      }
    });

    if (!sos) {
      return res.status(404).json({ error: 'Laporan SOS tidak ditemukan' });
    }

    if (['AMT', 'USER'].includes(req.user.role) && sos.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak: Anda hanya dapat melihat laporan SOS milik Anda sendiri' });
    }

    return res.json({ success: true, sos: formatSosWithAttachments(sos) });
  } catch (err) {
    console.error('Error fetching SOS detail:', err);
    return res.status(500).json({ error: 'Gagal mengambil detail laporan SOS' });
  }
});

// 6. PUT /api/sos/:id/acknowledge — Transisi ACTIVE -> RESPONDING (Atomik Anti-Race-Condition)
router.put('/:id/acknowledge', authenticateToken, authorizeRole('PENGAWAS', 'ADMIN', 'SUPER_ADMIN'), async (req, res) => {
  try {
    const sosId = req.params.id;
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const updateRes = await tx.sosAlert.updateMany({
        where: { id: sosId, status: 'ACTIVE' },
        data: {
          status: 'RESPONDING',
          acknowledgedAt: now,
          acknowledgedById: req.user.id
        }
      });

      if (updateRes.count === 0) {
        const current = await tx.sosAlert.findUnique({
          where: { id: sosId },
          select: { id: true, status: true }
        });
        if (!current) return { notFound: true };
        return { conflict: true, currentStatus: current.status };
      }

      const updated = await tx.sosAlert.findUnique({
        where: { id: sosId },
        include: {
          reporter: { select: { id: true, username: true, name: true, role: true } },
          acknowledgedBy: { select: { id: true, name: true, role: true } }
        }
      });

      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'SOS_ACKNOWLEDGED',
          actionType: 'SOS',
          actionId: updated.id,
          noPolisi: updated.noPolisi || null,
          details: JSON.stringify({
            sosNo: updated.sosNo,
            fromStatus: 'ACTIVE',
            toStatus: 'RESPONDING',
            handledBy: req.user.username
          })
        }
      });

      return { updated };
    });

    if (result.notFound) {
      return res.status(404).json({ error: 'Laporan SOS tidak ditemukan' });
    }
    if (result.conflict) {
      return res.status(409).json({
        error: `Laporan SOS tidak dapat ditanggapi karena berstatus '${result.currentStatus}' (sudah ditangani petugas lain).`
      });
    }

    try {
      await sendSosStatusNotification(result.updated, req.user, 'RESPONDING');
    } catch (notifErr) {
      console.warn('Non-fatal: error sending SOS acknowledge notification:', notifErr.message);
    }

    return res.json({ success: true, sos: result.updated });
  } catch (err) {
    console.error('Error acknowledging SOS:', err);
    return res.status(500).json({ error: 'Gagal memperbarui status SOS' });
  }
});

// 7. PUT /api/sos/:id/resolve — Transisi ACTIVE|RESPONDING -> RESOLVED (Atomik Anti-Race-Condition)
router.put('/:id/resolve', authenticateToken, authorizeRole('PENGAWAS', 'ADMIN', 'SUPER_ADMIN'), async (req, res) => {
  try {
    const { error, value } = resolveSosSchema.validate(req.body || {}, { stripUnknown: true });
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const sosId = req.params.id;
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      let fromStatus = 'ACTIVE';
      let updateRes = await tx.sosAlert.updateMany({
        where: { id: sosId, status: 'ACTIVE' },
        data: {
          status: 'RESOLVED',
          acknowledgedAt: now,
          acknowledgedById: req.user.id,
          resolvedAt: now,
          resolvedById: req.user.id,
          resolutionNotes: value.resolutionNotes || null
        }
      });

      if (updateRes.count === 0) {
        fromStatus = 'RESPONDING';
        updateRes = await tx.sosAlert.updateMany({
          where: { id: sosId, status: 'RESPONDING' },
          data: {
            status: 'RESOLVED',
            resolvedAt: now,
            resolvedById: req.user.id,
            resolutionNotes: value.resolutionNotes || null
          }
        });
      }

      if (updateRes.count === 0) {
        const latest = await tx.sosAlert.findUnique({ where: { id: sosId }, select: { id: true, status: true } });
        if (!latest) return { notFound: true };
        return { conflict: true, currentStatus: latest.status || 'RESOLVED' };
      }

      const updated = await tx.sosAlert.findUnique({
        where: { id: sosId },
        include: {
          reporter: { select: { id: true, username: true, name: true, role: true } },
          acknowledgedBy: { select: { id: true, name: true, role: true } },
          resolvedBy: { select: { id: true, name: true, role: true } }
        }
      });

      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'SOS_RESOLVED',
          actionType: 'SOS',
          actionId: updated.id,
          noPolisi: updated.noPolisi || null,
          details: JSON.stringify({
            sosNo: updated.sosNo,
            fromStatus,
            toStatus: 'RESOLVED',
            resolvedBy: req.user.username,
            resolutionNotes: updated.resolutionNotes
          })
        }
      });

      return { updated };
    });

    if (result.notFound) {
      return res.status(404).json({ error: 'Laporan SOS tidak ditemukan' });
    }
    if (result.conflict) {
      return res.status(409).json({
        error: `Laporan SOS sudah berstatus '${result.currentStatus}' dan tidak dapat diselesaikan ulang.`
      });
    }

    try {
      await sendSosStatusNotification(result.updated, req.user, 'RESOLVED');
    } catch (notifErr) {
      console.warn('Non-fatal: error sending SOS resolve notification:', notifErr.message);
    }

    return res.json({ success: true, sos: result.updated });
  } catch (err) {
    console.error('Error resolving SOS:', err);
    return res.status(500).json({ error: 'Gagal menyelesaikan laporan SOS' });
  }
});

// 8. POST /api/sos/:id/attachments — Upload lampiran foto kondisi darurat (maks 3 per SOS, khusus AMT pemilik)
router.post('/:id/attachments', authenticateToken, requireAmtOnly, parseSosMultipart, async (req, res) => {
  const sosId = req.params.id;
  let writtenPaths = [];

  try {
    const sos = await prisma.sosAlert.findUnique({
      where: { id: sosId },
      select: { id: true, userId: true, sosNo: true, noPolisi: true }
    });

    if (!sos) {
      return res.status(404).json({ error: 'Laporan SOS tidak ditemukan' });
    }

    if (sos.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak: Anda hanya dapat mengunggah lampiran pada laporan SOS milik Anda sendiri' });
    }

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'Minimal 1 foto wajib dilampirkan' });
    }

    // Validasi magic bytes + kompresi WebP di memori sebelum menulis ke disk
    const processedItems = await processSosImages(req.files);

    const createdAttachments = await prisma.$transaction(async (tx) => {
      // Kunci baris sos_alert (FOR UPDATE) agar dua request upload bersamaan tidak melampaui batas 3 foto
      await tx.$queryRaw`SELECT id FROM sos_alert WHERE id = ${sosId} FOR UPDATE`;

      const existingCount = await tx.sosAttachment.count({ where: { sosId } });
      if (existingCount + processedItems.length > MAX_SOS_ATTACHMENTS) {
        const remaining = Math.max(0, MAX_SOS_ATTACHMENTS - existingCount);
        const limitErr = new Error(
          `Maksimal ${MAX_SOS_ATTACHMENTS} foto per laporan SOS (sisa kuota: ${remaining}).`
        );
        limitErr.statusCode = 400;
        throw limitErr;
      }

      writtenPaths = await writeSosFilesToDisk(processedItems);

      const created = [];
      for (const item of processedItems) {
        const att = await tx.sosAttachment.create({
          data: {
            sosId,
            fileKey: item.fileKey,
            thumbKey: item.thumbKey,
            mimeType: item.mimeType,
            sizeBytes: item.sizeBytes
          },
          select: ATTACHMENT_PUBLIC_SELECT
        });
        created.push(att);
      }

      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'SOS_ATTACHMENT_ADDED',
          actionType: 'SOS',
          actionId: sosId,
          noPolisi: sos.noPolisi || null,
          details: JSON.stringify({
            sosNo: sos.sosNo,
            count: created.length,
            attachmentIds: created.map(a => a.id)
          })
        }
      });

      return created;
    });

    return res.status(201).json({
      success: true,
      attachments: createdAttachments.map(formatAttachment)
    });
  } catch (err) {
    await cleanupSosFiles(writtenPaths);
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Error uploading SOS attachments:', err);
    return res.status(500).json({ error: 'Gagal menyimpan lampiran foto SOS' });
  }
});

// 9. GET /api/sos/:id/attachments/:attachmentId/file — Serving foto privat terotorisasi (header Bearer only)
router.get(
  '/:id/attachments/:attachmentId/file',
  authenticateToken,
  authorizeRole('AMT', 'USER', 'PENGAWAS', 'ADMIN', 'SUPER_ADMIN'),
  async (req, res) => {
    try {
      const { id: sosId, attachmentId } = req.params;
      const variant = req.query.variant === 'thumb' ? 'thumb' : (req.query.variant === undefined || req.query.variant === 'full' ? 'full' : null);
      if (!variant) {
        return res.status(400).json({ error: 'Parameter variant tidak valid. Gunakan full atau thumb.' });
      }

      const sos = await prisma.sosAlert.findUnique({
        where: { id: sosId },
        select: { id: true, userId: true }
      });

      if (!sos) {
        return res.status(404).json({ error: 'Laporan SOS tidak ditemukan' });
      }

      if (['AMT', 'USER'].includes(req.user.role) && sos.userId !== req.user.id) {
        return res.status(403).json({ error: 'Akses ditolak: Anda tidak berhak mengakses lampiran SOS ini' });
      }

      const attachment = await prisma.sosAttachment.findFirst({
        where: { id: attachmentId, sosId: sos.id },
        select: { id: true, fileKey: true, thumbKey: true, mimeType: true }
      });

      if (!attachment) {
        return res.status(404).json({ error: 'Lampiran foto SOS tidak ditemukan' });
      }

      const targetKey = variant === 'thumb' ? attachment.thumbKey : attachment.fileKey;
      const safePath = resolveSafeSosFilePath(targetKey);
      if (!safePath || !fs.existsSync(safePath)) {
        return res.status(404).json({ error: 'File lampiran tidak tersedia di server' });
      }

      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.sendFile(safePath);
    } catch (err) {
      console.error('Error serving SOS attachment:', err);
      return res.status(500).json({ error: 'Gagal mengambil lampiran foto SOS' });
    }
  }
);

module.exports = router;
