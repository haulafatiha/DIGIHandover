const sharp = require('sharp');
const {
  evaluateAiResponse,
  resolveMatchFieldValue,
  normalizeTextForMatch
} = require('../src/services/aiVision/ValidationDecisionEngine');
const {
  computeSha256,
  computePerceptualHash,
  computeHammingDistance,
  processEvidenceImage
} = require('../src/middleware/evidenceUpload');
const { computeSessionItemStatus } = require('../src/services/inspectionSessionService');
const {
  setOverrideProvider,
  getActiveProvider,
  getProviderStatus
} = require('../src/services/aiVision/aiProviderRegistry');
const {
  checklistCategorySchema,
  checklistCriterionSchema,
  createInspectionSessionSchema,
  finalizeInspectionSchema
} = require('../src/validators/diisSchemas');

describe('DIIS Unit Tests — AI Validation Engine, Image Integrity, Session Rules & Schemas', () => {
  afterEach(() => {
    setOverrideProvider(null);
  });

  describe('ValidationDecisionEngine', () => {
    const baseCriteria = [
      {
        id: 'crit-vis-1',
        name: 'Kondisi Fisik Rem',
        validationType: 'VISUAL',
        isRequired: true,
        isActive: true,
        isArchived: false,
        confidenceThreshold: 0.75
      }
    ];

    test('accepts clear photo and marks PASS when all required criteria succeed', () => {
      const result = evaluateAiResponse(
        {
          provider: 'mock',
          model: 'mock-vision',
          evidenceStatus: 'VALID',
          confidence: 0.94,
          imageQuality: { isBlurry: false, isDarkOrOverexposed: false, isLowResolution: false, isOccluded: false },
          recognizedObjects: ['Komponen Rem Truk'],
          requiredViewStatus: { satisfied: true, missingParts: [] },
          checks: [{ criterionId: 'crit-vis-1', status: 'PASS', confidence: 0.93, reason: 'Komponen rem utuh.' }],
          damageDetections: []
        },
        { criteria: baseCriteria }
      );

      expect(result.evidenceStatus).toBe('VALID');
      expect(result.inspectionFinding).toBe('PASS');
      expect(result.checks[0].status).toBe('PASS');
    });

    test('accepts clear photo of DAMAGED vehicle as VALID evidence + FAIL finding (never mislabels photo as INVALID)', () => {
      const result = evaluateAiResponse(
        {
          provider: 'mock',
          model: 'mock-vision',
          evidenceStatus: 'VALID',
          confidence: 0.91,
          imageQuality: { isBlurry: false, isDarkOrOverexposed: false, isLowResolution: false, isOccluded: false },
          recognizedObjects: ['Selang Rem Bocor'],
          requiredViewStatus: { satisfied: true, missingParts: [] },
          checks: [{ criterionId: 'crit-vis-1', status: 'FAIL', confidence: 0.91, reason: 'Terlihat kebocoran minyak rem dan selang retak.' }],
          damageDetections: [{ part: 'Selang Rem', severity: 'Major', description: 'Selang retak & bocor', confidence: 0.9 }]
        },
        { criteria: baseCriteria }
      );

      expect(result.evidenceStatus).toBe('VALID');
      expect(result.inspectionFinding).toBe('FAIL');
      expect(result.damageDetections).toHaveLength(1);
    });

    test('rejects blurry photo as BLUR with UNABLE_TO_ASSESS and retake instructions', () => {
      const result = evaluateAiResponse(
        {
          evidenceStatus: 'VALID', // AI may mistakenly output VALID despite blur flag; backend enforces BLUR
          confidence: 0.85,
          imageQuality: { isBlurry: true, summary: 'Gerakan kamera menyebabkan blur.' },
          checks: [{ criterionId: 'crit-vis-1', status: 'PASS', confidence: 0.85 }]
        },
        { criteria: baseCriteria }
      );

      expect(result.evidenceStatus).toBe('BLUR');
      expect(result.inspectionFinding).toBe('UNABLE_TO_ASSESS');
      expect(result.retakeInstructions.length).toBeGreaterThan(0);
    });

    test('rejects occluded or dark photo as INVALID', () => {
      const result = evaluateAiResponse(
        {
          evidenceStatus: 'VALID',
          confidence: 0.7,
          imageQuality: { isDarkOrOverexposed: true, isOccluded: false }
        },
        { criteria: baseCriteria }
      );

      expect(result.evidenceStatus).toBe('INVALID');
      expect(result.inspectionFinding).toBe('UNABLE_TO_ASSESS');
    });

    test('rejects incomplete angle when requiredViewStatus.satisfied is false as INCOMPLETE', () => {
      const result = evaluateAiResponse(
        {
          evidenceStatus: 'VALID',
          confidence: 0.8,
          imageQuality: { isBlurry: false },
          requiredViewStatus: { satisfied: false, missingParts: ['Sisi kanan bumper tidak terlihat'] }
        },
        { criteria: baseCriteria }
      );

      expect(result.evidenceStatus).toBe('INCOMPLETE');
      expect(result.inspectionFinding).toBe('UNABLE_TO_ASSESS');
    });

    test('downgrades PASS to UNABLE_TO_ASSESS and marks UNCERTAIN when confidence is below calibrated threshold', () => {
      const result = evaluateAiResponse(
        {
          evidenceStatus: 'VALID',
          confidence: 0.62,
          imageQuality: { isBlurry: false },
          requiredViewStatus: { satisfied: true, missingParts: [] },
          checks: [{ criterionId: 'crit-vis-1', status: 'PASS', confidence: 0.52, reason: 'Kurang yakin' }]
        },
        { criteria: baseCriteria }
      );

      expect(result.evidenceStatus).toBe('UNCERTAIN');
      expect(result.inspectionFinding).toBe('UNABLE_TO_ASSESS');
      expect(result.checks[0].status).toBe('UNABLE_TO_ASSESS');
    });

    test('returns AI_ERROR when AI output is null or malformed (never treated as VALID)', () => {
      const result = evaluateAiResponse(null, { criteria: baseCriteria, maxRetries: 3, currentRetryCount: 3 });
      expect(result.evidenceStatus).toBe('AI_ERROR');
      expect(result.inspectionFinding).toBe('UNABLE_TO_ASSESS');
      expect(result.retryExhausted).toBe(true);
    });

    test('enforces DATABASE_MATCH deterministically against vehicleContext', () => {
      const matchCriteria = [
        {
          id: 'crit-nopol',
          name: 'Kecocokan Plat Nomor',
          validationType: 'DATABASE_MATCH',
          matchField: 'vehicle.noPolisi',
          isRequired: true,
          isActive: true,
          confidenceThreshold: 0.7
        }
      ];

      expect(normalizeTextForMatch('b 1234-ab')).toBe('B1234AB');
      expect(resolveMatchFieldValue('vehicle.noPolisi', { noPolisi: 'B 1234 AB' })).toBe('B 1234 AB');

      const matchedRes = evaluateAiResponse(
        {
          evidenceStatus: 'VALID',
          confidence: 0.95,
          imageQuality: {},
          requiredViewStatus: { satisfied: true },
          checks: [{ criterionId: 'crit-nopol', observedText: 'B 1234 AB', confidence: 0.95 }]
        },
        { criteria: matchCriteria, vehicleContext: { noPolisi: 'B 1234 AB' } }
      );
      expect(matchedRes.evidenceStatus).toBe('VALID');
      expect(matchedRes.inspectionFinding).toBe('PASS');

      const mismatchRes = evaluateAiResponse(
        {
          evidenceStatus: 'VALID',
          confidence: 0.95,
          imageQuality: {},
          requiredViewStatus: { satisfied: true },
          checks: [{ criterionId: 'crit-nopol', observedText: 'D 9999 XY', confidence: 0.95 }]
        },
        { criteria: matchCriteria, vehicleContext: { noPolisi: 'B 1234 AB' } }
      );
      expect(mismatchRes.evidenceStatus).toBe('VALID');
      expect(mismatchRes.inspectionFinding).toBe('FAIL');
    });

    test('never allows plain photo AI output to fake PASS on MEASUREMENT criteria', () => {
      const measureCriteria = [
        {
          id: 'crit-measure',
          name: 'Ketebalan Kampas Rem (mm)',
          validationType: 'MEASUREMENT',
          isRequired: true,
          isActive: true,
          confidenceThreshold: 0.75
        }
      ];

      const res = evaluateAiResponse(
        {
          evidenceStatus: 'VALID',
          confidence: 0.92,
          imageQuality: {},
          requiredViewStatus: { satisfied: true },
          checks: [{ criterionId: 'crit-measure', status: 'PASS', confidence: 0.95 }]
        },
        { criteria: measureCriteria }
      );

      expect(res.evidenceStatus).toBe('VALID');
      expect(res.checks[0].status).toBe('UNABLE_TO_ASSESS');
    });
  });

  describe('Evidence Integrity, Hashing & Compression', () => {
    test('computes SHA-256, dHash and rejects invalid/spoofed image signature', async () => {
      const img1 = await sharp({
        create: { width: 120, height: 120, channels: 3, background: { r: 220, g: 40, b: 40 } }
      }).png().toBuffer();

      const img2 = await sharp({
        create: { width: 120, height: 120, channels: 3, background: { r: 20, g: 160, b: 80 } }
      }).png().toBuffer();

      const processed = await processEvidenceImage({
        buffer: img1,
        mimetype: 'image/png',
        originalname: 'rem.png'
      });

      expect(processed.sha256Hash).toBe(computeSha256(img1));
      expect(processed.originalBuffer.equals(img1)).toBe(true);
      expect(processed.previewBuffer.length).toBeGreaterThan(0);
      expect(processed.thumbBuffer.length).toBeGreaterThan(0);
      expect(processed.perceptualHash).toHaveLength(16);

      const h1 = await computePerceptualHash(img1);
      const h2 = await computePerceptualHash(img2);
      expect(computeHammingDistance(h1, h1)).toBe(0);
      expect(typeof computeHammingDistance(h1, h2)).toBe('number');

      await expect(
        processEvidenceImage({
          buffer: Buffer.from('not-a-real-image'),
          mimetype: 'image/jpeg',
          originalname: 'fake.jpg'
        })
      ).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe('Session Item Deterministic State Machine', () => {
    const itemWithMandatoryPhoto = {
      itemKind: 'CHECKLIST_ITEM',
      aiValidationEnabled: true,
      photoRequirements: [{ id: 'pr1', isRequired: true, minPhotos: 1, requireWhenDamagedOnly: false }]
    };

    test('computes deterministic status across PENDING, PROCESSING, AI_ERROR, RETAKE_REQUIRED, EVIDENCE_REQUIRED, COMPLETED', () => {
      expect(computeSessionItemStatus({ isGood: true }, itemWithMandatoryPhoto, [])).toBe('EVIDENCE_REQUIRED');
      expect(computeSessionItemStatus({ isGood: true }, itemWithMandatoryPhoto, [{ validationStatus: 'PROCESSING' }])).toBe('PROCESSING');
      expect(computeSessionItemStatus({ isGood: true }, itemWithMandatoryPhoto, [{ validationStatus: 'AI_ERROR' }])).toBe('AI_ERROR');
      expect(computeSessionItemStatus({ isGood: true }, itemWithMandatoryPhoto, [{ validationStatus: 'BLUR' }])).toBe('RETAKE_REQUIRED');
      expect(
        computeSessionItemStatus({ isGood: true }, itemWithMandatoryPhoto, [{ validationStatus: 'VALID', photoRequirementId: 'pr1' }])
      ).toBe('COMPLETED');
    });

    test('enforces requireWhenDamagedOnly only when isGood === false', () => {
      const damagedOnlyItem = {
        itemKind: 'CHECKLIST_ITEM',
        aiValidationEnabled: true,
        photoRequirements: [{ id: 'pr-dmg', isRequired: true, minPhotos: 1, requireWhenDamagedOnly: true }]
      };

      expect(computeSessionItemStatus({ isGood: true }, damagedOnlyItem, [])).toBe('COMPLETED');
      expect(computeSessionItemStatus({ isGood: false }, damagedOnlyItem, [])).toBe('EVIDENCE_REQUIRED');
    });
  });

  describe('AI Provider Registry & Joi Validation Schemas', () => {
    test('reports truthful unconfigured status when GEMINI_API_KEY is absent and supports test override hook', () => {
      const origKey = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;
      try {
        const status = getProviderStatus();
        expect(status.available).toBe(false);

        const mockProvider = {
          name: 'mock-provider',
          getStatus: () => ({ provider: 'mock-provider', available: true, model: 'test-model' })
        };
        setOverrideProvider(mockProvider);
        expect(getActiveProvider().name).toBe('mock-provider');
        expect(getProviderStatus().available).toBe(true);
      } finally {
        if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
      }
    });

    test('validates DIIS payloads and rejects invalid payloads', () => {
      expect(checklistCategorySchema.validate({ code: 'C', name: 'Tangki & Segel' }).error).toBeUndefined();
      expect(checklistCriterionSchema.validate({ name: 'Cek Segel', validationType: 'OCR' }).error).toBeUndefined();
      expect(createInspectionSessionSchema.validate({ processType: 'mulai' }).error).toBeDefined();
      expect(finalizeInspectionSchema.validate({ shift: 'Shift 1', locationLat: -7.6, locationLng: 109.1 }).error).toBeUndefined();
    });
  });
});
