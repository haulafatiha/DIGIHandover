export const DIIS_STATUS_LABELS = {
  WAIT_UPLOAD: 'Menunggu Upload',
  PENDING: 'Menunggu AI',
  PROCESSING: 'AI Memeriksa Foto',
  VALID: 'Foto Diterima',
  INVALID: 'Foto Ditolak',
  BLUR: 'Foto Ditolak (Buram)',
  INCOMPLETE: 'Foto Ditolak (Sudut Kurang)',
  UNCERTAIN: 'Foto Ditolak (Tidak Jelas)',
  RETAKE_REQUIRED: 'Mengambil Ulang',
  AI_ERROR: 'Layanan AI Bermasalah',
  COMPLETED: 'Selesai',
  EVIDENCE_REQUIRED: 'Butuh Foto Bukti',
  READY_TO_FINALIZE: 'Siap Difinalisasi'
};

export const DIIS_FINDING_LABELS = {
  PASS: 'Kondisi Baik (PASS)',
  FAIL: 'Temuan Kerusakan (FAIL)',
  UNABLE_TO_ASSESS: 'Tidak Dapat Dinilai'
};

export function translateEvidenceStatus(status) {
  return DIIS_STATUS_LABELS[status] || status || 'Menunggu Upload';
}

export function translateInspectionFinding(finding) {
  if (!finding) return null;
  return DIIS_FINDING_LABELS[finding] || finding;
}

export function getEvidenceStatusColors(status, finding = null) {
  if (status === 'VALID') {
    if (finding === 'FAIL') {
      return { bg: '#FEF3C7', text: '#B45309', border: '#F59E0B' };
    }
    return { bg: '#DCFCE7', text: '#15803D', border: '#22C55E' };
  }
  if (status === 'PROCESSING' || status === 'PENDING') {
    return { bg: '#DBEAFE', text: '#1D4ED8', border: '#3B82F6' };
  }
  if (status === 'AI_ERROR') {
    return { bg: '#FEE2E2', text: '#991B1B', border: '#EF4444' };
  }
  if (['INVALID', 'BLUR', 'INCOMPLETE', 'UNCERTAIN', 'RETAKE_REQUIRED'].includes(status)) {
    return { bg: '#FFEDD5', text: '#C2410C', border: '#F97316' };
  }
  return { bg: '#F1F5F9', text: '#475569', border: '#CBD5E1' };
}

export function isEvidenceAccepted(status) {
  return status === 'VALID';
}

export function isEvidenceRejected(status) {
  return ['INVALID', 'BLUR', 'INCOMPLETE', 'UNCERTAIN', 'RETAKE_REQUIRED'].includes(status);
}

export function buildEvidenceFileUrl(apiUrl, evidenceId, variant = 'thumb') {
  if (!apiUrl || !evidenceId) return '';
  const base = String(apiUrl).replace(/\/+$/, '');
  const allowedVariant = ['original', 'preview', 'thumb'].includes(variant) ? variant : 'thumb';
  return `${base}/api/diis/evidences/${encodeURIComponent(evidenceId)}/file?variant=${allowedVariant}`;
}
