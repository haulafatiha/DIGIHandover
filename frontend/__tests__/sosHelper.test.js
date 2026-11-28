import test from 'node:test';
import assert from 'node:assert';
import {
  SOS_STATUS_META,
  SOS_FILTER_OPTIONS,
  MAX_SOS_ATTACHMENTS,
  MAX_PHOTO_SIZE_BYTES,
  getSosStatusInfo,
  buildCreateSosPayload,
  isAmtRole,
  isResponderRole,
  isSosConflictError,
  resolveSosNotificationNavigation,
  formatFileSize,
  getRemainingAttachmentSlots,
  buildSosAttachmentFileUrl,
  validateSosAttachment,
} from '../utils/sosHelper.js';

test('sosHelper - buildCreateSosPayload strictly follows backend contract', async (t) => {
  await t.test('strips userId, vehicleId, handoverId, shift, noPolisi, and status', () => {
    const payload = buildCreateSosPayload({
      description: '  Ban bocor di KM 12  ',
      locationLat: -7.61875,
      locationLng: 109.14419,
      locationAddress: '  Jl. Raya Maos  ',
      userId: 'FAKE-USER',
      vehicleId: 'FAKE-VEHICLE',
      handoverId: 'FAKE-HO',
      shift: 'Shift Palsu',
      noPolisi: 'B 9999 FAKE',
      status: 'RESOLVED',
    });

    assert.deepStrictEqual(payload, {
      description: 'Ban bocor di KM 12',
      locationLat: -7.61875,
      locationLng: 109.14419,
      locationAddress: 'Jl. Raya Maos',
    });
    assert.strictEqual('userId' in payload, false);
    assert.strictEqual('vehicleId' in payload, false);
    assert.strictEqual('handoverId' in payload, false);
    assert.strictEqual('shift' in payload, false);
    assert.strictEqual('noPolisi' in payload, false);
    assert.strictEqual('status' in payload, false);
  });

  await t.test('allows empty description and missing GPS coordinates', () => {
    const payload = buildCreateSosPayload({});
    assert.deepStrictEqual(payload, {
      description: null,
      locationLat: null,
      locationLng: null,
      locationAddress: null,
    });
  });
});

test('sosHelper - status translation and role checks', async (t) => {
  await t.test('maps ACTIVE, RESPONDING, RESOLVED labels accurately', () => {
    assert.strictEqual(SOS_STATUS_META.ACTIVE.label, 'Menunggu Penanganan');
    assert.strictEqual(SOS_STATUS_META.RESPONDING.label, 'Sedang Ditangani');
    assert.strictEqual(SOS_STATUS_META.RESOLVED.label, 'Selesai');
    assert.strictEqual(getSosStatusInfo('active').label, 'Menunggu Penanganan');
  });

  await t.test('isAmtRole only allows AMT and USER', () => {
    assert.strictEqual(isAmtRole('AMT'), true);
    assert.strictEqual(isAmtRole('USER'), true);
    assert.strictEqual(isAmtRole('PENGAWAS'), false);
    assert.strictEqual(isAmtRole('ADMIN'), false);
    assert.strictEqual(isAmtRole('SUPER_ADMIN'), false);
  });

  await t.test('isResponderRole only allows PENGAWAS, ADMIN, SUPER_ADMIN', () => {
    assert.strictEqual(isResponderRole('PENGAWAS'), true);
    assert.strictEqual(isResponderRole('ADMIN'), true);
    assert.strictEqual(isResponderRole('SUPER_ADMIN'), true);
    assert.strictEqual(isResponderRole('AMT'), false);
    assert.strictEqual(isResponderRole('USER'), false);
  });

  await t.test('SOS_FILTER_OPTIONS and isSosConflictError work as expected', () => {
    assert.deepStrictEqual(
      SOS_FILTER_OPTIONS.map((o) => o.key),
      ['ALL', 'ACTIVE', 'RESPONDING', 'RESOLVED']
    );
    assert.strictEqual(isSosConflictError(409), true);
    assert.strictEqual(isSosConflictError(500), false);
  });
});

test('sosHelper - resolveSosNotificationNavigation', async (t) => {
  await t.test('returns SosDetail with sosId for PENGAWAS, ADMIN, SUPER_ADMIN on VIEW_SOS', () => {
    for (const role of ['PENGAWAS', 'ADMIN', 'SUPER_ADMIN']) {
      const res = resolveSosNotificationNavigation(
        { id: 'NTF-1', actionType: 'VIEW_SOS', actionId: 'SOS-ID-123' },
        role
      );
      assert.deepStrictEqual(res, {
        handled: true,
        valid: true,
        route: 'SosDetail',
        params: { sosId: 'SOS-ID-123' },
      });
    }
  });

  await t.test('directs AMT/USER to SosHistory instead of responder SosDetail', () => {
    for (const role of ['AMT', 'USER']) {
      const res = resolveSosNotificationNavigation(
        { id: 'NTF-2', actionType: 'VIEW_SOS', actionId: 'SOS-ID-123' },
        role
      );
      assert.deepStrictEqual(res, {
        handled: true,
        valid: true,
        route: 'SosHistory',
        params: undefined,
      });
    }
  });

  await t.test('rejects invalid or empty actionId for responder roles', () => {
    for (const badActionId of ['', '   ', null, undefined]) {
      const res = resolveSosNotificationNavigation(
        { id: 'NTF-3', actionType: 'VIEW_SOS', actionId: badActionId },
        'ADMIN'
      );
      assert.strictEqual(res.handled, true);
      assert.strictEqual(res.valid, false);
      assert.strictEqual(res.route, null);
    }
  });

  await t.test('rejects unauthenticated/unknown role', () => {
    const res = resolveSosNotificationNavigation(
      { id: 'NTF-4', actionType: 'VIEW_SOS', actionId: 'SOS-ID-123' },
      null
    );
    assert.strictEqual(res.handled, true);
    assert.strictEqual(res.valid, false);
    assert.strictEqual(res.route, null);
  });

  await t.test('returns null for non-SOS notifications (VIEW_HANDOVER, VIEW_ISSUE) so existing flow stays intact', () => {
    assert.strictEqual(
      resolveSosNotificationNavigation({ actionType: 'VIEW_HANDOVER', actionId: 'HO-1' }, 'ADMIN'),
      null
    );
    assert.strictEqual(
      resolveSosNotificationNavigation({ actionType: 'VIEW_ISSUE', actionId: 'ISS-1' }, 'PENGAWAS'),
      null
    );
  });
});

test('sosHelper - SOS photo attachment helpers & validation', async (t) => {
  await t.test('enforces max 3 attachments quota and calculates remaining slots', () => {
    assert.strictEqual(MAX_SOS_ATTACHMENTS, 3);
    assert.strictEqual(getRemainingAttachmentSlots(0), 3);
    assert.strictEqual(getRemainingAttachmentSlots(2), 1);
    assert.strictEqual(getRemainingAttachmentSlots(3), 0);
    assert.strictEqual(getRemainingAttachmentSlots(5), 0);

    const quotaRes = validateSosAttachment(
      { uri: 'file:///photo.jpg', mimeType: 'image/jpeg', fileSize: 1024 },
      3
    );
    assert.strictEqual(quotaRes.valid, false);
    assert.match(quotaRes.error, /Maksimal 3 foto/);
  });

  await t.test('rejects files larger than 5 MB (including web file.file.size)', () => {
    const oversizedMobile = validateSosAttachment(
      { uri: 'file:///big.jpg', mimeType: 'image/jpeg', fileSize: MAX_PHOTO_SIZE_BYTES + 1 },
      0
    );
    assert.strictEqual(oversizedMobile.valid, false);
    assert.match(oversizedMobile.error, /5 MB/);

    const oversizedWeb = validateSosAttachment(
      { uri: 'blob:http://localhost/big', type: 'image', file: { size: MAX_PHOTO_SIZE_BYTES + 50, type: 'image/png' } },
      0
    );
    assert.strictEqual(oversizedWeb.valid, false);
    assert.match(oversizedWeb.error, /5 MB/);
  });

  await t.test('accepts JPEG, PNG, WebP and Expo ImagePicker blob/data assets safely', () => {
    assert.strictEqual(
      validateSosAttachment({ uri: 'file:///a.jpg', mimeType: 'image/jpeg', fileSize: 204800 }, 0).valid,
      true
    );
    assert.strictEqual(
      validateSosAttachment({ uri: 'file:///b.png', mimeType: 'image/png', fileSize: 512000 }, 1).valid,
      true
    );
    assert.strictEqual(
      validateSosAttachment({ uri: 'file:///c.webp', mimeType: 'image/webp', fileSize: 102400 }, 2).valid,
      true
    );
    // Expo ImagePicker type='image' + blob URI tanpa ekstensi
    assert.strictEqual(
      validateSosAttachment({ uri: 'blob:http://localhost:8081/1234-5678', type: 'image' }, 0).valid,
      true
    );
    // Data URI Web
    assert.strictEqual(
      validateSosAttachment({ uri: 'data:image/jpeg;base64,/9j/4AAQ', type: 'image' }, 0).valid,
      true
    );
  });

  await t.test('rejects video, GIF, SVG, PDF, and spoofed extension with non-allowed MIME', () => {
    assert.strictEqual(
      validateSosAttachment({ uri: 'file:///clip.mp4', type: 'video' }, 0).valid,
      false
    );
    assert.strictEqual(
      validateSosAttachment({ uri: 'file:///anim.gif', mimeType: 'image/gif' }, 0).valid,
      false
    );
    assert.strictEqual(
      validateSosAttachment({ uri: 'file:///vector.svg', mimeType: 'image/svg+xml' }, 0).valid,
      false
    );
    assert.strictEqual(
      validateSosAttachment({ uri: 'file:///fake.jpg', mimeType: 'image/gif' }, 0).valid,
      false
    );
    assert.strictEqual(
      validateSosAttachment({ uri: 'data:image/svg+xml;utf8,<svg></svg>' }, 0).valid,
      false
    );
  });

  await t.test('formatFileSize formats bytes, KB, and MB cleanly', () => {
    assert.strictEqual(formatFileSize(0), '0 B');
    assert.strictEqual(formatFileSize(500), '500 B');
    assert.strictEqual(formatFileSize(2048), '2.0 KB');
    assert.strictEqual(formatFileSize(1.5 * 1024 * 1024), '1.5 MB');
  });

  await t.test('buildSosAttachmentFileUrl builds private endpoint URL without token in query string', () => {
    const thumbUrl = buildSosAttachmentFileUrl('http://localhost:5000/', 'SOS-1', 'ATT-1', 'thumb');
    const fullUrl = buildSosAttachmentFileUrl('http://localhost:5000', 'SOS-1', 'ATT-1', 'full');

    assert.strictEqual(thumbUrl, 'http://localhost:5000/api/sos/SOS-1/attachments/ATT-1/file?variant=thumb');
    assert.strictEqual(fullUrl, 'http://localhost:5000/api/sos/SOS-1/attachments/ATT-1/file?variant=full');
    assert.strictEqual(thumbUrl.includes('token='), false);
    assert.strictEqual(fullUrl.includes('token='), false);
    assert.strictEqual(buildSosAttachmentFileUrl('http://localhost:5000', null, 'ATT-1'), null);
  });
});
