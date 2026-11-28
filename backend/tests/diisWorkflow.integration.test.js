const fs = require('fs');
const path = require('path');
const request = require('supertest');
const sharp = require('sharp');

// Mock HANYA FCM push eksternal; seluruh database & Express route menggunakan MySQL digihandover_test
jest.mock('../src/config/firebase', () => ({
  admin: { apps: [] },
  sendPushNotification: jest.fn().mockResolvedValue(true)
}));

const app = require('../index');
const prisma = require('../src/config/prisma');
const TokenManager = require('../src/utils/TokenManager');
const scanTokenService = require('../src/services/scanTokenService');
const { setOverrideProvider } = require('../src/services/aiVision/aiProviderRegistry');
const { closeQueue } = require('../src/services/inspectionQueueService');
const { EVIDENCE_UPLOAD_DIR } = require('../src/middleware/evidenceUpload');

describe('DIIS End-to-End & Integration Tests (Real Express + MySQL digihandover_test)', () => {
  jest.setTimeout(45000);

  const runId = `DIIS_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const testNopol = `B ${Date.now().toString().slice(-4)} DI`;
  const testBarcode = `QR-${runId}`;

  let amt1;
  let amt2;
  let pengawas;
  let admin;

  let amt1Token;
  let amt2Token;
  let pengawasToken;
  let adminToken;

  let testVehicle;
  let testTemplateId;
  let publishedVersionId;
  let v1Item1Id;
  let v1Item1PhotoReqId;
  let v1OverviewFrontId;
  let v1CriterionId;

  const createdCategoryIds = [];
  const createdSessionIds = [];
  const createdHandoverIds = [];
  const createdFileKeys = [];

  function makeSession(suffix) {
    const now = new Date();
    return {
      activeSessionId: `S_${runId}_${suffix}`,
      sessionStartedAt: now,
      sessionLastActivityAt: now,
      sessionExpiresAt: new Date(now.getTime() + 3600 * 1000)
    };
  }

  function signToken(user) {
    return TokenManager.generateAccessToken({
      id: user.id,
      username: user.username,
      role: user.role,
      name: user.name,
      jabatan: user.jabatan,
      sessionId: user.activeSessionId
    });
  }

  async function makePng(r, g, b, width = 128, height = 128) {
    return sharp({
      create: { width, height, channels: 3, background: { r, g, b } }
    }).png().toBuffer();
  }

  beforeAll(async () => {
    amt1 = await prisma.user.create({
      data: {
        username: `diis_amt1_${runId}`,
        password: 'hashed_password_test',
        name: `AMT Satu ${runId}`,
        role: 'AMT',
        jabatan: 'AMT I',
        ...makeSession('AMT1')
      }
    });
    amt2 = await prisma.user.create({
      data: {
        username: `diis_amt2_${runId}`,
        password: 'hashed_password_test',
        name: `AMT Dua ${runId}`,
        role: 'AMT',
        jabatan: 'AMT II',
        ...makeSession('AMT2')
      }
    });
    pengawas = await prisma.user.create({
      data: {
        username: `diis_pgw_${runId}`,
        password: 'hashed_password_test',
        name: `Pengawas ${runId}`,
        role: 'PENGAWAS',
        jabatan: 'Pengawas HSSE',
        ...makeSession('PGW')
      }
    });
    admin = await prisma.user.create({
      data: {
        username: `diis_adm_${runId}`,
        password: 'hashed_password_test',
        name: `Admin ${runId}`,
        role: 'ADMIN',
        jabatan: 'Admin Ops',
        ...makeSession('ADM')
      }
    });

    amt1Token = signToken(amt1);
    amt2Token = signToken(amt2);
    pengawasToken = signToken(pengawas);
    adminToken = signToken(admin);

    testVehicle = await prisma.vehicle.create({
      data: {
        noPolisi: testNopol,
        barcode: testBarcode,
        jenisKendaraan: 'Truk Tangki 16 KL',
        brand: 'Hino',
        sealNumber: 'SL-998811',
        status: 'Standby'
      }
    });
  });

  afterEach(() => {
    setOverrideProvider(null);
  });

  afterAll(async () => {
    setOverrideProvider(null);
    await closeQueue().catch(() => {});

    for (const key of createdFileKeys) {
      if (!key) continue;
      const p = path.resolve(EVIDENCE_UPLOAD_DIR, path.basename(key));
      if (fs.existsSync(p)) {
        fs.unlinkSync(p);
      }
    }

    if (createdHandoverIds.length > 0) {
      await prisma.beforeAfterComparison.deleteMany({
        where: { noPolisi: testNopol }
      }).catch(() => {});
      await prisma.amtIssue.deleteMany({
        where: { handoverId: { in: createdHandoverIds } }
      }).catch(() => {});
      await prisma.issue.deleteMany({
        where: { handoverId: { in: createdHandoverIds } }
      }).catch(() => {});
      await prisma.photo.deleteMany({
        where: { handoverId: { in: createdHandoverIds } }
      }).catch(() => {});
    }

    if (createdSessionIds.length > 0) {
      const evs = await prisma.inspectionEvidence.findMany({
        where: { sessionId: { in: createdSessionIds } },
        select: { id: true, originalFileKey: true, previewFileKey: true, thumbFileKey: true }
      });
      for (const ev of evs) {
        for (const k of [ev.originalFileKey, ev.previewFileKey, ev.thumbFileKey]) {
          if (k) {
            const p = path.resolve(EVIDENCE_UPLOAD_DIR, path.basename(k));
            if (fs.existsSync(p)) fs.unlinkSync(p);
          }
        }
      }
      const evIds = evs.map(e => e.id);
      if (evIds.length > 0) {
        await prisma.beforeAfterComparison.deleteMany({
          where: {
            OR: [{ beforeEvidenceId: { in: evIds } }, { afterEvidenceId: { in: evIds } }]
          }
        }).catch(() => {});
        await prisma.validationAttempt.deleteMany({ where: { evidenceId: { in: evIds } } }).catch(() => {});
        await prisma.aiValidationResult.deleteMany({ where: { evidenceId: { in: evIds } } }).catch(() => {});
        await prisma.inspectionEvidence.deleteMany({ where: { id: { in: evIds } } }).catch(() => {});
      }
      await prisma.inspectionSessionItem.deleteMany({ where: { sessionId: { in: createdSessionIds } } }).catch(() => {});
      await prisma.inspectionSession.deleteMany({ where: { id: { in: createdSessionIds } } }).catch(() => {});
    }

    if (createdHandoverIds.length > 0) {
      await prisma.handoverItem.deleteMany({ where: { handoverId: { in: createdHandoverIds } } }).catch(() => {});
      await prisma.handover.deleteMany({ where: { id: { in: createdHandoverIds } } }).catch(() => {});
    }

    if (testTemplateId) {
      const versions = await prisma.checklistVersion.findMany({ where: { templateId: testTemplateId } });
      const vIds = versions.map(v => v.id);
      if (vIds.length > 0) {
        const items = await prisma.checklistItemVersion.findMany({ where: { versionId: { in: vIds } } });
        const iIds = items.map(i => i.id);
        if (iIds.length > 0) {
          await prisma.checklistCriterion.deleteMany({ where: { itemVersionId: { in: iIds } } }).catch(() => {});
          await prisma.checklistPhotoRequirement.deleteMany({ where: { itemVersionId: { in: iIds } } }).catch(() => {});
          await prisma.checklistItemVersion.deleteMany({ where: { id: { in: iIds } } }).catch(() => {});
        }
        await prisma.checklistTemplate.update({
          where: { id: testTemplateId },
          data: { activeVersionId: null }
        }).catch(() => {});
        await prisma.checklistVersion.deleteMany({ where: { id: { in: vIds } } }).catch(() => {});
      }
      await prisma.checklistTemplate.deleteMany({ where: { id: testTemplateId } }).catch(() => {});
    }

    if (createdCategoryIds.length > 0) {
      await prisma.checklistCategory.deleteMany({ where: { id: { in: createdCategoryIds } } }).catch(() => {});
    }

    await prisma.notification.deleteMany({
      where: { targetUserId: { in: [amt1.id, amt2.id, pengawas.id, admin.id] } }
    }).catch(() => {});
    await prisma.auditLog.deleteMany({
      where: { userId: { in: [amt1.id, amt2.id, pengawas.id, admin.id] } }
    }).catch(() => {});

    if (testVehicle) {
      await prisma.vehicle.delete({ where: { id: testVehicle.id } }).catch(() => {});
    }
    await prisma.user.deleteMany({
      where: { id: { in: [amt1.id, amt2.id, pengawas.id, admin.id] } }
    }).catch(() => {});

    await prisma.$disconnect();
  });

  test('1. Dynamic Category, Checklist Template, Draft, Criteria, Photo Req, Publish & Immutability', async () => {
    // AMT is blocked from Admin checklist authoring
    const forbiddenCat = await request(app)
      .post('/api/diis/categories')
      .set('Authorization', `Bearer ${amt1Token}`)
      .send({ code: `X_${runId}`, name: 'Illegal AMT Cat' });
    expect(forbiddenCat.status).toBe(403);

    // Admin creates custom category
    const catRes = await request(app)
      .post('/api/diis/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: `C_${runId.slice(-6)}`, name: 'Segel & Tangki', description: 'Kategori custom DIIS' });
    expect(catRes.status).toBe(201);
    createdCategoryIds.push(catRes.body.category.id);

    // Admin creates checklist template + initial DRAFT v1
    const tplRes = await request(app)
      .post('/api/diis/checklists/templates')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: `TPL_${runId}`, name: `Template DIIS ${runId}`, vehicleType: 'Truk Tangki 16 KL' });
    expect(tplRes.status).toBe(201);
    testTemplateId = tplRes.body.template.id;
    const draftId = tplRes.body.draftVersion.id;

    // Add 1 AI-validated checklist item + 1 overview photo requirement
    const itemRes = await request(app)
      .post(`/api/diis/checklists/versions/${draftId}/items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'REM-AI-1',
        category: 'A',
        name: 'Sistem Rem & Selang',
        severity: 'Major',
        itemKind: 'CHECKLIST_ITEM',
        isRequired: true,
        aiValidationEnabled: true,
        instruction: 'Foto jarak dekat selang rem & kampas'
      });
    expect(itemRes.status).toBe(201);
    v1Item1Id = itemRes.body.item.id;

    const critRes = await request(app)
      .post(`/api/diis/items/${v1Item1Id}/criteria`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Kebocoran & Keutuhan Selang Rem',
        validationType: 'VISUAL',
        photoInstruction: 'Pastikan foto menampilkan selang rem secara fokus tanpa kebocoran.',
        isRequired: true,
        confidenceThreshold: 0.75
      });
    expect(critRes.status).toBe(201);
    v1CriterionId = critRes.body.criterion.id;

    const photoReqRes = await request(app)
      .post(`/api/diis/items/${v1Item1Id}/photo-requirements`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        label: 'Foto Selang Rem',
        requiredAngle: 'Close-Up Bawah Chasis',
        instruction: 'Arahkan kamera ke bagian rem & selang',
        minPhotos: 1,
        maxPhotos: 2,
        cameraOnly: true,
        isRequired: true
      });
    expect(photoReqRes.status).toBe(201);
    v1Item1PhotoReqId = photoReqRes.body.requirement.id;

    const overviewRes = await request(app)
      .post(`/api/diis/checklists/versions/${draftId}/items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'OV-DEPAN',
        category: 'OVERVIEW',
        name: 'Foto Sisi Depan',
        severity: '-',
        itemKind: 'OVERVIEW_PHOTO',
        isRequired: true,
        aiValidationEnabled: true,
        instruction: 'Foto tampak depan mobil tangki memperlihatkan plat nomor'
      });
    expect(overviewRes.status).toBe(201);
    v1OverviewFrontId = overviewRes.body.item.id;

    await request(app)
      .post(`/api/diis/items/${v1OverviewFrontId}/photo-requirements`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        label: 'Tampak Depan',
        requiredAngle: 'Tampak Depan',
        minPhotos: 1,
        maxPhotos: 1,
        cameraOnly: true,
        isRequired: true
      });

    // Publish DRAFT v1 -> PUBLISHED
    const pubRes = await request(app)
      .post(`/api/diis/checklists/versions/${draftId}/publish`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.version.status).toBe('PUBLISHED');
    publishedVersionId = pubRes.body.version.id;

    // Immutability check: mutating PUBLISHED version directly MUST be rejected (409)
    const mutatePub = await request(app)
      .post(`/api/diis/checklists/versions/${publishedVersionId}/items`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'ILLEGAL', category: 'A', name: 'Blocked Edit' });
    expect(mutatePub.status).toBe(409);

    // Smart Generator honors real provider availability (unconfigured without GEMINI_API_KEY -> 503), then works with configured provider
    const origGemini = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const unconfGen = await request(app)
      .post('/api/diis/smart-generator')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ prompt: 'Inspeksi segel bottom loading', category: 'A', saveAsDraft: false });
    expect(unconfGen.status).toBe(503);
    if (origGemini !== undefined) process.env.GEMINI_API_KEY = origGemini;

    setOverrideProvider({
      name: 'mock-gemini',
      getStatus: () => ({ provider: 'mock-gemini', available: true, model: 'gemini-test' }),
      generateChecklistDraft: async ({ prompt }) => ({
        itemName: `Cek ${prompt}`,
        category: 'A',
        severity: 'Major',
        description: 'Draft hasil AI',
        instruction: 'Foto segel bottom loading',
        photoRequirements: [{ label: 'Foto Segel', requiredAngle: 'Close-Up', minPhotos: 1 }],
        criteria: [{ name: 'Segel Utuh', validationType: 'VISUAL', promptRule: 'Segel terpasang rapi', confidenceThreshold: 0.8 }]
      })
    });

    const draftClone = await request(app)
      .post(`/api/diis/checklists/versions/${publishedVersionId}/draft`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Draft v2 Test' });
    expect(draftClone.status).toBe(201);

    const smartGenRes = await request(app)
      .post('/api/diis/smart-generator')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        prompt: 'Segel Bottom Loading',
        versionId: draftClone.body.version.id,
        saveAsDraft: true
      });
    expect(smartGenRes.status).toBe(201);
    expect(smartGenRes.body.savedDraftItem.name).toContain('Segel Bottom Loading');
  });

  test('2. Inspection Session, Evidence Reject->Retake, AI_ERROR->Retry, Damage VALID+FAIL -> Auto Issue & Vehicle Maintenance, Ownership & Private File Security, Idempotent Finalization & Analytics', async () => {
    const scanToken = scanTokenService.issue(String(amt1.id), testVehicle.id, testNopol, 'mulai');

    // Create Inspection Session for AMT 1 pinned to publishedVersionId
    const sessRes = await request(app)
      .post('/api/diis/sessions')
      .set('Authorization', `Bearer ${amt1Token}`)
      .send({
        noPolisi: testNopol,
        scanToken,
        processType: 'mulai',
        checklistVersionId: publishedVersionId,
        idempotencyKey: `idem-${runId}`
      });
    expect(sessRes.status).toBe(201);
    const session = sessRes.body.session;
    createdSessionIds.push(session.id);
    expect(session.status).toBe('EVIDENCE_REQUIRED');

    // Anti-bypass on legacy /api/handovers when published checklist requires AI photo validation
    const bypassScan = scanTokenService.issue(String(amt1.id), testVehicle.id, testNopol, 'mulai');
    const bypassRes = await request(app)
      .post('/api/handovers')
      .set('Authorization', `Bearer ${amt1Token}`)
      .send({
        noPolisi: testNopol,
        shift: 'Shift 1',
        type: 'mulai',
        scanToken: bypassScan,
        locationLat: -7.6,
        locationLng: 109.1,
        items: [{ name: 'Sistem Rem & Selang', category: 'A', isGood: true, severity: 'Major' }],
        photos: [{ type: 'DEPAN', base64: 'data:image/png;base64,iVBORw0KGgo=' }]
      });
    expect(bypassRes.status).toBe(400);
    expect(bypassRes.body.requireInspectionSession).toBe(true);

    // Ownership isolation: AMT 2 cannot read or upload to AMT 1's session
    const amt2ReadSess = await request(app)
      .get(`/api/diis/sessions/${session.id}`)
      .set('Authorization', `Bearer ${amt2Token}`);
    expect(amt2ReadSess.status).toBe(403);

    const pngRemBlur = await makePng(120, 120, 120);
    const pngRemGoodFail = await makePng(200, 40, 40);
    const pngOverviewFront = await makePng(30, 130, 210);

    // Step A: Upload blurry photo -> AI rejects with BLUR & UNABLE_TO_ASSESS
    setOverrideProvider({
      name: 'mock-gemini',
      getStatus: () => ({ provider: 'mock-gemini', available: true, model: 'gemini-test' }),
      analyzeEvidence: async () => ({
        provider: 'mock-gemini',
        model: 'gemini-test',
        evidenceStatus: 'BLUR',
        confidence: 0.35,
        imageQuality: { isBlurry: true, summary: 'Foto rem terlalu buram.' },
        retakeInstructions: ['Dekatkan kamera dan pastikan fokus pada selang rem.']
      })
    });

    const uploadBlur = await request(app)
      .post(`/api/diis/sessions/${session.id}/evidences`)
      .set('Authorization', `Bearer ${amt1Token}`)
      .field('itemVersionId', v1Item1Id)
      .field('photoRequirementId', v1Item1PhotoReqId)
      .field('angle', 'Close-Up Bawah Chasis')
      .field('syncValidation', 'true')
      .attach('photo', pngRemBlur, 'rem_blur.png');

    expect(uploadBlur.status).toBe(202);
    const firstEvId = uploadBlur.body.evidence.id;
    expect(uploadBlur.body.evidence.validationStatus).toBe('BLUR');

    // Finalize must be rejected while photo is RETAKE_REQUIRED
    const blockedFin1 = await request(app)
      .post(`/api/diis/sessions/${session.id}/finalize`)
      .set('Authorization', `Bearer ${amt1Token}`)
      .send({ shift: 'Shift 1', locationLat: -7.6, locationLng: 109.1 });
    expect(blockedFin1.status).toBe(400);

    // Private Evidence File Security Checks
    const noTokenFile = await request(app).get(`/api/diis/evidences/${firstEvId}/file`);
    expect(noTokenFile.status).toBe(401);

    const queryTokenFile = await request(app)
      .get(`/api/diis/evidences/${firstEvId}/file?token=${amt1Token}`)
      .set('Authorization', `Bearer ${amt1Token}`);
    expect(queryTokenFile.status).toBe(400);

    const amt2File = await request(app)
      .get(`/api/diis/evidences/${firstEvId}/file`)
      .set('Authorization', `Bearer ${amt2Token}`);
    expect(amt2File.status).toBe(403);

    const amt1File = await request(app)
      .get(`/api/diis/evidences/${firstEvId}/file?variant=thumb`)
      .set('Authorization', `Bearer ${amt1Token}`);
    expect(amt1File.status).toBe(200);
    expect(amt1File.headers['content-type']).toContain('image/');

    // Step B: Retake photo, simulate AI_ERROR first (transient provider failure)
    setOverrideProvider({
      name: 'mock-gemini',
      getStatus: () => ({ provider: 'mock-gemini', available: true, model: 'gemini-test' }),
      analyzeEvidence: async () => {
        throw new Error('Simulated 504 AI Gateway Timeout');
      }
    });

    const retakeRes = await request(app)
      .post(`/api/diis/evidences/${firstEvId}/retake`)
      .set('Authorization', `Bearer ${amt1Token}`)
      .field('syncValidation', 'true')
      .attach('photo', pngRemGoodFail, 'rem_damaged_clear.png');
    expect(retakeRes.status).toBe(202);
    const secondEvId = retakeRes.body.evidence.id;
    expect(secondEvId).not.toBe(firstEvId);
    const oldEvAfterRetake = await prisma.inspectionEvidence.findUnique({ where: { id: firstEvId } });
    expect(oldEvAfterRetake.isActive).toBe(false);
    expect(oldEvAfterRetake.supersededByEvidenceId).toBe(secondEvId);
    const retakenSessItem = await prisma.inspectionSessionItem.findUnique({
      where: { sessionId_itemVersionId: { sessionId: session.id, itemVersionId: v1Item1Id } }
    });
    expect(retakenSessItem.retakeCount).toBe(1);
    expect(retakeRes.body.evidence.validationStatus).toBe('AI_ERROR');

    // Verify AI_ERROR blocks finalization (409) and cannot be accepted as VALID
    const blockedFinErr = await request(app)
      .post(`/api/diis/sessions/${session.id}/finalize`)
      .set('Authorization', `Bearer ${amt1Token}`)
      .send({ shift: 'Shift 1', locationLat: -7.6, locationLng: 109.1 });
    expect(blockedFinErr.status).toBe(409);

    // Step C: Retry AI Validation -> provider recovers & detects CLEAR PHOTO showing MAJOR DAMAGE (VALID + FAIL)
    setOverrideProvider({
      name: 'mock-gemini',
      getStatus: () => ({ provider: 'mock-gemini', available: true, model: 'gemini-test' }),
      analyzeEvidence: async () => ({
        provider: 'mock-gemini',
        model: 'gemini-test',
        evidenceStatus: 'VALID',
        confidence: 0.92,
        imageQuality: { isBlurry: false, isDarkOrOverexposed: false, isLowResolution: false, isOccluded: false },
        recognizedObjects: ['Selang Rem Bocor'],
        requiredViewStatus: { satisfied: true, missingParts: [] },
        checks: [{ criterionId: v1CriterionId, status: 'FAIL', confidence: 0.92, reason: 'Selang rem retak dan merembes.' }],
        damageDetections: [{ part: 'Selang Rem', severity: 'Major', description: 'Kebocoran selang rem utama', confidence: 0.91 }]
      })
    });

    const retryRes = await request(app)
      .post(`/api/diis/evidences/${secondEvId}/retry-validation`)
      .set('Authorization', `Bearer ${amt1Token}`)
      .send({ syncValidation: true });
    expect(retryRes.status).toBe(202);
    expect(retryRes.body.evidence.validationStatus).toBe('VALID');
    expect(retryRes.body.evidence.inspectionFinding).toBe('FAIL');

    // Step D: Mark item answer isGood=false & upload required Overview Photo
    await request(app)
      .put(`/api/diis/sessions/${session.id}/items/${v1Item1Id}`)
      .set('Authorization', `Bearer ${amt1Token}`)
      .send({ isGood: false, notes: 'Selang rem bocor terdeteksi AI & visual.' });

    setOverrideProvider({
      name: 'mock-gemini',
      getStatus: () => ({ provider: 'mock-gemini', available: true, model: 'gemini-test' }),
      analyzeEvidence: async () => ({
        provider: 'mock-gemini',
        model: 'gemini-test',
        evidenceStatus: 'VALID',
        confidence: 0.95,
        imageQuality: { isBlurry: false },
        requiredViewStatus: { satisfied: true, missingParts: [] },
        checks: [],
        damageDetections: []
      })
    });

    const ovUpload = await request(app)
      .post(`/api/diis/sessions/${session.id}/evidences`)
      .set('Authorization', `Bearer ${amt1Token}`)
      .field('itemVersionId', v1OverviewFrontId)
      .field('angle', 'Tampak Depan')
      .field('syncValidation', 'true')
      .attach('photo', pngOverviewFront, 'front.png');
    expect(ovUpload.status).toBe(202);
    const overviewEvId = ovUpload.body.evidence.id;
    expect(ovUpload.body.evidence.validationStatus).toBe('VALID');

    // Progress must now be 100% READY_TO_FINALIZE
    const progRes = await request(app)
      .get(`/api/diis/sessions/${session.id}/progress`)
      .set('Authorization', `Bearer ${amt1Token}`);
    expect(progRes.status).toBe(200);
    expect(progRes.body.progress.status).toBe('READY_TO_FINALIZE');
    expect(progRes.body.progress.progressPercent).toBe(100);

    // Step E: Finalize Session -> Handover + Issue + Vehicle Maintenance + Idempotency
    const finPayload = {
      shift: 'Shift 1',
      type: 'mulai',
      odoMeter: '125400',
      amt1: amt1.name,
      notes: 'Temuan selang rem bocor.',
      locationLat: -7.61875,
      locationLng: 109.14419,
      locationAddress: 'Cilacap, Jawa Tengah',
      idempotencyKey: `fin-${runId}`
    };

    const finRes1 = await request(app)
      .post(`/api/diis/sessions/${session.id}/finalize`)
      .set('Authorization', `Bearer ${amt1Token}`)
      .send(finPayload);
    expect(finRes1.status).toBe(201);
    const handoverId = finRes1.body.handover.id;
    createdHandoverIds.push(handoverId);
    expect(finRes1.body.handover.status).toBe('Ada Masalah');
    expect(finRes1.body.handover.checklistVersionId).toBe(publishedVersionId);

    // Vehicle must automatically transition to Maintenance because of Major damage
    const vehAfter = await prisma.vehicle.findUnique({ where: { id: testVehicle.id } });
    expect(vehAfter.status).toBe('Maintenance');

    // Duplicate finalization replay must return existing handover without duplicating records
    const finRes2 = await request(app)
      .post(`/api/diis/sessions/${session.id}/finalize`)
      .set('Authorization', `Bearer ${amt1Token}`)
      .send(finPayload);
    expect(finRes2.status).toBe(200);
    expect(finRes2.body.idempotentReplay).toBe(true);
    expect(finRes2.body.handover.id).toBe(handoverId);

    // Step F: Before / After Comparison — rejects mismatched angle (different part/angle) & succeeds on matching angle
    const mismatchCmp = await request(app)
      .post('/api/diis/comparisons')
      .set('Authorization', `Bearer ${pengawasToken}`)
      .send({ beforeEvidenceId: secondEvId, afterEvidenceId: overviewEvId });
    expect(mismatchCmp.status).toBe(201);
    expect(mismatchCmp.body.comparison.comparable).toBe(false);
    expect(mismatchCmp.body.comparison.incompatibilityReason).toBeTruthy();

    setOverrideProvider({
      name: 'mock-gemini',
      getStatus: () => ({ provider: 'mock-gemini', available: true, model: 'gemini-test' }),
      compareBeforeAfter: async () => ({
        comparable: true,
        changesDetected: true,
        changeSummary: 'Terlihat perbedaan kondisi pencahayaan/area selang rem.',
        findings: [{ area: 'Selang Rem', description: 'Perubahan visual', severity: 'Major' }],
        confidence: 0.88
      })
    });

    const validCmp = await request(app)
      .post('/api/diis/comparisons')
      .set('Authorization', `Bearer ${pengawasToken}`)
      .send({ beforeEvidenceId: firstEvId, afterEvidenceId: secondEvId });
    expect(validCmp.status).toBe(201);
    expect(validCmp.body.comparison.comparable).toBe(true);

    // Step G: AI Analytics & DIIS Summary / PDF Reporting
    const analyticsRes = await request(app)
      .get(`/api/diis/analytics?days=7&noPolisi=${encodeURIComponent(testNopol)}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.analytics.summary.total).toBeGreaterThanOrEqual(3);
    expect(analyticsRes.body.analytics.summary.valid).toBeGreaterThanOrEqual(2);
    expect(analyticsRes.body.analytics.summary.findingFail).toBeGreaterThanOrEqual(1);

    const summaryRes = await request(app)
      .get(`/api/diis/reports/summary/${handoverId}`)
      .set('Authorization', `Bearer ${pengawasToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.report.handoverId).toBe(handoverId);

    const pdfRes = await request(app)
      .get(`/api/diis/reports/pdf/${handoverId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.slice(0, 4).toString()).toBe('%PDF');
  });
});
