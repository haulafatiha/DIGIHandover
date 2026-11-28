export const SOS_STATUS_META = {
  ACTIVE: {
    key: 'ACTIVE',
    label: 'Menunggu Penanganan',
    bgColor: '#FEE2E2',
    borderColor: '#FCA5A5',
    textColor: '#B91C1C',
    dotColor: '#ED1C24',
    icon: 'alert-circle',
  },
  RESPONDING: {
    key: 'RESPONDING',
    label: 'Sedang Ditangani',
    bgColor: '#FEF3C7',
    borderColor: '#FCD34D',
    textColor: '#B45309',
    dotColor: '#F59E0B',
    icon: 'time',
  },
  RESOLVED: {
    key: 'RESOLVED',
    label: 'Selesai',
    bgColor: '#DCFCE7',
    borderColor: '#86EFAC',
    textColor: '#15803D',
    dotColor: '#00A651',
    icon: 'checkmark-circle',
  },
};

export const getSosStatusInfo = (status) => {
  const normalized = typeof status === 'string' ? status.trim().toUpperCase() : '';
  return SOS_STATUS_META[normalized] || {
    key: normalized || 'UNKNOWN',
    label: normalized || 'Tidak Diketahui',
    bgColor: '#F3F4F6',
    borderColor: '#D1D5DB',
    textColor: '#374151',
    dotColor: '#6B7280',
    icon: 'help-circle',
  };
};

export const isAmtRole = (role) => role === 'AMT' || role === 'USER';

export const isResponderRole = (role) =>
  role === 'PENGAWAS' || role === 'ADMIN' || role === 'SUPER_ADMIN';

export const SOS_FILTER_OPTIONS = [
  { key: 'ALL', label: 'Semua' },
  { key: 'ACTIVE', label: 'ACTIVE' },
  { key: 'RESPONDING', label: 'RESPONDING' },
  { key: 'RESOLVED', label: 'RESOLVED' },
];

export const isSosConflictError = (statusCode) => statusCode === 409;

/**
 * Menyelesaikan target navigasi untuk notifikasi bertipe VIEW_SOS.
 * Mengembalikan null untuk notifikasi non-SOS agar alur handover/isu lama tidak terganggu.
 */
export const resolveSosNotificationNavigation = (notification, userRole) => {
  if (!notification || notification.actionType !== 'VIEW_SOS') {
    return null;
  }

  const sosId = typeof notification.actionId === 'string' ? notification.actionId.trim() : '';

  if (isResponderRole(userRole)) {
    if (!sosId) {
      return {
        handled: true,
        valid: false,
        route: null,
        params: null,
        error: 'ID laporan SOS pada notifikasi tidak valid.',
      };
    }
    return {
      handled: true,
      valid: true,
      route: 'SosDetail',
      params: { sosId },
    };
  }

  if (isAmtRole(userRole)) {
    return {
      handled: true,
      valid: true,
      route: 'SosHistory',
      params: undefined,
    };
  }

  return {
    handled: true,
    valid: false,
    route: null,
    params: null,
    error: 'Sesi atau peran pengguna tidak memiliki akses ke notifikasi SOS.',
  };
};

/**
 * Menyusun payload POST /api/sos sesuai kontrak createSosSchema backend.
 * Tidak pernah menyertakan userId, vehicleId, handoverId, shift, noPolisi, atau status.
 */
export const buildCreateSosPayload = (input = {}) => {
  const payload = {};

  if (typeof input.description === 'string') {
    const trimmed = input.description.trim();
    payload.description = trimmed.length > 0 ? trimmed : null;
  } else {
    payload.description = null;
  }

  const lat = Number(input.locationLat);
  const lng = Number(input.locationLng);
  if (
    input.locationLat !== null &&
    input.locationLat !== undefined &&
    input.locationLng !== null &&
    input.locationLng !== undefined &&
    Number.isFinite(lat) &&
    Number.isFinite(lng)
  ) {
    payload.locationLat = lat;
    payload.locationLng = lng;
  } else {
    payload.locationLat = null;
    payload.locationLng = null;
  }

  if (typeof input.locationAddress === 'string') {
    const trimmedAddr = input.locationAddress.trim();
    payload.locationAddress = trimmedAddr.length > 0 ? trimmedAddr : null;
  } else {
    payload.locationAddress = null;
  }

  return payload;
};

export const MAX_SOS_ATTACHMENTS = 3;
export const MAX_PHOTO_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB per file
export const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
export const ALLOWED_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];

export const formatFileSize = (bytes) => {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '0 B';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
};

export const getFileExtension = (filename = '') => {
  if (typeof filename !== 'string') return '';
  const clean = filename.split('?')[0].split('#')[0];
  const parts = clean.split('.');
  if (parts.length <= 1) return '';
  return parts.pop().toLowerCase();
};

export const getRemainingAttachmentSlots = (currentAttachmentCount = 0) => {
  const count = Number(currentAttachmentCount);
  if (!Number.isFinite(count) || count < 0) return MAX_SOS_ATTACHMENTS;
  return Math.max(0, MAX_SOS_ATTACHMENTS - Math.floor(count));
};

export const extractDataUriMime = (uri = '') => {
  if (typeof uri !== 'string') return '';
  const match = uri.match(/^data:([^;,]+)[;,]/i);
  return match ? match[1].toLowerCase() : '';
};

export const buildSosAttachmentFileUrl = (apiUrl, sosId, attachmentId, variant = 'thumb') => {
  if (!sosId || !attachmentId) return null;
  const cleanBase = String(apiUrl || '').replace(/\/+$/, '');
  const safeVariant = variant === 'full' ? 'full' : 'thumb';
  return `${cleanBase}/api/sos/${encodeURIComponent(String(sosId))}/attachments/${encodeURIComponent(String(attachmentId))}/file?variant=${safeVariant}`;
};

export const validateSosAttachment = (file, currentAttachmentCount = 0) => {
  if (!file) {
    return { valid: false, error: 'File foto tidak valid atau tidak terbaca.' };
  }

  if (currentAttachmentCount >= MAX_SOS_ATTACHMENTS) {
    return {
      valid: false,
      error: `Maksimal ${MAX_SOS_ATTACHMENTS} foto lampiran untuk satu laporan SOS.`,
    };
  }

  // Cek apakah Expo ImagePicker mengembalikan non-image (misalnya video)
  if (typeof file.type === 'string' && file.type.toLowerCase() === 'video') {
    return {
      valid: false,
      error: 'Format video tidak didukung. Hanya foto JPEG, PNG, dan WebP yang diizinkan.',
    };
  }

  // Validasi ukuran jika tersedia pada asset picker (termasuk file.file.size di Web)
  const rawSize = file.fileSize ?? file.size ?? file.file?.size;
  if (rawSize != null && Number.isFinite(Number(rawSize)) && Number(rawSize) > MAX_PHOTO_SIZE_BYTES) {
    return {
      valid: false,
      error: `Ukuran foto (${formatFileSize(rawSize)}) melebihi batas maksimal 5 MB.`,
    };
  }

  // Validasi tipe MIME aktual (prioritaskan mimeType / data URI / file.type jika berupa MIME)
  const explicitMime =
    (typeof file.mimeType === 'string' && file.mimeType.trim().toLowerCase()) ||
    (typeof file.file?.type === 'string' && file.file.type.trim().toLowerCase()) ||
    extractDataUriMime(file.uri) ||
    (typeof file.type === 'string' && file.type.includes('/') ? file.type.trim().toLowerCase() : '');

  if (explicitMime) {
    if (!ALLOWED_IMAGE_MIMES.includes(explicitMime)) {
      return {
        valid: false,
        error: 'Format foto tidak didukung. Hanya JPEG, PNG, dan WebP yang diizinkan.',
      };
    }
    return { valid: true };
  }

  // Jika MIME tidak tersedia (misalnya beberapa versi Android picker), periksa ekstensi nama file / URI lokal
  const ext = getFileExtension(file.fileName || file.name || file.uri || '');
  if (ext && !ALLOWED_IMAGE_EXTENSIONS.includes(ext)) {
    return {
      valid: false,
      error: 'Format foto tidak didukung. Hanya JPEG, PNG, dan WebP yang diizinkan.',
    };
  }

  return { valid: true };
};

export const formatSosTimestamp = (isoString) => {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};
