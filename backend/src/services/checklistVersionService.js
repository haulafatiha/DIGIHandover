const defaultPrisma = require('../config/prisma');

const DEFAULT_CATEGORIES = [
  {
    code: 'A',
    name: 'Perlengkapan & Kondisi Kendaraan Tangki',
    description: 'Item pemeriksaan kondisi fisik, keselamatan, dan kelengkapan kendaraan tangki BBM.',
    affectsVehicleStatus: true,
    sortOrder: 1
  },
  {
    code: 'B',
    name: 'Perlengkapan & Kepatuhan AMT',
    description: 'Item kelengkapan dokumen pribadi dan APD Awak Mobil Tangki.',
    affectsVehicleStatus: false,
    sortOrder: 2
  }
];

const DEFAULT_OVERVIEW_PHOTOS = [
  { code: 'OVW_DEPAN', name: 'Foto Tampak Depan Kendaraan', requiredAngle: 'Depan', sortOrder: 1001 },
  { code: 'OVW_BELAKANG', name: 'Foto Tampak Belakang Kendaraan', requiredAngle: 'Belakang', sortOrder: 1002 },
  { code: 'OVW_KANAN', name: 'Foto Tampak Samping Kanan', requiredAngle: 'Kanan', sortOrder: 1003 },
  { code: 'OVW_KIRI', name: 'Foto Tampak Samping Kiri', requiredAngle: 'Kiri', sortOrder: 1004 }
];

const INCLUDE_VERSION_FULL = {
  template: true,
  items: {
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    include: {
      criteria: {
        where: { isArchived: false },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
      },
      photoRequirements: {
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
      }
    }
  }
};

async function logChecklistAudit(client, userId, action, actionId, details) {
  if (!client?.auditLog?.create) return;
  try {
    await client.auditLog.create({
      data: {
        userId: userId || 'SYSTEM',
        action,
        actionType: 'CHECKLIST_VERSION',
        actionId: actionId || null,
        details: typeof details === 'string' ? details : JSON.stringify(details)
      }
    });
  } catch (_) {}
}

/**
 * Memastikan kategori dasar A & B selalu tersedia secara fleksibel tanpa menghilangkan kategori custom.
 */
async function ensureDefaultCategories(client = defaultPrisma) {
  if (!client?.checklistCategory?.findMany) return DEFAULT_CATEGORIES;
  const existing = await client.checklistCategory.findMany({ orderBy: { sortOrder: 'asc' } });
  if (existing.length > 0) return existing;

  for (const cat of DEFAULT_CATEGORIES) {
    await client.checklistCategory.upsert({
      where: { code: cat.code },
      update: {},
      create: cat
    });
  }
  return client.checklistCategory.findMany({ orderBy: { sortOrder: 'asc' } });
}

/**
 * Mengambil atau membangun template & versi PUBLISHED baseline yang sinkron dengan tabel legacy ChecklistItem.
 * Mempertahankan kompatibilitas penuh saat migrasi dari legacy ke DIIS versioning.
 */
async function ensureBaselineChecklistTemplate(client = defaultPrisma, actorId = 'SYSTEM') {
  await ensureDefaultCategories(client);

  let template = await client.checklistTemplate.findFirst({
    where: { code: 'DEFAULT_HANDOVER', isArchived: false }
  });

  if (!template) {
    template = await client.checklistTemplate.create({
      data: {
        code: 'DEFAULT_HANDOVER',
        name: 'Standar Inspeksi Handover Kendaraan Tangki',
        description: 'Template standar inspeksi serah terima kendaraan operasional DIIS.',
        appliesToType: 'ALL',
        isActive: true,
        createdById: actorId
      }
    });
  }

  const published = await client.checklistVersion.findFirst({
    where: { templateId: template.id, status: 'PUBLISHED' },
    orderBy: { versionNumber: 'desc' },
    include: INCLUDE_VERSION_FULL
  });
  if (published) return published;

  const existingAnyVersion = await client.checklistVersion.findFirst({
    where: { templateId: template.id },
    orderBy: { versionNumber: 'desc' },
    include: INCLUDE_VERSION_FULL
  });
  if (existingAnyVersion) return existingAnyVersion;

  // Buat v1 PUBLISHED awal dari item legacy ChecklistItem + 4 foto overview kendaraan
  const legacyItems = await client.checklistItem.findMany({
    where: { isArchived: false },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
  });

  const version = await client.$transaction(async (tx) => {
    const createdVersion = await tx.checklistVersion.create({
      data: {
        templateId: template.id,
        versionNumber: 1,
        status: 'PUBLISHED',
        title: 'Versi 1.0 (Baseline Sistem)',
        notes: 'Sinkronisasi otomatis dari checklist standar DIGIHandover.',
        publishedAt: new Date(),
        publishedById: actorId,
        createdById: actorId
      }
    });

    let orderIdx = 1;
    for (const legacy of legacyItems) {
      const createdItem = await tx.checklistItemVersion.create({
        data: {
          versionId: createdVersion.id,
          legacyChecklistItemId: legacy.id,
          code: legacy.id,
          category: legacy.category,
          name: legacy.name,
          description: legacy.description || null,
          severity: legacy.category === 'B' ? '-' : (legacy.severity || 'Minor'),
          sortOrder: legacy.sortOrder || orderIdx++,
          instruction: legacy.instruction || `Periksa kondisi ${legacy.name} secara teliti.`,
          appliesToType: legacy.appliesToType || 'ALL',
          vehicleType: legacy.vehicleType || null,
          itemKind: 'CHECKLIST_ITEM',
          isRequired: true,
          isActive: legacy.isActive !== false,
          aiValidationEnabled: Boolean(legacy.aiValidationEnabled),
          maxRetries: 3
        }
      });

      if (legacy.photoRequired) {
        await tx.checklistPhotoRequirement.create({
          data: {
            itemVersionId: createdItem.id,
            label: `Foto ${legacy.name}`,
            requiredAngle: legacy.requiredAngle || 'Tampak Jelas',
            instruction: legacy.photoCriteria || legacy.instruction || `Ambil foto jelas bagian ${legacy.name}.`,
            minPhotos: legacy.photoCount || 1,
            maxPhotos: Math.max(1, legacy.photoCount || 1),
            cameraOnly: true,
            isRequired: true,
            sortOrder: 1
          }
        });
      }
    }

    // Pertahankan perilaku 4 foto overview kendaraan secara dinamis
    for (const ovw of DEFAULT_OVERVIEW_PHOTOS) {
      const ovwItem = await tx.checklistItemVersion.create({
        data: {
          versionId: createdVersion.id,
          code: ovw.code,
          category: 'A',
          name: ovw.name,
          description: `Dokumentasi kondisi eksterior sisi ${ovw.requiredAngle}.`,
          severity: 'Minor',
          sortOrder: ovw.sortOrder,
          instruction: `Ambil foto penuh kendaraan dari sisi ${ovw.requiredAngle} dengan kondisi pencahayaan cukup.`,
          appliesToType: 'ALL',
          itemKind: 'OVERVIEW_PHOTO',
          isRequired: true,
          isActive: true,
          aiValidationEnabled: false,
          maxRetries: 3
        }
      });

      await tx.checklistPhotoRequirement.create({
        data: {
          itemVersionId: ovwItem.id,
          label: `Foto ${ovw.requiredAngle}`,
          requiredAngle: ovw.requiredAngle,
          instruction: `Pastikan seluruh sisi ${ovw.requiredAngle} kendaraan masuk ke dalam frame kamera.`,
          minPhotos: 1,
          maxPhotos: 1,
          cameraOnly: true,
          isRequired: true,
          sortOrder: 1
        }
      });
    }

    await tx.checklistTemplate.update({
      where: { id: template.id },
      data: { activeVersionId: createdVersion.id }
    });

    return tx.checklistVersion.findUnique({
      where: { id: createdVersion.id },
      include: INCLUDE_VERSION_FULL
    });
  });

  await logChecklistAudit(client, actorId, 'CHECKLIST_BASELINE_INITIALIZED', version.id, {
    templateId: template.id,
    versionNumber: version.versionNumber
  });

  return version;
}

/**
 * Mengambil versi PUBLISHED yang aktif sesuai filter jenis kendaraan & tipe proses (mulai/akhiri).
 */
async function getActivePublishedChecklist({ vehicleType = null, processType = 'ALL', templateId = null } = {}, client = defaultPrisma) {
  await ensureBaselineChecklistTemplate(client);

  let version = null;
  if (templateId) {
    version = await client.checklistVersion.findFirst({
      where: { templateId, status: 'PUBLISHED' },
      orderBy: { versionNumber: 'desc' },
      include: INCLUDE_VERSION_FULL
    });
  } else {
    // Cari template spesifik vehicleType terlebih dahulu jika ada, lalu fallback ke DEFAULT_HANDOVER
    if (vehicleType) {
      const specificTpl = await client.checklistTemplate.findFirst({
        where: { vehicleType, isActive: true, isArchived: false }
      });
      if (specificTpl) {
        version = await client.checklistVersion.findFirst({
          where: { templateId: specificTpl.id, status: 'PUBLISHED' },
          orderBy: { versionNumber: 'desc' },
          include: INCLUDE_VERSION_FULL
        });
      }
    }
    if (!version) {
      version = await client.checklistVersion.findFirst({
        where: { status: 'PUBLISHED', template: { isActive: true, isArchived: false } },
        orderBy: [{ publishedAt: 'desc' }, { versionNumber: 'desc' }],
        include: INCLUDE_VERSION_FULL
      });
    }
  }

  if (!version) return null;

  const normalizedType = String(processType || 'ALL').toLowerCase();
  const filteredItems = (version.items || []).filter(item => {
    if (!item.isActive) return false;
    const itemApplies = String(item.appliesToType || 'ALL').toLowerCase();
    if (normalizedType !== 'all' && itemApplies !== 'all' && itemApplies !== normalizedType) {
      return false;
    }
    if (vehicleType && item.vehicleType && item.vehicleType.toLowerCase() !== String(vehicleType).toLowerCase()) {
      return false;
    }
    return true;
  });

  return {
    ...version,
    items: filteredItems
  };
}

/**
 * Mengkloning versi PUBLISHED/DRAFT menjadi DRAFT baru agar versi lama tetap immutable.
 */
async function createDraftFromVersion(sourceVersionId, actorId, { title, notes } = {}, client = defaultPrisma) {
  const source = await client.checklistVersion.findUnique({
    where: { id: sourceVersionId },
    include: INCLUDE_VERSION_FULL
  });
  if (!source) {
    const err = new Error('Versi checklist sumber tidak ditemukan.');
    err.statusCode = 404;
    throw err;
  }

  const latestVersion = await client.checklistVersion.findFirst({
    where: { templateId: source.templateId },
    orderBy: { versionNumber: 'desc' }
  });
  const nextNumber = (latestVersion?.versionNumber || 0) + 1;

  const draft = await client.$transaction(async (tx) => {
    const createdVersion = await tx.checklistVersion.create({
      data: {
        templateId: source.templateId,
        versionNumber: nextNumber,
        status: 'DRAFT',
        title: title || `Draft v${nextNumber} (dari v${source.versionNumber})`,
        notes: notes || null,
        createdById: actorId
      }
    });

    for (const item of source.items) {
      const clonedItem = await tx.checklistItemVersion.create({
        data: {
          versionId: createdVersion.id,
          legacyChecklistItemId: item.legacyChecklistItemId,
          code: item.code,
          category: item.category,
          name: item.name,
          description: item.description,
          severity: item.severity,
          sortOrder: item.sortOrder,
          instruction: item.instruction,
          appliesToType: item.appliesToType,
          vehicleType: item.vehicleType,
          itemKind: item.itemKind,
          isRequired: item.isRequired,
          isActive: item.isActive,
          aiValidationEnabled: item.aiValidationEnabled,
          maxRetries: item.maxRetries
        }
      });

      for (const crit of item.criteria || []) {
        await tx.checklistCriterion.create({
          data: {
            itemVersionId: clonedItem.id,
            name: crit.name,
            description: crit.description,
            validationType: crit.validationType,
            photoInstruction: crit.photoInstruction,
            requiredObjects: crit.requiredObjects,
            requiredVisibleParts: crit.requiredVisibleParts,
            qualityStandards: crit.qualityStandards,
            ocrRules: crit.ocrRules,
            matchField: crit.matchField,
            expectedValue: crit.expectedValue,
            isRequired: crit.isRequired,
            confidenceThreshold: crit.confidenceThreshold,
            sortOrder: crit.sortOrder,
            isActive: crit.isActive,
            isArchived: crit.isArchived
          }
        });
      }

      for (const pr of item.photoRequirements || []) {
        await tx.checklistPhotoRequirement.create({
          data: {
            itemVersionId: clonedItem.id,
            label: pr.label,
            requiredAngle: pr.requiredAngle,
            instruction: pr.instruction,
            minPhotos: pr.minPhotos,
            maxPhotos: pr.maxPhotos,
            cameraOnly: pr.cameraOnly,
            requireWhenDamagedOnly: pr.requireWhenDamagedOnly,
            isRequired: pr.isRequired,
            sortOrder: pr.sortOrder
          }
        });
      }
    }

    return tx.checklistVersion.findUnique({
      where: { id: createdVersion.id },
      include: INCLUDE_VERSION_FULL
    });
  });

  await logChecklistAudit(client, actorId, 'CREATE_CHECKLIST_DRAFT', draft.id, {
    sourceVersionId,
    newVersionNumber: nextNumber
  });

  return draft;
}

/**
 * Memastikan target versi berstatus DRAFT sebelum dimodifikasi (immutability enforcement).
 */
async function assertVersionIsDraft(versionId, client = defaultPrisma) {
  const version = await client.checklistVersion.findUnique({ where: { id: versionId } });
  if (!version) {
    const err = new Error('Versi checklist tidak ditemukan.');
    err.statusCode = 404;
    throw err;
  }
  if (version.status !== 'DRAFT') {
    const err = new Error(`Versi checklist berstatus ${version.status} bersifat immutable dan tidak dapat diubah langsung. Buat versi DRAFT baru terlebih dahulu.`);
    err.statusCode = 409;
    throw err;
  }
  return version;
}

/**
 * Menerbitkan versi DRAFT menjadi PUBLISHED dan mengarsipkan versi PUBLISHED sebelumnya.
 * Juga menyinkronkan checklistitem legacy agar endpoint GET /api/checklists tetap konsisten.
 */
async function publishChecklistVersion(versionId, actorId, client = defaultPrisma) {
  const draft = await assertVersionIsDraft(versionId, client);

  const fullDraft = await client.checklistVersion.findUnique({
    where: { id: draft.id },
    include: INCLUDE_VERSION_FULL
  });

  if (!fullDraft.items || fullDraft.items.length === 0) {
    const err = new Error('Tidak dapat menerbitkan versi checklist yang kosong.');
    err.statusCode = 400;
    throw err;
  }

  const published = await client.$transaction(async (tx) => {
    // Arsipkan versi PUBLISHED sebelumnya di template yang sama
    await tx.checklistVersion.updateMany({
      where: { templateId: fullDraft.templateId, status: 'PUBLISHED' },
      data: { status: 'ARCHIVED', archivedAt: new Date() }
    });

    const now = new Date();
    await tx.checklistVersion.update({
      where: { id: fullDraft.id },
      data: {
        status: 'PUBLISHED',
        publishedAt: now,
        publishedById: actorId
      }
    });

    await tx.checklistTemplate.update({
      where: { id: fullDraft.templateId },
      data: { activeVersionId: fullDraft.id }
    });

    return tx.checklistVersion.findUnique({
      where: { id: fullDraft.id },
      include: INCLUDE_VERSION_FULL
    });
  });

  await logChecklistAudit(client, actorId, 'PUBLISH_CHECKLIST_VERSION', published.id, {
    templateId: published.templateId,
    versionNumber: published.versionNumber
  });

  return published;
}

/**
 * Sinkronisasi item legacy dari /api/checklists ke draft/published apabila Admin memakai form lama.
 * Jika ada versi PUBLISHED aktif dan belum ada DRAFT, tetap menjaga histori handover lama.
 */
async function syncLegacyItemToBaselineVersion(legacyItem, action = 'UPSERT', actorId = 'SYSTEM', client = defaultPrisma) {
  try {
    const activeVersion = await ensureBaselineChecklistTemplate(client, actorId);
    if (!activeVersion) return null;

    // Jika versi PUBLISHED saat ini sudah pernah dipakai oleh InspectionSession,
    // klon ke DRAFT baru lalu publish agar versi historis tetap 100% immutable.
    const usedInSessionCount = await client.inspectionSession.count({
      where: { checklistVersionId: activeVersion.id }
    });

    let targetVersion = activeVersion;
    let clonedAndShouldPublish = false;
    if (usedInSessionCount > 0) {
      targetVersion = await createDraftFromVersion(
        activeVersion.id,
        actorId,
        {
          title: `Sinkronisasi Otomatis (${action === 'DELETE' ? 'Hapus' : 'Update'} ${legacyItem.id || legacyItem.name})`,
          notes: 'Auto-cloned untuk menjaga immutabilitas versi checklist yang sudah dipakai inspeksi.'
        },
        client
      );
      clonedAndShouldPublish = true;
    }

    if (action === 'DELETE') {
      const usedItemCount = await client.inspectionSessionItem.count({
        where: { itemVersion: { legacyChecklistItemId: legacyItem.id } }
      });
      if (usedItemCount === 0 || clonedAndShouldPublish) {
        await client.checklistItemVersion.deleteMany({
          where: { versionId: targetVersion.id, legacyChecklistItemId: legacyItem.id }
        });
      } else {
        await client.checklistItemVersion.updateMany({
          where: { versionId: targetVersion.id, legacyChecklistItemId: legacyItem.id },
          data: { isActive: false }
        });
      }
      if (clonedAndShouldPublish) {
        return publishChecklistVersion(targetVersion.id, actorId, client);
      }
      return targetVersion;
    }

    const existingItemVersion = await client.checklistItemVersion.findFirst({
      where: { versionId: targetVersion.id, legacyChecklistItemId: legacyItem.id }
    });

    const itemData = {
      category: legacyItem.category,
      name: legacyItem.name,
      description: legacyItem.description || null,
      severity: legacyItem.category === 'B' ? '-' : (legacyItem.severity || 'Minor'),
      sortOrder: legacyItem.sortOrder ?? 0,
      instruction: legacyItem.instruction || null,
      appliesToType: legacyItem.appliesToType || 'ALL',
      vehicleType: legacyItem.vehicleType || null,
      isActive: legacyItem.isActive !== false && !legacyItem.isArchived,
      aiValidationEnabled: Boolean(legacyItem.aiValidationEnabled)
    };

    if (existingItemVersion) {
      await client.checklistItemVersion.update({
        where: { id: existingItemVersion.id },
        data: itemData
      });
    } else {
      const created = await client.checklistItemVersion.create({
        data: {
          versionId: targetVersion.id,
          legacyChecklistItemId: legacyItem.id,
          code: legacyItem.id,
          itemKind: 'CHECKLIST_ITEM',
          isRequired: true,
          ...itemData
        }
      });
      if (legacyItem.photoRequired) {
        await client.checklistPhotoRequirement.create({
          data: {
            itemVersionId: created.id,
            label: `Foto ${legacyItem.name}`,
            requiredAngle: legacyItem.requiredAngle || 'Tampak Jelas',
            instruction: legacyItem.photoCriteria || legacyItem.instruction || null,
            minPhotos: legacyItem.photoCount || 1,
            maxPhotos: Math.max(1, legacyItem.photoCount || 1),
            cameraOnly: true,
            isRequired: true,
            sortOrder: 1
          }
        });
      }
    }

    if (clonedAndShouldPublish) {
      return publishChecklistVersion(targetVersion.id, actorId, client);
    }
    return targetVersion;
  } catch (err) {
    console.warn('[CHECKLIST_SYNC] Non-fatal sync warning:', err.message);
    return null;
  }
}

module.exports = {
  DEFAULT_CATEGORIES,
  DEFAULT_OVERVIEW_PHOTOS,
  INCLUDE_VERSION_FULL,
  ensureDefaultCategories,
  ensureBaselineChecklistTemplate,
  getActivePublishedChecklist,
  createDraftFromVersion,
  assertVersionIsDraft,
  publishChecklistVersion,
  syncLegacyItemToBaselineVersion,
  logChecklistAudit
};
