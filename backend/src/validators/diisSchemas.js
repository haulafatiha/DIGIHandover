const Joi = require('joi');

const checklistCategorySchema = Joi.object({
  code: Joi.string().trim().uppercase().max(30).required(),
  name: Joi.string().trim().min(2).max(120).required(),
  description: Joi.string().trim().max(1000).allow('', null),
  affectsVehicleStatus: Joi.boolean().default(true),
  sortOrder: Joi.number().integer().min(0).default(0),
  isActive: Joi.boolean().default(true)
});

const checklistTemplateSchema = Joi.object({
  code: Joi.string().trim().max(64).allow('', null),
  name: Joi.string().trim().min(2).max(180).required(),
  description: Joi.string().trim().max(2000).allow('', null),
  vehicleType: Joi.string().trim().max(100).allow('', null),
  appliesToType: Joi.string().valid('ALL', 'mulai', 'akhiri').default('ALL'),
  isActive: Joi.boolean().default(true)
});

const checklistItemVersionSchema = Joi.object({
  code: Joi.string().trim().max(64).allow('', null),
  legacyChecklistItemId: Joi.string().trim().max(64).allow('', null),
  category: Joi.string().trim().max(30).required(),
  name: Joi.string().trim().min(2).max(200).required(),
  description: Joi.string().trim().max(2000).allow('', null),
  severity: Joi.string().valid('Major', 'Minor', '-').default('Minor'),
  sortOrder: Joi.number().integer().min(0).default(0),
  instruction: Joi.string().trim().max(2000).allow('', null),
  appliesToType: Joi.string().valid('ALL', 'mulai', 'akhiri').default('ALL'),
  vehicleType: Joi.string().trim().max(100).allow('', null),
  itemKind: Joi.string().valid('CHECKLIST_ITEM', 'OVERVIEW_PHOTO').default('CHECKLIST_ITEM'),
  isRequired: Joi.boolean().default(true),
  isActive: Joi.boolean().default(true),
  aiValidationEnabled: Joi.boolean().default(false),
  maxRetries: Joi.number().integer().min(1).max(10).default(3)
});

const checklistCriterionSchema = Joi.object({
  name: Joi.string().trim().min(2).max(180).required(),
  description: Joi.string().trim().max(2000).allow('', null),
  validationType: Joi.string().valid('VISUAL', 'OCR', 'DATABASE_MATCH', 'MEASUREMENT').default('VISUAL'),
  photoInstruction: Joi.string().trim().max(2000).allow('', null),
  requiredObjects: Joi.array().items(Joi.string().trim().max(100)).default([]),
  requiredVisibleParts: Joi.array().items(Joi.string().trim().max(100)).default([]),
  qualityStandards: Joi.object({
    minSharpness: Joi.number().min(0).max(1).allow(null),
    minBrightness: Joi.number().min(0).max(1).allow(null),
    maxOcclusion: Joi.number().min(0).max(1).allow(null),
    requireFullObject: Joi.boolean().default(true),
    notes: Joi.string().trim().max(500).allow('', null)
  }).allow(null).default({ requireFullObject: true }),
  ocrRules: Joi.object({
    enabled: Joi.boolean().default(false),
    pattern: Joi.string().trim().max(300).allow('', null),
    targetLabel: Joi.string().trim().max(120).allow('', null)
  }).allow(null),
  matchField: Joi.string().trim().max(100).allow('', null),
  expectedValue: Joi.string().trim().max(255).allow('', null),
  isRequired: Joi.boolean().default(true),
  confidenceThreshold: Joi.number().min(0.1).max(1.0).default(0.75),
  sortOrder: Joi.number().integer().min(0).default(0),
  isActive: Joi.boolean().default(true)
});

const checklistPhotoRequirementSchema = Joi.object({
  label: Joi.string().trim().min(2).max(150).required(),
  requiredAngle: Joi.string().trim().max(150).allow('', null),
  instruction: Joi.string().trim().max(2000).allow('', null),
  minPhotos: Joi.number().integer().min(0).max(10).default(1),
  maxPhotos: Joi.number().integer().min(1).max(10).default(1),
  cameraOnly: Joi.boolean().default(true),
  requireWhenDamagedOnly: Joi.boolean().default(false),
  isRequired: Joi.boolean().default(true),
  sortOrder: Joi.number().integer().min(0).default(0)
});

const createInspectionSessionSchema = Joi.object({
  noPolisi: Joi.string().trim().max(50).allow('', null),
  barcode: Joi.string().trim().max(100).allow('', null),
  scanToken: Joi.string().trim().max(255).allow('', null),
  processType: Joi.string().valid('mulai', 'akhiri').default('mulai'),
  checklistVersionId: Joi.string().trim().max(64).allow('', null),
  idempotencyKey: Joi.string().trim().max(128).allow('', null)
}).or('noPolisi', 'barcode');

const updateSessionItemSchema = Joi.object({
  isGood: Joi.boolean().allow(null),
  notes: Joi.string().trim().max(2000).allow('', null)
});

const finalizeInspectionSchema = Joi.object({
  shift: Joi.string().trim().required(),
  type: Joi.string().valid('mulai', 'akhiri').allow('', null),
  odoMeter: Joi.alternatives().try(Joi.string().trim(), Joi.number()).allow('', null),
  amt1: Joi.string().trim().max(100).allow('', null),
  amt2: Joi.string().trim().max(100).allow('', null),
  notes: Joi.string().trim().max(4000).allow('', null),
  locationLat: Joi.number().min(-90).max(90).required(),
  locationLng: Joi.number().min(-180).max(180).required(),
  locationAddress: Joi.string().allow('', null),
  locationVillage: Joi.string().allow('', null),
  locationDistrict: Joi.string().allow('', null),
  locationCity: Joi.string().allow('', null),
  locationProvince: Joi.string().allow('', null),
  locationCountry: Joi.string().allow('', null),
  items: Joi.array().items(Joi.object({
    itemVersionId: Joi.string().trim().allow('', null),
    name: Joi.string().trim().required(),
    category: Joi.string().trim().default('A'),
    isGood: Joi.boolean().required(),
    severity: Joi.string().allow('', null),
    notes: Joi.string().allow('', null)
  })).optional(),
  idempotencyKey: Joi.string().trim().max(128).allow('', null),
  scanToken: Joi.string().trim().max(255).allow('', null)
});

const smartGeneratorSchema = Joi.object({
  prompt: Joi.string().trim().min(3).max(1000).required(),
  category: Joi.string().trim().max(30).default('A'),
  severity: Joi.string().valid('Major', 'Minor', '-').default('Major'),
  appliesToType: Joi.string().valid('ALL', 'mulai', 'akhiri').default('ALL'),
  vehicleType: Joi.string().trim().max(100).allow('', null),
  templateId: Joi.string().trim().max(64).allow('', null),
  versionId: Joi.string().trim().max(64).allow('', null),
  saveAsDraft: Joi.boolean().default(true)
});

const beforeAfterCompareSchema = Joi.object({
  beforeEvidenceId: Joi.string().trim().required(),
  afterEvidenceId: Joi.string().trim().required()
});

module.exports = {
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
};
