const express = require('express');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const prisma = require('../config/prisma');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const {
  parseEvidenceMultipart,
  processEvidenceImage,
  writeEvidenceFilesToDisk,
  resolveSafeEvidencePath,
  computeHammingDistance
} = require('../middleware/evidenceUpload');
const {
  checklistCategorySchema,
  checklistTemplateSchema,
  checklistItemVersionSchema,
  checklistCriterionSchema,
  checklistPhotoRequirementSchema,
  createInspectionSessionSchema,
  updateSessionItemSchema,
  finalizeInspectionSchema,
  smartGeneratorSchema,
  beforeAfterCompareSchema
} = require('../validators/diisSchemas');
const {
  INCLUDE_VERSION_FULL,
  ensureDefaultCategories,
  ensureBaselineChecklistTemplate,
  getActivePublishedChecklist,
  createDraftFromVersion,
  assertVersionIsDraft,
  publishChecklistVersion,
  logChecklistAudit
} = require('../services/checklistVersionService');
const {
  recalculateSessionProgress,
  createInspectionSession,
  finalizeInspectionSession
} = require('../services/inspectionSessionService');
const { enqueueEvidenceValidation, DEFAULT_MAX_RETRIES } = require('../services/inspectionQueueService');
const { getActiveProvider, getProviderStatus } = require('../services/aiVision/aiProviderRegistry');
const { getAiInspectionAnalytics } = require('../services/diisAnalyticsService');
const { compareBeforeAndAfterEvidence } = require('../services/beforeAfterService');
const { getDiisReportSummary, exportDiisPdf } = require('../controllers/diisReportController');

const aiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Terlalu banyak permintaan upload/validasi AI, silakan coba lagi sebentar.' }
});

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];
const OFFICER_ROLES = ['PENGAWAS', 'ADMIN', 'SUPER_ADMIN'];
const AMT_ROLES = ['AMT', 'USER'];

function isAmtUser(user) {
  return AMT_ROLES.includes(user?.role);
}

function formatEvidenceDto(ev) {
  if (!ev) return ev;
  return {
    ...ev,
    fileUrls: {
      original: `/api/diis/evidences/${ev.id}/file?variant=original`,
      preview: `/api/diis/evidences/${ev.id}/file?variant=preview`,
      thumb: `/api/diis/evidences/${ev.id}/file?variant=thumb`
    }
  };
}

// ============================================================================
// 1. CHECKLIST CATEGORIES
// ============================================================================
router.get('/categories', authenticateToken, async (req, res) => {
  try {
    const categories = await ensureDefaultCategories(prisma);
    res.json({ success: true, categories });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/categories', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const { error, value } = checklistCategorySchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const existing = await prisma.checklistCategory.findUnique({ where: { code: value.code } });
    if (existing) return res.status(409).json({ error: `Kategori '${value.code}' sudah ada.` });

    const category = await prisma.checklistCategory.create({ data: value });
    await logChecklistAudit(prisma, req.user.id, 'CREATE_CHECKLIST_CATEGORY', category.id, value);
    res.status(201).json({ success: true, category });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/categories/:id', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const { error, value } = checklistCategorySchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const category = await prisma.checklistCategory.update({
      where: { id: req.params.id },
      data: value
    });
    await logChecklistAudit(prisma, req.user.id, 'UPDATE_CHECKLIST_CATEGORY', category.id, value);
    res.json({ success: true, category });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// 2. CHECKLIST TEMPLATES, VERSIONING, CRITERIA & PHOTO REQUIREMENTS
// ============================================================================
router.get('/checklists/active', async (req, res) => {
  try {
    const { vehicleType, processType, templateId } = req.query;
    const version = await getActivePublishedChecklist({
      vehicleType: vehicleType || null,
      processType: processType || 'ALL',
      templateId: templateId || null
    });
    res.json({ success: true, version });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/checklists/templates', authenticateToken, authorizeRole(OFFICER_ROLES), async (req, res) => {
  try {
    await ensureBaselineChecklistTemplate(prisma, req.user.id);
    const templates = await prisma.checklistTemplate.findMany({
      where: { isArchived: false },
      orderBy: { createdAt: 'asc' },
      include: {
        versions: {
          orderBy: { versionNumber: 'desc' },
          select: {
            id: true,
            versionNumber: true,
            status: true,
            title: true,
            publishedAt: true,
            archivedAt: true,
            createdAt: true
          }
        }
      }
    });
    res.json({ success: true, templates });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/checklists/templates', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const { error, value } = checklistTemplateSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const code = value.code || `TPL_${Date.now()}`;
    const result = await prisma.$transaction(async (tx) => {
      const template = await tx.checklistTemplate.create({
        data: {
          ...value,
          code,
          createdById: req.user.id
        }
      });
      const initialDraft = await tx.checklistVersion.create({
        data: {
          templateId: template.id,
          versionNumber: 1,
          status: 'DRAFT',
          title: `Draft v1 - ${value.name}`,
          createdById: req.user.id
        }
      });
      return { template, draftVersion: initialDraft };
    });

    await logChecklistAudit(prisma, req.user.id, 'CREATE_CHECKLIST_TEMPLATE', result.template.id, value);
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/checklists/versions', authenticateToken, authorizeRole(OFFICER_ROLES), async (req, res) => {
  try {
    await ensureBaselineChecklistTemplate(prisma, req.user.id);
    const where = req.query.templateId ? { templateId: req.query.templateId } : {};
    const versions = await prisma.checklistVersion.findMany({
      where,
      orderBy: [{ versionNumber: 'desc' }, { createdAt: 'desc' }],
      include: {
        template: { select: { id: true, code: true, name: true, vehicleType: true } },
        _count: { select: { items: true, inspectionSessions: true, handovers: true } }
      }
    });
    res.json({ success: true, versions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/checklists/versions/:versionId', authenticateToken, async (req, res) => {
  try {
    const version = await prisma.checklistVersion.findUnique({
      where: { id: req.params.versionId },
      include: INCLUDE_VERSION_FULL
    });
    if (!version) return res.status(404).json({ error: 'Versi checklist tidak ditemukan.' });
    res.json({ success: true, version });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/checklists/versions/:versionId/draft', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const draft = await createDraftFromVersion(req.params.versionId, req.user.id, req.body || {});
    res.status(201).json({ success: true, version: draft });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.put('/checklists/versions/:versionId/draft', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    await assertVersionIsDraft(req.params.versionId);
    const updated = await prisma.checklistVersion.update({
      where: { id: req.params.versionId },
      data: {
        title: req.body.title !== undefined ? String(req.body.title) : undefined,
        notes: req.body.notes !== undefined ? String(req.body.notes) : undefined
      },
      include: INCLUDE_VERSION_FULL
    });
    await logChecklistAudit(prisma, req.user.id, 'UPDATE_CHECKLIST_DRAFT', updated.id, req.body);
    res.json({ success: true, version: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/checklists/versions/:versionId/publish', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const published = await publishChecklistVersion(req.params.versionId, req.user.id);
    res.json({ success: true, version: published });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Checklist Items inside DRAFT version
router.post('/checklists/versions/:versionId/items', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    await assertVersionIsDraft(req.params.versionId);
    const { error, value } = checklistItemVersionSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const code = value.code || `ITM-${Date.now().toString(36).toUpperCase()}`;
    const item = await prisma.checklistItemVersion.create({
      data: {
        ...value,
        versionId: req.params.versionId,
        code,
        severity: value.category === 'B' ? '-' : value.severity
      },
      include: { criteria: true, photoRequirements: true }
    });
    await logChecklistAudit(prisma, req.user.id, 'CREATE_CHECKLIST_ITEM_VERSION', item.id, value);
    res.status(201).json({ success: true, item });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.put('/checklists/items/:itemVersionId', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const existing = await prisma.checklistItemVersion.findUnique({ where: { id: req.params.itemVersionId } });
    if (!existing) return res.status(404).json({ error: 'Item versi checklist tidak ditemukan.' });
    await assertVersionIsDraft(existing.versionId);

    const { error, value } = checklistItemVersionSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const updated = await prisma.checklistItemVersion.update({
      where: { id: existing.id },
      data: {
        ...value,
        code: value.code || existing.code,
        severity: value.category === 'B' ? '-' : value.severity
      },
      include: { criteria: true, photoRequirements: true }
    });
    await logChecklistAudit(prisma, req.user.id, 'UPDATE_CHECKLIST_ITEM_VERSION', updated.id, value);
    res.json({ success: true, item: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.delete('/checklists/items/:itemVersionId', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const existing = await prisma.checklistItemVersion.findUnique({ where: { id: req.params.itemVersionId } });
    if (!existing) return res.status(404).json({ error: 'Item versi checklist tidak ditemukan.' });
    await assertVersionIsDraft(existing.versionId);

    await prisma.checklistItemVersion.delete({ where: { id: existing.id } });
    await logChecklistAudit(prisma, req.user.id, 'DELETE_CHECKLIST_ITEM_VERSION', existing.id, { name: existing.name });
    res.json({ success: true, message: 'Item berhasil dihapus dari draft.' });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Checklist Criteria (AI Rule Builder) inside DRAFT version
router.post('/items/:itemVersionId/criteria', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const item = await prisma.checklistItemVersion.findUnique({ where: { id: req.params.itemVersionId } });
    if (!item) return res.status(404).json({ error: 'Item checklist tidak ditemukan.' });
    await assertVersionIsDraft(item.versionId);

    const { error, value } = checklistCriterionSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const criterion = await prisma.checklistCriterion.create({
      data: {
        ...value,
        itemVersionId: item.id
      }
    });
    await logChecklistAudit(prisma, req.user.id, 'CREATE_AI_CRITERION', criterion.id, value);
    res.status(201).json({ success: true, criterion });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.put('/criteria/:criterionId', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const existing = await prisma.checklistCriterion.findUnique({
      where: { id: req.params.criterionId },
      include: { itemVersion: true }
    });
    if (!existing) return res.status(404).json({ error: 'Kriteria AI tidak ditemukan.' });
    await assertVersionIsDraft(existing.itemVersion.versionId);

    const { error, value } = checklistCriterionSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const updated = await prisma.checklistCriterion.update({
      where: { id: existing.id },
      data: value
    });
    await logChecklistAudit(prisma, req.user.id, 'UPDATE_AI_CRITERION', updated.id, value);
    res.json({ success: true, criterion: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.delete('/criteria/:criterionId', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const existing = await prisma.checklistCriterion.findUnique({
      where: { id: req.params.criterionId },
      include: { itemVersion: true }
    });
    if (!existing) return res.status(404).json({ error: 'Kriteria AI tidak ditemukan.' });
    await assertVersionIsDraft(existing.itemVersion.versionId);

    const archived = await prisma.checklistCriterion.update({
      where: { id: existing.id },
      data: { isArchived: true, isActive: false }
    });
    await logChecklistAudit(prisma, req.user.id, 'ARCHIVE_AI_CRITERION', archived.id, { name: archived.name });
    res.json({ success: true, criterion: archived });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// Photo Requirements Builder inside DRAFT version
router.post('/items/:itemVersionId/photo-requirements', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const item = await prisma.checklistItemVersion.findUnique({ where: { id: req.params.itemVersionId } });
    if (!item) return res.status(404).json({ error: 'Item checklist tidak ditemukan.' });
    await assertVersionIsDraft(item.versionId);

    const { error, value } = checklistPhotoRequirementSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const requirement = await prisma.checklistPhotoRequirement.create({
      data: {
        ...value,
        itemVersionId: item.id
      }
    });
    await logChecklistAudit(prisma, req.user.id, 'CREATE_PHOTO_REQUIREMENT', requirement.id, value);
    res.status(201).json({ success: true, requirement });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.put('/photo-requirements/:reqId', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const existing = await prisma.checklistPhotoRequirement.findUnique({
      where: { id: req.params.reqId },
      include: { itemVersion: true }
    });
    if (!existing) return res.status(404).json({ error: 'Persyaratan foto tidak ditemukan.' });
    await assertVersionIsDraft(existing.itemVersion.versionId);

    const { error, value } = checklistPhotoRequirementSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const updated = await prisma.checklistPhotoRequirement.update({
      where: { id: existing.id },
      data: value
    });
    await logChecklistAudit(prisma, req.user.id, 'UPDATE_PHOTO_REQUIREMENT', updated.id, value);
    res.json({ success: true, requirement: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.delete('/photo-requirements/:reqId', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const existing = await prisma.checklistPhotoRequirement.findUnique({
      where: { id: req.params.reqId },
      include: { itemVersion: true }
    });
    if (!existing) return res.status(404).json({ error: 'Persyaratan foto tidak ditemukan.' });
    await assertVersionIsDraft(existing.itemVersion.versionId);

    await prisma.checklistPhotoRequirement.delete({ where: { id: existing.id } });
    await logChecklistAudit(prisma, req.user.id, 'DELETE_PHOTO_REQUIREMENT', existing.id, { label: existing.label });
    res.json({ success: true, message: 'Persyaratan foto berhasil dihapus dari draft.' });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// ============================================================================
// 3. SMART CHECKLIST GENERATOR (STAGE 11)
// ============================================================================
router.post('/smart-generator', authenticateToken, authorizeRole(ADMIN_ROLES), aiRateLimiter, async (req, res) => {
  try {
    const { error, value } = smartGeneratorSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const provider = getActiveProvider();
    const status = provider.getStatus();
    if (!status.available) {
      return res.status(503).json({
        error: status.reason || 'AI Vision provider belum dikonfigurasi. Tidak dapat menjalankan Smart Checklist Generator.',
        code: 'AI_PROVIDER_UNAVAILABLE',
        providerStatus: status
      });
    }

    const generated = await provider.generateChecklistDraft(value);

    let savedDraftItem = null;
    if (value.saveAsDraft && value.versionId) {
      await assertVersionIsDraft(value.versionId);
      savedDraftItem = await prisma.$transaction(async (tx) => {
        const createdItem = await tx.checklistItemVersion.create({
          data: {
            versionId: value.versionId,
            code: `AI-${Date.now().toString(36).toUpperCase()}`,
            category: generated.category || value.category,
            name: generated.itemName || value.prompt,
            description: generated.description || null,
            severity: (generated.category || value.category) === 'B' ? '-' : (generated.severity || value.severity),
            instruction: generated.instruction || null,
            appliesToType: value.appliesToType || 'ALL',
            vehicleType: value.vehicleType || null,
            itemKind: 'CHECKLIST_ITEM',
            isRequired: true,
            isActive: true,
            aiValidationEnabled: true,
            maxRetries: 3
          }
        });

        for (let idx = 0; idx < (generated.photoRequirements || []).length; idx++) {
          const pr = generated.photoRequirements[idx];
          await tx.checklistPhotoRequirement.create({
            data: {
              itemVersionId: createdItem.id,
              label: pr.label || `Foto ${generated.itemName || 'Objek'}`,
              requiredAngle: pr.requiredAngle || 'Tampak Jelas',
              instruction: pr.instruction || null,
              minPhotos: pr.minPhotos || 1,
              maxPhotos: pr.maxPhotos || 1,
              cameraOnly: pr.cameraOnly !== false,
              isRequired: pr.isRequired !== false,
              sortOrder: idx + 1
            }
          });
        }

        for (let idx = 0; idx < (generated.criteria || []).length; idx++) {
          const crit = generated.criteria[idx];
          await tx.checklistCriterion.create({
            data: {
              itemVersionId: createdItem.id,
              name: crit.name || `Kriteria ${idx + 1}`,
              description: crit.description || null,
              validationType: ['VISUAL', 'OCR', 'DATABASE_MATCH', 'MEASUREMENT'].includes(crit.validationType)
                ? crit.validationType
                : 'VISUAL',
              photoInstruction: crit.photoInstruction || null,
              requiredObjects: crit.requiredObjects || [],
              requiredVisibleParts: crit.requiredVisibleParts || [],
              qualityStandards: crit.qualityStandards || { requireFullObject: true },
              ocrRules: crit.ocrRules || null,
              matchField: crit.matchField || null,
              isRequired: crit.isRequired !== false,
              confidenceThreshold: Number(crit.confidenceThreshold || 0.75),
              sortOrder: idx + 1
            }
          });
        }

        return tx.checklistItemVersion.findUnique({
          where: { id: createdItem.id },
          include: { criteria: true, photoRequirements: true }
        });
      });

      await logChecklistAudit(prisma, req.user.id, 'SMART_GENERATOR_DRAFT_CREATED', savedDraftItem.id, {
        prompt: value.prompt,
        versionId: value.versionId
      });
    }

    res.status(savedDraftItem ? 201 : 200).json({
      success: true,
      generatedDraft: generated,
      savedDraftItem
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// ============================================================================
// 4. INSPECTION SESSIONS & AUTOMATIC PROGRESS STATE MACHINE
// ============================================================================
router.post('/sessions', authenticateToken, async (req, res) => {
  try {
    const { error, value } = createInspectionSessionSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const session = await createInspectionSession({
      userId: req.user.id,
      userRole: req.user.role,
      ...value
    });
    res.status(201).json({ success: true, session });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      error: err.message,
      ...(err.requireScan ? { requireScan: true } : {})
    });
  }
});

router.get('/sessions', authenticateToken, async (req, res) => {
  try {
    const where = isAmtUser(req.user) ? { userId: req.user.id } : {};
    if (req.query.status) where.status = req.query.status;
    if (req.query.noPolisi) where.noPolisi = req.query.noPolisi;

    const sessions = await prisma.inspectionSession.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Math.min(100, Number(req.query.limit || 30)),
      include: {
        vehicle: { select: { id: true, noPolisi: true, jenisKendaraan: true, status: true } },
        checklistVersion: { select: { id: true, versionNumber: true, status: true } },
        user: { select: { id: true, name: true, role: true } }
      }
    });
    res.json({ success: true, sessions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/sessions/:sessionId', authenticateToken, async (req, res) => {
  try {
    const session = await recalculateSessionProgress(req.params.sessionId);
    if (!session) return res.status(404).json({ error: 'Sesi inspeksi tidak ditemukan.' });
    if (isAmtUser(req.user) && session.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak: Anda tidak berwenang melihat sesi milik pengguna lain.' });
    }
    res.json({
      success: true,
      session: {
        ...session,
        evidences: (session.evidences || []).map(formatEvidenceDto)
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/sessions/:sessionId/progress', authenticateToken, async (req, res) => {
  try {
    const session = await recalculateSessionProgress(req.params.sessionId);
    if (!session) return res.status(404).json({ error: 'Sesi inspeksi tidak ditemukan.' });
    if (isAmtUser(req.user) && session.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    res.json({
      success: true,
      progress: {
        sessionId: session.id,
        status: session.status,
        progressPercent: session.progressPercent,
        requiredItemsCount: session.requiredItemsCount,
        completedItemsCount: session.completedItemsCount,
        rejectedItemsCount: session.rejectedItemsCount,
        pendingItemsCount: session.pendingItemsCount,
        canFinalize: session.status === 'READY_TO_FINALIZE'
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/sessions/:sessionId/status', authenticateToken, async (req, res) => {
  try {
    const session = await recalculateSessionProgress(req.params.sessionId);
    if (!session) return res.status(404).json({ error: 'Sesi inspeksi tidak ditemukan.' });
    if (isAmtUser(req.user) && session.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    res.json({
      success: true,
      status: session.status,
      progressPercent: session.progressPercent,
      finalizedAt: session.finalizedAt,
      handoverId: session.handoverId
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/sessions/:sessionId/items/:itemVersionId', authenticateToken, async (req, res) => {
  try {
    const { error, value } = updateSessionItemSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const session = await prisma.inspectionSession.findUnique({ where: { id: req.params.sessionId } });
    if (!session) return res.status(404).json({ error: 'Sesi inspeksi tidak ditemukan.' });
    if (isAmtUser(req.user) && session.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    if (session.handoverId) {
      return res.status(409).json({ error: 'Sesi inspeksi sudah difinalisasi dan terkunci.' });
    }

    const sessionItem = await prisma.inspectionSessionItem.findUnique({
      where: {
        sessionId_itemVersionId: {
          sessionId: session.id,
          itemVersionId: req.params.itemVersionId
        }
      }
    });
    if (!sessionItem) return res.status(404).json({ error: 'Item sesi inspeksi tidak ditemukan.' });

    await prisma.inspectionSessionItem.update({
      where: { id: sessionItem.id },
      data: {
        isGood: value.isGood,
        notes: value.notes !== undefined ? value.notes : sessionItem.notes
      }
    });

    const refreshed = await recalculateSessionProgress(session.id);
    res.json({ success: true, session: refreshed });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sessions/:sessionId/finalize', authenticateToken, async (req, res) => {
  try {
    const { error, value } = finalizeInspectionSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const result = await finalizeInspectionSession(req.params.sessionId, {
      userId: req.user.id,
      userRole: req.user.role,
      payload: value
    });

    res.status(result.idempotentReplay ? 200 : 201).json({
      success: true,
      ...result
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.get('/sessions/:sessionId/finalization-status', authenticateToken, async (req, res) => {
  try {
    const session = await prisma.inspectionSession.findUnique({
      where: { id: req.params.sessionId },
      select: { id: true, userId: true, status: true, handoverId: true, finalizedAt: true, progressPercent: true }
    });
    if (!session) return res.status(404).json({ error: 'Sesi inspeksi tidak ditemukan.' });
    if (isAmtUser(req.user) && session.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    res.json({ success: true, finalization: session });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// 5. PER-ITEM EVIDENCE UPLOAD, RETAKE, AI VALIDATION & PRIVATE SERVING
// ============================================================================
async function handleEvidenceUpload(req, res, { isRetake = false } = {}) {
  let targetEvidenceOld = null;
  let session = null;

  if (isRetake) {
    targetEvidenceOld = await prisma.inspectionEvidence.findUnique({
      where: { id: req.params.evidenceId },
      include: { session: true }
    });
    if (!targetEvidenceOld) {
      return res.status(404).json({ error: 'Bukti foto sebelumnya tidak ditemukan.' });
    }
    session = targetEvidenceOld.session;
  } else {
    session = await prisma.inspectionSession.findUnique({
      where: { id: req.params.sessionId }
    });
    if (!session) {
      return res.status(404).json({ error: 'Sesi inspeksi tidak ditemukan.' });
    }
  }

  if (isAmtUser(req.user) && session.userId !== req.user.id) {
    return res.status(403).json({ error: 'Akses ditolak: Anda tidak berwenang mengunggah foto pada sesi pengguna lain.' });
  }
  if (session.handoverId) {
    return res.status(409).json({ error: 'Sesi inspeksi sudah difinalisasi.' });
  }

  const itemVersionId = isRetake ? targetEvidenceOld.itemVersionId : req.body.itemVersionId;
  if (!itemVersionId) {
    return res.status(400).json({ error: 'itemVersionId wajib disertakan.' });
  }

  const itemVersion = await prisma.checklistItemVersion.findUnique({
    where: { id: itemVersionId },
    include: { photoRequirements: true }
  });
  if (!itemVersion || itemVersion.versionId !== session.checklistVersionId) {
    return res.status(400).json({ error: 'itemVersionId tidak sesuai dengan versi checklist pada sesi ini.' });
  }

  const sessionItem = await prisma.inspectionSessionItem.findUnique({
    where: {
      sessionId_itemVersionId: { sessionId: session.id, itemVersionId: itemVersion.id }
    }
  });

  const processed = await processEvidenceImage(req.file);

  // Deteksi potensi duplikasi (SHA-256 identik atau dHash jarak <= 4 pada sesi ini / kendaraan ini)
  const existingEvs = await prisma.inspectionEvidence.findMany({
    where: {
      sessionId: session.id,
      isActive: true,
      ...(isRetake && targetEvidenceOld ? { id: { not: targetEvidenceOld.id } } : {})
    },
    select: { id: true, sha256Hash: true, perceptualHash: true, itemVersionId: true }
  });

  let duplicateOfId = null;
  for (const prev of existingEvs) {
    if (prev.sha256Hash === processed.sha256Hash) {
      duplicateOfId = prev.id;
      break;
    }
    if (processed.perceptualHash && prev.perceptualHash && prev.itemVersionId !== itemVersion.id) {
      if (computeHammingDistance(processed.perceptualHash, prev.perceptualHash) <= 4) {
        duplicateOfId = prev.id;
        break;
      }
    }
  }

  await writeEvidenceFilesToDisk(processed);

  const initialStatus = itemVersion.aiValidationEnabled ? 'PROCESSING' : 'VALID';
  const initialFinding = itemVersion.aiValidationEnabled ? null : 'PASS';
  const photoRequirementId = isRetake
    ? targetEvidenceOld.photoRequirementId
    : (req.body.photoRequirementId || itemVersion.photoRequirements?.[0]?.id || null);
  const angle = isRetake
    ? targetEvidenceOld.angle
    : (req.body.angle || itemVersion.photoRequirements?.[0]?.requiredAngle || null);
  const partName = isRetake
    ? targetEvidenceOld.partName
    : (req.body.partName || itemVersion.name);

  const captureTs = req.body.captureTimestamp ? new Date(req.body.captureTimestamp) : null;
  const createdEvidence = await prisma.$transaction(async (tx) => {
    const newEv = await tx.inspectionEvidence.create({
      data: {
        sessionId: session.id,
        sessionItemId: sessionItem?.id || null,
        itemVersionId: itemVersion.id,
        photoRequirementId,
        userId: req.user.id,
        vehicleId: session.vehicleId,
        noPolisi: session.noPolisi,
        partName,
        angle,
        originalFileKey: processed.originalFileKey,
        previewFileKey: processed.previewFileKey,
        thumbFileKey: processed.thumbFileKey,
        mimeType: processed.mimeType,
        originalMimeType: processed.originalMimeType,
        originalSizeBytes: processed.originalSizeBytes,
        sha256Hash: processed.sha256Hash,
        perceptualHash: processed.perceptualHash,
        isDuplicateSuspect: Boolean(duplicateOfId),
        duplicateOfEvidenceId: duplicateOfId,
        captureTimestamp: (captureTs && !isNaN(captureTs.getTime())) ? captureTs : null,
        gpsLat: req.body.gpsLat !== undefined && req.body.gpsLat !== '' ? parseFloat(req.body.gpsLat) : null,
        gpsLng: req.body.gpsLng !== undefined && req.body.gpsLng !== '' ? parseFloat(req.body.gpsLng) : null,
        gpsAddress: req.body.gpsAddress || null,
        validationStatus: initialStatus,
        inspectionFinding: initialFinding,
        isActive: true
      }
    });

    if (isRetake && targetEvidenceOld) {
      await tx.inspectionEvidence.update({
        where: { id: targetEvidenceOld.id },
        data: { isActive: false, supersededByEvidenceId: newEv.id }
      });
      if (sessionItem) {
        await tx.inspectionSessionItem.update({
          where: { id: sessionItem.id },
          data: { retakeCount: { increment: 1 } }
        });
      }
    }

    await tx.auditLog.create({
      data: {
        userId: req.user.id,
        action: isRetake ? 'RETAKE_INSPECTION_EVIDENCE' : 'UPLOAD_INSPECTION_EVIDENCE',
        actionType: 'EVIDENCE',
        actionId: newEv.id,
        noPolisi: session.noPolisi,
        details: JSON.stringify({
          sessionId: session.id,
          itemVersionId: itemVersion.id,
          sha256Hash: processed.sha256Hash,
          isDuplicateSuspect: Boolean(duplicateOfId),
          aiValidationEnabled: itemVersion.aiValidationEnabled
        })
      }
    });

    return newEv;
  });

  if (itemVersion.aiValidationEnabled) {
    await enqueueEvidenceValidation(createdEvidence.id, {
      attemptNumber: 1,
      maxRetries: itemVersion.maxRetries || DEFAULT_MAX_RETRIES,
      immediateInTest: req.body.syncValidation === 'true' || req.body.syncValidation === true
    });
  } else {
    await recalculateSessionProgress(session.id);
  }

  const latestEv = await prisma.inspectionEvidence.findUnique({
    where: { id: createdEvidence.id },
    include: {
      validationResults: { orderBy: { createdAt: 'desc' }, take: 1 },
      validationAttempts: { orderBy: { attemptNumber: 'asc' } }
    }
  });

  return res.status(itemVersion.aiValidationEnabled ? 202 : 201).json({
    success: true,
    evidence: formatEvidenceDto(latestEv)
  });
}

router.post('/sessions/:sessionId/evidences', authenticateToken, aiRateLimiter, parseEvidenceMultipart, async (req, res) => {
  try {
    return await handleEvidenceUpload(req, res, { isRetake: false });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/evidences/:evidenceId/retake', authenticateToken, aiRateLimiter, parseEvidenceMultipart, async (req, res) => {
  try {
    return await handleEvidenceUpload(req, res, { isRetake: true });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.post('/evidences/:evidenceId/retry-validation', authenticateToken, aiRateLimiter, async (req, res) => {
  try {
    const ev = await prisma.inspectionEvidence.findUnique({
      where: { id: req.params.evidenceId },
      include: { itemVersion: true, session: true }
    });
    if (!ev) return res.status(404).json({ error: 'Bukti foto tidak ditemukan.' });
    if (isAmtUser(req.user) && ev.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    if (!ev.isActive || ev.session?.handoverId) {
      return res.status(409).json({ error: 'Bukti sudah tidak aktif atau sesi telah difinalisasi.' });
    }
    if (ev.validationStatus === 'VALID') {
      return res.json({ success: true, evidence: formatEvidenceDto(ev), message: 'Bukti sudah VALID.' });
    }

    const maxRetries = ev.itemVersion?.maxRetries || DEFAULT_MAX_RETRIES;
    if (ev.retryCount >= maxRetries) {
      return res.status(409).json({
        error: `Batas maksimum percobaan AI (${maxRetries}x) telah tercapai. Silakan ambil foto ulang (retake).`,
        retryExhausted: true
      });
    }

    await enqueueEvidenceValidation(ev.id, {
      attemptNumber: ev.retryCount + 2,
      maxRetries,
      immediateInTest: req.body?.syncValidation === true || req.body?.syncValidation === 'true'
    });

    const refreshed = await prisma.inspectionEvidence.findUnique({
      where: { id: ev.id },
      include: {
        validationResults: { orderBy: { createdAt: 'desc' }, take: 1 },
        validationAttempts: { orderBy: { attemptNumber: 'asc' } }
      }
    });

    res.status(202).json({ success: true, evidence: formatEvidenceDto(refreshed) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/evidences/:evidenceId', authenticateToken, async (req, res) => {
  try {
    const ev = await prisma.inspectionEvidence.findUnique({
      where: { id: req.params.evidenceId },
      include: {
        itemVersion: { include: { criteria: true, photoRequirements: true } },
        validationResults: { orderBy: { createdAt: 'desc' } },
        validationAttempts: { orderBy: { attemptNumber: 'asc' } }
      }
    });
    if (!ev) return res.status(404).json({ error: 'Bukti foto tidak ditemukan.' });
    if (isAmtUser(req.user) && ev.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak: Anda hanya boleh mengakses bukti milik sendiri.' });
    }
    res.json({ success: true, evidence: formatEvidenceDto(ev) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/evidences/:evidenceId/status', authenticateToken, async (req, res) => {
  try {
    const ev = await prisma.inspectionEvidence.findUnique({
      where: { id: req.params.evidenceId },
      include: { validationResults: { orderBy: { createdAt: 'desc' }, take: 1 } }
    });
    if (!ev) return res.status(404).json({ error: 'Bukti foto tidak ditemukan.' });
    if (isAmtUser(req.user) && ev.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    res.json({
      success: true,
      evidenceId: ev.id,
      validationStatus: ev.validationStatus,
      inspectionFinding: ev.inspectionFinding,
      confidence: ev.confidence,
      rejectionReason: ev.rejectionReason,
      retakeInstructions: ev.retakeInstructions || [],
      damageIndications: ev.damageIndications || [],
      latestResult: ev.validationResults?.[0] || null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/evidences/:evidenceId/validation-attempts', authenticateToken, async (req, res) => {
  try {
    const ev = await prisma.inspectionEvidence.findUnique({
      where: { id: req.params.evidenceId },
      select: { id: true, userId: true }
    });
    if (!ev) return res.status(404).json({ error: 'Bukti foto tidak ditemukan.' });
    if (isAmtUser(req.user) && ev.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }
    const attempts = await prisma.validationAttempt.findMany({
      where: { evidenceId: ev.id },
      orderBy: { attemptNumber: 'asc' }
    });
    res.json({ success: true, attempts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Private Authenticated File Serving (Authorization Bearer ONLY, tolak token di query string)
router.get('/evidences/:evidenceId/file', authenticateToken, async (req, res) => {
  try {
    if (req.query.token) {
      return res.status(400).json({ error: 'Token tidak diizinkan dalam URL query string. Gunakan header Authorization Bearer.' });
    }

    const ev = await prisma.inspectionEvidence.findUnique({
      where: { id: req.params.evidenceId },
      select: {
        id: true,
        userId: true,
        originalFileKey: true,
        previewFileKey: true,
        thumbFileKey: true,
        mimeType: true,
        originalMimeType: true
      }
    });
    if (!ev) return res.status(404).json({ error: 'File bukti tidak ditemukan.' });

    if (isAmtUser(req.user) && ev.userId !== req.user.id) {
      return res.status(403).json({ error: 'Akses ditolak: Anda tidak berhak melihat bukti foto pengguna lain.' });
    }

    const variant = String(req.query.variant || 'preview').toLowerCase();
    let key = ev.previewFileKey || ev.originalFileKey;
    let contentType = ev.mimeType || 'image/webp';

    if (variant === 'thumb') {
      key = ev.thumbFileKey || ev.previewFileKey || ev.originalFileKey;
    } else if (variant === 'original') {
      key = ev.originalFileKey;
      contentType = ev.originalMimeType || 'image/jpeg';
    }

    const safePath = resolveSafeEvidencePath(key);
    if (!safePath || !fs.existsSync(safePath)) {
      return res.status(404).json({ error: 'File foto fisik tidak ditemukan.' });
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.sendFile(safePath);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// 6. AI PROVIDER STATUS, ANALYTICS, BEFORE/AFTER COMPARISON & REPORTS
// ============================================================================
router.get('/provider/status', authenticateToken, authorizeRole(OFFICER_ROLES), async (req, res) => {
  try {
    const status = getProviderStatus();
    res.json({ success: true, provider: status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/analytics', authenticateToken, authorizeRole(ADMIN_ROLES), async (req, res) => {
  try {
    const analytics = await getAiInspectionAnalytics({
      days: req.query.days,
      noPolisi: req.query.noPolisi || null
    });
    res.json({ success: true, analytics });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/comparisons', authenticateToken, authorizeRole(OFFICER_ROLES), aiRateLimiter, async (req, res) => {
  try {
    const { error, value } = beforeAfterCompareSchema.validate(req.body);
    if (error) return res.status(400).json({ error: error.details[0].message });

    const comparison = await compareBeforeAndAfterEvidence(
      value.beforeEvidenceId,
      value.afterEvidenceId,
      req.user.id
    );
    res.status(201).json({ success: true, comparison });
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

router.get('/vehicles/:noPolisi/comparisons', authenticateToken, authorizeRole(OFFICER_ROLES), async (req, res) => {
  try {
    const comparisons = await prisma.beforeAfterComparison.findMany({
      where: { noPolisi: decodeURIComponent(req.params.noPolisi) },
      orderBy: { createdAt: 'desc' },
      take: 25
    });
    res.json({ success: true, comparisons });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/reports/summary/:handoverId', authenticateToken, getDiisReportSummary);
router.get('/reports/pdf/:handoverId', authenticateToken, authorizeRole(ADMIN_ROLES), exportDiisPdf);

module.exports = router;
