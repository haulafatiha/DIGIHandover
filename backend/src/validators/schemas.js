const Joi = require('joi');

const loginSchema = Joi.object({
  username: Joi.string().trim().required().messages({
    'string.empty': 'Username tidak boleh kosong',
    'any.required': 'Username wajib diisi'
  }),
  password: Joi.string().required().messages({
    'string.empty': 'Password tidak boleh kosong',
    'any.required': 'Password wajib diisi'
  })
});

const submitHandoverSchema = Joi.object({
  noPolisi: Joi.string().trim().required().messages({
    'string.empty': 'Nomor polisi kendaraan wajib diisi',
    'any.required': 'Nomor polisi kendaraan wajib diisi'
  }),
  shift: Joi.string().trim().required().messages({
    'string.empty': 'Shift / Waktu perjalanan wajib diisi',
    'any.required': 'Shift / Waktu perjalanan wajib diisi'
  }),
  type: Joi.string().valid('mulai', 'akhiri').default('mulai'),
  status: Joi.string().valid('Aman', 'Siap Operasi (Normal)', 'Ada Masalah', 'FORCE_RELEASED', 'STARTED', 'FINISHED').allow(null, ''),
  locationLat: Joi.number().min(-90).max(90).required().messages({
    'any.required': 'Lokasi (Latitude) wajib disertakan'
  }),
  locationLng: Joi.number().min(-180).max(180).required().messages({
    'any.required': 'Lokasi (Longitude) wajib disertakan'
  }),
  locationAddress: Joi.string().allow(null, ''),
  locationVillage: Joi.string().allow(null, ''),
  locationDistrict: Joi.string().allow(null, ''),
  locationCity: Joi.string().allow(null, ''),
  locationProvince: Joi.string().allow(null, ''),
  locationCountry: Joi.string().allow(null, ''),
  address: Joi.string().allow(null, ''),
  items: Joi.alternatives().try(Joi.string(), Joi.array()).required().messages({
    'any.required': 'Daftar item checklist wajib disertakan'
  }),
  amt1: Joi.string().allow(null, ''),
  amt2: Joi.string().allow(null, ''),
  userId: Joi.string().allow(null, '')
}).unknown(true);

const vehicleSchema = Joi.object({
  noPolisi: Joi.string().trim().required(),
  barcode: Joi.string().trim().required(),
  jenisKendaraan: Joi.string().allow(null, ''),
  kapasitas: Joi.number().integer().allow(null),
  brand: Joi.string().allow(null, ''),
  sealNumber: Joi.string().trim().max(100).allow(null, ''),
  status: Joi.string().valid('Active', 'Maintenance', 'READY_TO_START', 'DIBLOKIR').default('READY_TO_START')
});

const userManageSchema = Joi.object({
  name: Joi.string().trim().required(),
  username: Joi.string().trim().required(),
  password: Joi.string().allow('', null),
  role: Joi.string().valid('SUPER_ADMIN', 'ADMIN', 'PENGAWAS', 'AMT', 'USER'),
  jabatan: Joi.string().allow(null, '')
});

const checklistItemSchema = Joi.object({
  name: Joi.string().trim().required(),
  category: Joi.string().trim().required(),
  severity: Joi.string().valid('Major', 'Minor', '-').allow(null, '').default('Minor'),
  description: Joi.string().trim().max(2000).allow(null, ''),
  instruction: Joi.string().trim().max(2000).allow(null, ''),
  sortOrder: Joi.number().integer().min(0).default(0),
  isActive: Joi.boolean().default(true),
  isArchived: Joi.boolean().default(false),
  photoRequired: Joi.boolean().default(false),
  photoCount: Joi.number().integer().min(1).max(10).default(1),
  requiredAngle: Joi.string().trim().max(150).allow(null, ''),
  photoCriteria: Joi.string().trim().max(2000).allow(null, ''),
  aiValidationEnabled: Joi.boolean().default(false),
  appliesToType: Joi.string().valid('ALL', 'mulai', 'akhiri').default('ALL'),
  vehicleType: Joi.string().trim().max(100).allow(null, '')
});

const createSosSchema = Joi.object({
  description: Joi.string().trim().max(1000).allow(null, ''),
  locationLat: Joi.number().min(-90).max(90).allow(null),
  locationLng: Joi.number().min(-180).max(180).allow(null),
  locationAddress: Joi.string().trim().max(1000).allow(null, '')
});

const resolveSosSchema = Joi.object({
  resolutionNotes: Joi.string().trim().max(1000).allow(null, '')
});

module.exports = {
  loginSchema,
  submitHandoverSchema,
  vehicleSchema,
  userManageSchema,
  checklistItemSchema,
  createSosSchema,
  resolveSosSchema
};
