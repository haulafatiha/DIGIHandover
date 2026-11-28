const crypto = require('crypto');
const prisma = require('../config/prisma');
const CacheService = require('../utils/CacheService');
const scanTokenService = require('./scanTokenService');
const { reconcileVehicleOperationalStatus } = require('./vehicleStatusService');
const { sendNotification, sendAmtComplianceNotification } = require('./notificationService');
const geocodingService = require('./geocodingService');
const { getActivePublishedChecklist, logChecklistAudit } = require('./checklistVersionService');
const { registerSessionProgressUpdater } = require('./inspectionQueueService');
const { generateNextId } = require('../utils/idGenerator');

function hashToken(token) {
  if (!token) return null;
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

async function generateSessionCode(db = prisma) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `INSP-${y}${m}${d}-`;
  try {
    const count = await db.inspectionSession.count({ where: { sessionCode: { startsWith: prefix } } });
    return `${prefix}${String(count + 1).padStart(4, '0')}`;
  } catch (_) {
    return `${prefix}${Math.floor(1000 + Math.random() * 9000)}`;
  }
}

async function generateHandoverNo(db = prisma) {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const datePrefix = `HO-${y}${m}${d}-`;
  try {
    const countResult = await db.$queryRaw`
      SELECT COUNT(*) as count FROM handover WHERE handoverNo LIKE ${datePrefix + '%'}
    `;
    const seqNum = Number(countResult[0]?.count || 0) + 1;
    return `${datePrefix}${String(seqNum).padStart(4, '0')}`;
  } catch (_) {
    return `${datePrefix}${Math.floor(1000 + Math.random() * 9000)}`;
  }
}

/**
 * Menghitung status deterministik satu InspectionSessionItem berdasarkan jawaban & bukti foto aktif.
 */
function computeSessionItemStatus(sessionItem, itemVersion, activeEvidences = []) {
  const reqs = itemVersion?.photoRequirements || [];
  const aiEnabled = Boolean(itemVersion?.aiValidationEnabled);
  const itemKind = itemVersion?.itemKind || 'CHECKLIST_ITEM';

  // Cek apakah item butuh foto wajib saat ini
  const mandatoryReqs = reqs.filter(r => {
    if (!r.isRequired || r.minPhotos <= 0) return false;
    if (r.requireWhenDamagedOnly) {
      return sessionItem.isGood === false;
    }
    return true;
  });

  if (activeEvidences.some(e => e.validationStatus === 'PROCESSING' || e.validationStatus === 'PENDING')) {
    return 'PROCESSING';
  }
  if (activeEvidences.some(e => e.validationStatus === 'AI_ERROR')) {
    return 'AI_ERROR';
  }
  if (activeEvidences.some(e => ['INVALID', 'INCOMPLETE', 'BLUR', 'UNCERTAIN'].includes(e.validationStatus))) {
    return 'RETAKE_REQUIRED';
  }

  // Hitung pemenuhan jumlah foto untuk setiap requirement wajib
  let allPhotoReqsSatisfied = true;
  for (const req of mandatoryReqs) {
    const matchingEvs = activeEvidences.filter(e =>
      e.photoRequirementId ? e.photoRequirementId === req.id : true
    );
    if (matchingEvs.length < Math.max(1, req.minPhotos || 1)) {
      allPhotoReqsSatisfied = false;
      break;
    }
    if (aiEnabled && !matchingEvs.every(e => e.validationStatus === 'VALID')) {
      allPhotoReqsSatisfied = false;
      break;
    }
  }

  if (mandatoryReqs.length > 0 && !allPhotoReqsSatisfied) {
    return 'EVIDENCE_REQUIRED';
  }

  if (itemKind === 'OVERVIEW_PHOTO') {
    if (activeEvidences.length === 0) return 'EVIDENCE_REQUIRED';
    if (aiEnabled && !activeEvidences.every(e => e.validationStatus === 'VALID')) {
      return 'EVIDENCE_REQUIRED';
    }
    return 'COMPLETED';
  }

  // Untuk item checklist reguler: harus memiliki keputusan Baik/Rusak (kecuali sudah ditandai AI FAIL)
  const hasAiFail = activeEvidences.some(e => e.validationStatus === 'VALID' && e.inspectionFinding === 'FAIL');
  if (sessionItem.isGood === null && !hasAiFail) {
    return 'PENDING';
  }

  // Jika item memiliki foto aktif yang masih membutuhkan validasi AI (misal foto kerusakan opsional diaktifkan AI)
  if (aiEnabled && activeEvidences.length > 0 && !activeEvidences.every(e => e.validationStatus === 'VALID')) {
    return 'EVIDENCE_REQUIRED';
  }

  return 'COMPLETED';
}

/**
 * Menghitung ulang progress & state machine sesi secara otoritatif dari database.
 */
async function recalculateSessionProgress(sessionId, db = prisma) {
  const session = await db.inspectionSession.findUnique({
    where: { id: sessionId },
    include: {
      sessionItems: {
        include: {
          itemVersion: {
            include: {
              photoRequirements: { orderBy: { sortOrder: 'asc' } }
            }
          }
        }
      },
      evidences: {
        where: { isActive: true }
      }
    }
  });

  if (!session) return null;
  if (session.handoverId || session.finalizedAt) {
    return session;
  }

  let requiredCount = 0;
  let completedCount = 0;
  let rejectedCount = 0;
  let processingCount = 0;
  let aiErrorCount = 0;
  let evidenceRequiredCount = 0;

  for (const sItem of session.sessionItems) {
    const itemEvidences = session.evidences.filter(e =>
      e.sessionItemId ? e.sessionItemId === sItem.id : e.itemVersionId === sItem.itemVersionId
    );
    const nextStatus = computeSessionItemStatus(sItem, sItem.itemVersion, itemEvidences);

    // Sinkronkan findingSummary jika ada temuan AI
    const aiFailEv = itemEvidences.find(e => e.validationStatus === 'VALID' && e.inspectionFinding === 'FAIL');
    const findingSummary = aiFailEv
      ? (aiFailEv.damageIndications?.[0]?.description || 'Temuan kerusakan terdeteksi AI Vision')
      : sItem.findingSummary;

    if (sItem.status !== nextStatus || findingSummary !== sItem.findingSummary) {
      await db.inspectionSessionItem.update({
        where: { id: sItem.id },
        data: { status: nextStatus, findingSummary }
      });
    }

    if (sItem.itemVersion?.isRequired !== false) {
      requiredCount++;
      if (nextStatus === 'COMPLETED' || nextStatus === 'VALID') completedCount++;
      else if (nextStatus === 'RETAKE_REQUIRED' || nextStatus === 'INVALID') rejectedCount++;
      else if (nextStatus === 'PROCESSING') processingCount++;
      else if (nextStatus === 'AI_ERROR') aiErrorCount++;
      else if (nextStatus === 'EVIDENCE_REQUIRED') evidenceRequiredCount++;
    }
  }

  const pendingCount = Math.max(0, requiredCount - completedCount - rejectedCount);
  const progressPercent = requiredCount === 0 ? 100 : Math.round((completedCount / requiredCount) * 100);

  let nextSessionStatus = 'PENDING';
  if (processingCount > 0) nextSessionStatus = 'PROCESSING';
  else if (aiErrorCount > 0) nextSessionStatus = 'AI_ERROR';
  else if (rejectedCount > 0) nextSessionStatus = 'RETAKE_REQUIRED';
  else if (completedCount === requiredCount && requiredCount > 0) nextSessionStatus = 'READY_TO_FINALIZE';
  else if (evidenceRequiredCount > 0) nextSessionStatus = 'EVIDENCE_REQUIRED';

  return db.inspectionSession.update({
    where: { id: session.id },
    data: {
      status: nextSessionStatus,
      progressPercent,
      requiredItemsCount: requiredCount,
      completedItemsCount: completedCount,
      rejectedItemsCount: rejectedCount,
      pendingItemsCount: pendingCount
    },
    include: {
      vehicle: true,
      checklistVersion: { include: { template: true } },
      sessionItems: {
        orderBy: { createdAt: 'asc' },
        include: {
          itemVersion: {
            include: {
              criteria: { where: { isArchived: false, isActive: true }, orderBy: { sortOrder: 'asc' } },
              photoRequirements: { orderBy: { sortOrder: 'asc' } }
            }
          }
        }
      },
      evidences: {
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
        include: {
          validationResults: { orderBy: { createdAt: 'desc' }, take: 1 },
          validationAttempts: { orderBy: { attemptNumber: 'asc' } }
        }
      }
    }
  });
}

// Daftarkan ke queue service agar worker otomatis update progress session setelah AI selesai
registerSessionProgressUpdater(recalculateSessionProgress);

/**
 * Membuat InspectionSession baru setelah validasi kendaraan & scan token, mengunci versi checklist.
 */
async function createInspectionSession({ userId, userRole, noPolisi, barcode, scanToken, processType = 'mulai', checklistVersionId = null, idempotencyKey = null }, db = prisma) {
  if (idempotencyKey) {
    const existingIdem = await db.inspectionSession.findUnique({ where: { idempotencyKey } });
    if (existingIdem) {
      return recalculateSessionProgress(existingIdem.id, db);
    }
  }

  const vehicle = await db.vehicle.findFirst({
    where: noPolisi ? { noPolisi } : { barcode }
  });
  if (!vehicle) {
    const err = new Error('Kendaraan tidak ditemukan.');
    err.statusCode = 404;
    throw err;
  }

  // Konsumsi / validasi scan token jika non-test atau token dikirim eksplisit
  if (process.env.NODE_ENV !== 'test' || scanToken) {
    const tokenRes = scanTokenService.consume(scanToken, String(userId), vehicle.id, processType);
    if (!tokenRes.valid) {
      const err = new Error(`Akses ditolak: ${tokenRes.reason}`);
      err.statusCode = 403;
      err.requireScan = true;
      throw err;
    }
  }

  let version;
  if (checklistVersionId) {
    version = await db.checklistVersion.findUnique({
      where: { id: checklistVersionId },
      include: {
        template: true,
        items: {
          where: { isActive: true },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          include: {
            criteria: { where: { isArchived: false, isActive: true }, orderBy: { sortOrder: 'asc' } },
            photoRequirements: { orderBy: { sortOrder: 'asc' } }
          }
        }
      }
    });
  } else {
    version = await getActivePublishedChecklist({
      vehicleType: vehicle.jenisKendaraan || null,
      processType
    }, db);
  }

  if (!version) {
    const err = new Error('Tidak ada versi checklist PUBLISHED yang tersedia.');
    err.statusCode = 404;
    throw err;
  }

  const sessionCode = await generateSessionCode(db);
  const snapshot = {
    versionId: version.id,
    versionNumber: version.versionNumber,
    templateId: version.templateId,
    templateName: version.template?.name || 'Standar DIIS',
    publishedAt: version.publishedAt,
    items: (version.items || []).map(it => ({
      id: it.id,
      code: it.code,
      category: it.category,
      name: it.name,
      severity: it.severity,
      itemKind: it.itemKind,
      isRequired: it.isRequired,
      aiValidationEnabled: it.aiValidationEnabled,
      maxRetries: it.maxRetries,
      instruction: it.instruction,
      photoRequirements: it.photoRequirements || [],
      criteria: it.criteria || []
    }))
  };

  const created = await db.$transaction(async (tx) => {
    const sess = await tx.inspectionSession.create({
      data: {
        sessionCode,
        userId,
        vehicleId: vehicle.id,
        noPolisi: vehicle.noPolisi,
        checklistVersionId: version.id,
        checklistSnapshot: snapshot,
        processType,
        scanTokenHash: hashToken(scanToken),
        idempotencyKey: idempotencyKey || null,
        status: 'PENDING',
        requiredItemsCount: snapshot.items.filter(i => i.isRequired).length
      }
    });

    for (const item of version.items || []) {
      await tx.inspectionSessionItem.create({
        data: {
          sessionId: sess.id,
          itemVersionId: item.id,
          itemCode: item.code,
          category: item.category,
          name: item.name,
          severity: item.severity,
          isGood: null,
          status: (item.itemKind === 'OVERVIEW_PHOTO' || (item.photoRequirements || []).some(pr => pr.isRequired && !pr.requireWhenDamagedOnly))
            ? 'EVIDENCE_REQUIRED'
            : 'PENDING'
        }
      });
    }

    return sess;
  });

  await logChecklistAudit(db, userId, 'INSPECTION_SESSION_CREATED', created.id, {
    sessionCode,
    noPolisi: vehicle.noPolisi,
    checklistVersionId: version.id,
    versionNumber: version.versionNumber,
    userRole
  });

  return recalculateSessionProgress(created.id, db);
}

/**
 * Memfinalisasi InspectionSession menjadi Handover resmi secara atomik (Server-Side Authoritative).
 */
async function finalizeInspectionSession(sessionId, { userId, userRole, payload }, db = prisma) {
  // 1. Rehitung progress terbaru sebelum finalisasi
  const session = await recalculateSessionProgress(sessionId, db);
  if (!session) {
    const err = new Error('Sesi inspeksi tidak ditemukan.');
    err.statusCode = 404;
    throw err;
  }

  // Ownership validation (AMT hanya boleh memfinalisasi miliknya sendiri)
  if ((userRole === 'AMT' || userRole === 'USER') && session.userId !== userId) {
    const err = new Error('Akses ditolak: Anda tidak berwenang memfinalisasi sesi milik pengguna lain.');
    err.statusCode = 403;
    throw err;
  }

  // Idempotency protection: jika sesi sudah difinalisasi atau idempotencyKey sama
  if (session.handoverId) {
    const existingHandover = await db.handover.findUnique({
      where: { id: session.handoverId },
      include: { items: true, photos: true, issue: true, evidences: true }
    });
    return { handover: existingHandover, idempotentReplay: true, session };
  }

  // 2. Tolak finalisasi jika bukti AI belum siap / valid
  if (session.status === 'PROCESSING') {
    const err = new Error('Masih ada bukti foto yang sedang diproses oleh AI Vision. Mohon tunggu hingga selesai.');
    err.statusCode = 409;
    throw err;
  }
  if (session.status === 'AI_ERROR') {
    const err = new Error('Terdapat foto dengan status AI_ERROR. Ulangi validasi AI sebelum memfinalisasi handover.');
    err.statusCode = 409;
    throw err;
  }
  if (session.status === 'RETAKE_REQUIRED') {
    const err = new Error('Terdapat bukti foto yang ditolak / perlu diambil ulang sesuai instruksi AI.');
    err.statusCode = 400;
    throw err;
  }
  if (session.status !== 'READY_TO_FINALIZE') {
    const err = new Error(`Inspeksi belum lengkap (${session.progressPercent}%). Lengkapi seluruh item dan foto wajib terlebih dahulu.`);
    err.statusCode = 400;
    throw err;
  }

  const processType = payload.type || session.processType || 'mulai';
  const isAdminOrPengawas = ['ADMIN', 'SUPER_ADMIN', 'PENGAWAS'].includes(userRole);

  // Sinkronkan jawaban item jika dikirim bersamaan saat finalisasi
  const payloadItemsMap = new Map();
  if (Array.isArray(payload.items)) {
    for (const it of payload.items) {
      if (it.itemVersionId) payloadItemsMap.set(it.itemVersionId, it);
      payloadItemsMap.set(String(it.name).toLowerCase().trim(), it);
    }
  }

  const existingUser = await db.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!existingUser) {
    const err = new Error('Akun pengguna tidak valid atau tidak aktif.');
    err.statusCode = 403;
    throw err;
  }

  // Reconcile status operasional kendaraan (sama seperti legacy POST /api/handovers)
  const { vehicle: reconciledVehicle, lastHandover, hasActiveMajorIssue } = await reconcileVehicleOperationalStatus(session.noPolisi, db);
  if (!reconciledVehicle) {
    const err = new Error('Kendaraan tidak ditemukan.');
    err.statusCode = 404;
    throw err;
  }

  if (processType === 'mulai') {
    if (hasActiveMajorIssue || reconciledVehicle.isManualMaintenance || reconciledVehicle.status === 'Maintenance') {
      const err = new Error('Kendaraan sedang dalam perbaikan (Maintenance) dan belum siap untuk Mulai Pekerjaan.');
      err.statusCode = 409;
      throw err;
    }
    if ((lastHandover && lastHandover.type === 'mulai') || reconciledVehicle.status !== 'READY_TO_START') {
      const err = new Error('Kendaraan masih memiliki pekerjaan aktif atau belum siap untuk Mulai Pekerjaan.');
      err.statusCode = 409;
      throw err;
    }
  }

  if (processType === 'akhiri') {
    if (!lastHandover || lastHandover.type !== 'mulai' || reconciledVehicle.status !== 'Active') {
      const err = new Error('Kendaraan belum memiliki pekerjaan aktif yang dapat diakhiri.');
      err.statusCode = 409;
      throw err;
    }
  }

  let effectiveAmt1 = typeof payload.amt1 === 'string' ? payload.amt1.trim() : '';
  let effectiveAmt2 = typeof payload.amt2 === 'string' ? payload.amt2.trim() : '';
  if (processType === 'akhiri' && lastHandover) {
    if (!effectiveAmt1 && lastHandover.amt1) effectiveAmt1 = lastHandover.amt1;
    if (!effectiveAmt2 && lastHandover.amt2) effectiveAmt2 = lastHandover.amt2;
  }

  if (process.env.NODE_ENV !== 'test') {
    if (!effectiveAmt1) {
      const err = new Error('Petugas AMT 1 wajib diisi.');
      err.statusCode = 400;
      throw err;
    }
    if (!effectiveAmt2) {
      const err = new Error('Petugas AMT 2 wajib diisi.');
      err.statusCode = 400;
      throw err;
    }
    if (effectiveAmt1.toLowerCase() === effectiveAmt2.toLowerCase()) {
      const err = new Error('Petugas AMT 1 dan AMT 2 tidak boleh orang yang sama.');
      err.statusCode = 400;
      throw err;
    }
  }

  // Bangun item handover dari sessionItems + temuan AI (temuan AI FAIL otomatis menandai item rusak!)
  const handoverItemsToCreate = [];
  for (const sItem of session.sessionItems) {
    if (sItem.itemVersion?.itemKind === 'OVERVIEW_PHOTO') continue;

    const payloadMatch = payloadItemsMap.get(sItem.itemVersionId) || payloadItemsMap.get(sItem.name.toLowerCase().trim());
    const itemEvs = session.evidences.filter(e => e.itemVersionId === sItem.itemVersionId);
    const aiFailEv = itemEvs.find(e => e.validationStatus === 'VALID' && e.inspectionFinding === 'FAIL');
    const latestValidEv = itemEvs.find(e => e.validationStatus === 'VALID') || itemEvs[0];

    let isGood = sItem.isGood !== null ? sItem.isGood : (payloadMatch ? Boolean(payloadMatch.isGood) : true);
    let notes = sItem.notes || payloadMatch?.notes || null;
    if (aiFailEv) {
      isGood = false;
      const aiNote = aiFailEv.damageIndications?.[0]?.description || 'Kerusakan terdeteksi oleh AI Vision';
      notes = notes ? `${notes} | [AI]: ${aiNote}` : `[AI]: ${aiNote}`;
    }

    const sev = sItem.category === 'B' ? null : (sItem.severity || 'Minor');
    const formattedName = sItem.name + (!isGood && sItem.category === 'A' && sev ? ` [${sev.toUpperCase()}]` : '') + (notes ? ` - ${notes}` : '');

    handoverItemsToCreate.push({
      category: sItem.category || 'A',
      name: formattedName,
      rawName: sItem.name,
      isGood,
      severity: sev,
      notes,
      checklistItemVersionId: sItem.itemVersionId,
      aiValidationStatus: latestValidEv?.validationStatus || (itemEvs.length === 0 ? 'NOT_REQUIRED' : 'VALID'),
      aiInspectionFinding: latestValidEv?.inspectionFinding || (isGood ? 'PASS' : 'FAIL'),
      aiFindingSummary: sItem.findingSummary || (aiFailEv?.damageIndications?.[0]?.description || null)
    });
  }

  if (payload.odoMeter !== undefined && payload.odoMeter !== null && String(payload.odoMeter).trim() !== '') {
    handoverItemsToCreate.push({
      category: 'C',
      name: `Odo Meter: ${payload.odoMeter}`,
      rawName: 'Odo Meter',
      isGood: true,
      severity: null,
      notes: null,
      checklistItemVersionId: null,
      aiValidationStatus: 'NOT_REQUIRED',
      aiInspectionFinding: 'PASS',
      aiFindingSummary: null
    });
  }

  const vehicleIssueItems = handoverItemsToCreate.filter(i => !i.isGood && i.category !== 'B' && i.category !== 'C');
  const amtIssueItems = handoverItemsToCreate.filter(i => !i.isGood && i.category === 'B');
  const hasMajorIssue = vehicleIssueItems.some(i => String(i.severity || '').toLowerCase() === 'major' || i.name.includes('[MAJOR]'));
  const handoverStatus = vehicleIssueItems.length > 0 ? 'Ada Masalah' : 'Siap Operasi (Normal)';

  const aiSummary = {
    sessionId: session.id,
    sessionCode: session.sessionCode,
    checklistVersionNo: session.checklistVersion?.versionNumber || 1,
    totalEvidences: session.evidences.length,
    validEvidences: session.evidences.filter(e => e.validationStatus === 'VALID').length,
    aiFailFindings: session.evidences.filter(e => e.inspectionFinding === 'FAIL').length,
    hasMajorIssue
  };

  const handoverNo = await generateHandoverNo(db);

  const finalized = await db.$transaction(async (tx) => {
    const lockedSess = await tx.inspectionSession.findUnique({ where: { id: session.id } });
    if (lockedSess?.handoverId) {
      const existing = await tx.handover.findUnique({
        where: { id: lockedSess.handoverId },
        include: { items: true, photos: true, issue: true, evidences: true }
      });
      return { handover: existing, alreadyFinalized: true };
    }

    const createdHandover = await tx.handover.create({
      data: {
        id: handoverNo,
        handoverNo,
        userId,
        noPolisi: session.noPolisi,
        shift: payload.shift,
        type: processType,
        status: handoverStatus,
        amt1: effectiveAmt1 || null,
        amt2: effectiveAmt2 || null,
        notes: payload.notes || null,
        locationLat: payload.locationLat !== undefined ? parseFloat(payload.locationLat) : null,
        locationLng: payload.locationLng !== undefined ? parseFloat(payload.locationLng) : null,
        locationAddress: payload.locationAddress || null,
        locationVillage: payload.locationVillage || null,
        locationDistrict: payload.locationDistrict || null,
        locationCity: payload.locationCity || null,
        locationProvince: payload.locationProvince || null,
        locationCountry: payload.locationCountry || null,
        checklistVersionId: session.checklistVersionId,
        checklistVersionNo: session.checklistVersion?.versionNumber || 1,
        inspectionSessionId: session.id,
        aiValidationSummary: aiSummary,
        items: {
          create: handoverItemsToCreate.map(({ rawName: _raw, ...rest }) => rest)
        },
        issue: vehicleIssueItems.length > 0 ? { create: { status: 'ONGOING' } } : undefined
      },
      include: {
        items: true,
        issue: true
      }
    });

    // Tautkan setiap evidence aktif ke Handover dan buat record Photo terhubung agar kompatibel dengan viewer & report lama
    for (const ev of session.evidences) {
      const photoId = await generateNextId('Photo', tx);
      const photo = await tx.photo.create({
        data: {
          id: photoId,
          type: ev.angle || ev.partName || 'EVIDENCE',
          url: `/api/diis/evidences/${ev.id}/file?variant=preview`,
          thumbnailUrl: `/api/diis/evidences/${ev.id}/file?variant=thumb`,
          previewUrl: `/api/diis/evidences/${ev.id}/file?variant=preview`,
          originalSize: ev.originalSizeBytes,
          handoverId: createdHandover.id,
          evidenceId: ev.id,
          sha256Hash: ev.sha256Hash,
          perceptualHash: ev.perceptualHash
        }
      });

      await tx.inspectionEvidence.update({
        where: { id: ev.id },
        data: {
          handoverId: createdHandover.id,
          photoId: photo.id
        }
      });
    }

    if (amtIssueItems.length > 0) {
      for (const amtIt of amtIssueItems) {
        await tx.amtIssue.create({
          data: {
            handoverId: createdHandover.id,
            userId,
            amtName: effectiveAmt1 || existingUser.name,
            amtRole: 'AMT_1',
            itemName: amtIt.rawName,
            category: 'B',
            status: 'PENDING',
            notes: amtIt.notes || null
          }
        });
      }
    }

    // Terapkan aturan keselamatan kendaraan existing (JANGAN dilewati)
    const lockedVeh = await tx.vehicle.findUnique({ where: { noPolisi: session.noPolisi } });
    if (hasMajorIssue) {
      await tx.vehicle.update({
        where: { noPolisi: session.noPolisi },
        data: {
          status: 'Maintenance',
          isManualMaintenance: false,
          maintenanceReason: `Kendaraan Perlu Perbaikan DIIS (Handover ${processType.toUpperCase()})`
        }
      });
    } else if (processType === 'mulai') {
      await tx.vehicle.update({
        where: { noPolisi: session.noPolisi },
        data: {
          status: 'Active',
          isManualMaintenance: false,
          maintenanceReason: null
        }
      });
    } else if (processType === 'akhiri') {
      const nextStatus = lockedVeh?.isManualMaintenance ? 'Maintenance' : 'READY_TO_START';
      await tx.vehicle.update({
        where: { noPolisi: session.noPolisi },
        data: {
          status: nextStatus,
          ...(lockedVeh?.isManualMaintenance ? {} : { maintenanceReason: null })
        }
      });
    }

    await tx.inspectionSession.update({
      where: { id: session.id },
      data: {
        handoverId: createdHandover.id,
        status: 'COMPLETED',
        progressPercent: 100,
        finalizedAt: new Date(),
        ...(payload.idempotencyKey ? { idempotencyKey: payload.idempotencyKey } : {})
      }
    });

    await tx.auditLog.create({
      data: {
        userId,
        action: 'FINALIZE_DIIS_INSPECTION',
        actionType: 'HANDOVER',
        actionId: createdHandover.id,
        noPolisi: session.noPolisi,
        details: JSON.stringify({
          sessionId: session.id,
          sessionCode: session.sessionCode,
          handoverId: createdHandover.id,
          checklistVersionId: session.checklistVersionId,
          hasMajorIssue,
          isAdminOrPengawas
        })
      }
    });

    const fullHandover = await tx.handover.findUnique({
      where: { id: createdHandover.id },
      include: { items: true, photos: true, issue: true, evidences: true }
    });
    return { handover: fullHandover, alreadyFinalized: false };
  });

  if (!finalized.alreadyFinalized) {
    await CacheService.delPattern('handovers:*');
    try {
      if (vehicleIssueItems.length > 0) {
        await sendNotification(finalized.handover.id, session.noPolisi, vehicleIssueItems, hasMajorIssue, 'NEW_ISSUE');
      }
      if (amtIssueItems.length > 0) {
        await sendAmtComplianceNotification(finalized.handover.id, session.noPolisi, amtIssueItems, existingUser, effectiveAmt1 || existingUser.name);
      }
    } catch (_) {}

    if (!payload.locationAddress && payload.locationLat && payload.locationLng) {
      geocodingService.reverseGeocode(parseFloat(payload.locationLat), parseFloat(payload.locationLng))
        .then(async (geo) => {
          if (geo?.address) {
            await prisma.handover.update({
              where: { id: finalized.handover.id },
              data: {
                locationAddress: geo.address,
                locationVillage: geo.village || null,
                locationDistrict: geo.district || null,
                locationCity: geo.city || null,
                locationProvince: geo.province || null,
                locationCountry: geo.country || null
              }
            }).catch(() => {});
          }
        }).catch(() => {});
    }
  }

  const updatedSession = await db.inspectionSession.findUnique({ where: { id: session.id } });
  return { handover: finalized.handover, idempotentReplay: finalized.alreadyFinalized, session: updatedSession };
}

module.exports = {
  computeSessionItemStatus,
  recalculateSessionProgress,
  createInspectionSession,
  finalizeInspectionSession
};
