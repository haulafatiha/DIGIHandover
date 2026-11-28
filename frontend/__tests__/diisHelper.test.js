import test from 'node:test';
import assert from 'node:assert';
import {
  DIIS_STATUS_LABELS,
  DIIS_FINDING_LABELS,
  translateEvidenceStatus,
  translateInspectionFinding,
  getEvidenceStatusColors,
  isEvidenceAccepted,
  isEvidenceRejected,
  buildEvidenceFileUrl
} from '../utils/diisHelper.js';

test('diisHelper - translates Indonesian UI labels accurately for every AI and session state', () => {
  assert.strictEqual(translateEvidenceStatus('WAIT_UPLOAD'), DIIS_STATUS_LABELS.WAIT_UPLOAD);
  assert.strictEqual(translateEvidenceStatus('PENDING'), 'Menunggu AI');
  assert.strictEqual(translateEvidenceStatus('PROCESSING'), 'AI Memeriksa Foto');
  assert.strictEqual(translateEvidenceStatus('VALID'), 'Foto Diterima');
  assert.strictEqual(translateEvidenceStatus('INVALID'), 'Foto Ditolak');
  assert.strictEqual(translateEvidenceStatus('BLUR'), 'Foto Ditolak (Buram)');
  assert.strictEqual(translateEvidenceStatus('INCOMPLETE'), 'Foto Ditolak (Sudut Kurang)');
  assert.strictEqual(translateEvidenceStatus('UNCERTAIN'), 'Foto Ditolak (Tidak Jelas)');
  assert.strictEqual(translateEvidenceStatus('AI_ERROR'), 'Layanan AI Bermasalah');
  assert.strictEqual(translateEvidenceStatus('READY_TO_FINALIZE'), 'Siap Difinalisasi');
  assert.strictEqual(translateEvidenceStatus(undefined), 'Menunggu Upload');
});

test('diisHelper - translates inspection findings and separates VALID+FAIL styling from VALID+PASS', () => {
  assert.strictEqual(translateInspectionFinding('PASS'), DIIS_FINDING_LABELS.PASS);
  assert.strictEqual(translateInspectionFinding('FAIL'), DIIS_FINDING_LABELS.FAIL);
  assert.strictEqual(translateInspectionFinding('UNABLE_TO_ASSESS'), DIIS_FINDING_LABELS.UNABLE_TO_ASSESS);
  assert.strictEqual(translateInspectionFinding(null), null);

  const passColor = getEvidenceStatusColors('VALID', 'PASS');
  const failColor = getEvidenceStatusColors('VALID', 'FAIL');
  const errorColor = getEvidenceStatusColors('AI_ERROR');
  const rejectColor = getEvidenceStatusColors('BLUR');

  assert.notStrictEqual(passColor.bg, failColor.bg);
  assert.strictEqual(passColor.text, '#15803D');
  assert.strictEqual(failColor.text, '#B45309');
  assert.strictEqual(errorColor.text, '#991B1B');
  assert.strictEqual(rejectColor.text, '#C2410C');
});

test('diisHelper - status predicates & secure Bearer-only evidence file URL builder', () => {
  assert.strictEqual(isEvidenceAccepted('VALID'), true);
  assert.strictEqual(isEvidenceAccepted('INVALID'), false);
  assert.strictEqual(isEvidenceAccepted('AI_ERROR'), false);

  for (const s of ['INVALID', 'BLUR', 'INCOMPLETE', 'UNCERTAIN', 'RETAKE_REQUIRED']) {
    assert.strictEqual(isEvidenceRejected(s), true);
  }
  assert.strictEqual(isEvidenceRejected('VALID'), false);

  const url = buildEvidenceFileUrl('https://api.example.com/', 'ev 123', 'preview');
  assert.strictEqual(url, 'https://api.example.com/api/diis/evidences/ev%20123/file?variant=preview');
  assert.strictEqual(url.includes('token='), false);

  const fallbackVariantUrl = buildEvidenceFileUrl('https://api.example.com', 'ev-1', 'hack');
  assert.strictEqual(fallbackVariantUrl, 'https://api.example.com/api/diis/evidences/ev-1/file?variant=thumb');
});
