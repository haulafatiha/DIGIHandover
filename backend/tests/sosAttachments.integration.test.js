const fs = require('fs');
const request = require('supertest');
const sharp = require('sharp');

const mockSendPush = jest.fn().mockResolvedValue('ok');
jest.mock('../src/config/firebase', () => ({
  admin: { apps: [] },
  sendPushNotification: (...args) => mockSendPush(...args)
}));

const app = require('../index');
const prisma = require('../src/config/prisma');
const TokenManager = require('../src/utils/TokenManager');
const { resolveSafeSosFilePath, cleanupSosFiles } = require('../src/middleware/sosUpload');

describe('SOS Attachments Integration Tests (Real Express + MySQL digihandover_test)', () => {
  jest.setTimeout(30000);

  const testRunId = `SOSATT_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  let amtA;
  let amtB;
  let pengawas;
  let admin;
  let superAdmin;

  let tokenAmtA;
  let tokenAmtB;
  let tokenPengawas;
  let tokenAdmin;
  let tokenSuperAdmin;

  const createdSosIds = [];
  const createdFilePaths = [];

  function makeSession(suffix) {
    const now = new Date();
    return {
      activeSessionId: `SESS_${testRunId}_${suffix}`,
      sessionStartedAt: now,
      sessionLastActivityAt: now,
      sessionExpiresAt: new Date(now.getTime() + 3600 * 1000)
    };
  }

  function signUser(u) {
    return TokenManager.generateAccessToken({
      id: u.id,
      username: u.username,
      role: u.role,
      name: u.name,
      jabatan: u.jabatan,
      sessionId: u.activeSessionId
    });
  }

  async function makeSampleImage(format = 'jpeg') {
    const img = sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 220, g: 30, b: 30 } }
    });
    if (format === 'png') return img.png().toBuffer();
    if (format === 'webp') return img.webp().toBuffer();
    return img.jpeg().toBuffer();
  }

  async function createSosFor(token, desc) {
    const res = await request(app)
      .post('/api/sos')
      .set('Authorization', `Bearer ${token}`)
      .send({ description: desc });
    expect(res.status).toBe(201);
    createdSosIds.push(res.body.sos.id);
    return res.body.sos;
  }

  beforeAll(async () => {
    amtA = await prisma.user.create({
      data: { username: `att_amta_${testRunId}`, password: 'x', name: `AMT A ${testRunId}`, role: 'AMT', ...makeSession('AMTA') }
    });
    amtB = await prisma.user.create({
      data: { username: `att_amtb_${testRunId}`, password: 'x', name: `AMT B ${testRunId}`, role: 'AMT', ...makeSession('AMTB') }
    });
    pengawas = await prisma.user.create({
      data: { username: `att_pgw_${testRunId}`, password: 'x', name: `PGW ${testRunId}`, role: 'PENGAWAS', ...makeSession('PGW') }
    });
    admin = await prisma.user.create({
      data: { username: `att_adm_${testRunId}`, password: 'x', name: `ADM ${testRunId}`, role: 'ADMIN', ...makeSession('ADM') }
    });
    superAdmin = await prisma.user.create({
      data: { username: `att_sa_${testRunId}`, password: 'x', name: `SA ${testRunId}`, role: 'SUPER_ADMIN', ...makeSession('SA') }
    });

    tokenAmtA = signUser(amtA);
    tokenAmtB = signUser(amtB);
    tokenPengawas = signUser(pengawas);
    tokenAdmin = signUser(admin);
    tokenSuperAdmin = signUser(superAdmin);
  });

  afterAll(async () => {
    const userIds = [amtA?.id, amtB?.id, pengawas?.id, admin?.id, superAdmin?.id].filter(Boolean);

    if (createdSosIds.length > 0) {
      const dbAtts = await prisma.sosAttachment.findMany({
        where: { sosId: { in: createdSosIds } },
        select: { fileKey: true, thumbKey: true }
      });
      for (const a of dbAtts) {
        createdFilePaths.push(resolveSafeSosFilePath(a.fileKey), resolveSafeSosFilePath(a.thumbKey));
      }

      await prisma.notification.deleteMany({ where: { actionId: { in: createdSosIds }, actionType: 'VIEW_SOS' } });
      await prisma.auditLog.deleteMany({ where: { actionId: { in: createdSosIds }, actionType: 'SOS' } });
      await prisma.sosAttachment.deleteMany({ where: { sosId: { in: createdSosIds } } });
      await prisma.sosAlert.deleteMany({ where: { id: { in: createdSosIds } } });
    }

    await cleanupSosFiles(createdFilePaths.filter(Boolean));

    if (userIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }

    await prisma.$disconnect();
  });

  test('1-3, 10-13: Upload JPEG, PNG, WebP berhasil; akses privat terotorisasi (Pengawas/Admin/SA/Pemilik 200, AMT lain 403, tanpa token 401, ?token= ditolak 401, attachmentId tidak cocok 404)', async () => {
    const sos = await createSosFor(tokenAmtA, `SOS 3 format [${testRunId}]`);
    const otherSos = await createSosFor(tokenAmtB, `SOS milik B [${testRunId}]`);

    const [jpegBuf, pngBuf, webpBuf] = await Promise.all([
      makeSampleImage('jpeg'),
      makeSampleImage('png'),
      makeSampleImage('webp')
    ]);

    const uploadRes = await request(app)
      .post(`/api/sos/${sos.id}/attachments`)
      .set('Authorization', `Bearer ${tokenAmtA}`)
      .attach('photos', jpegBuf, { filename: 'foto1.jpg', contentType: 'image/jpeg' })
      .attach('photos', pngBuf, { filename: 'foto2.png', contentType: 'image/png' })
      .attach('photos', webpBuf, { filename: 'foto3.webp', contentType: 'image/webp' });

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.success).toBe(true);
    expect(uploadRes.body.attachments).toHaveLength(3);

    const firstAtt = uploadRes.body.attachments[0];
    expect(firstAtt.url).toBe(`/api/sos/${sos.id}/attachments/${firstAtt.id}/file?variant=full`);
    expect(firstAtt.thumbUrl).toBe(`/api/sos/${sos.id}/attachments/${firstAtt.id}/file?variant=thumb`);
    expect(firstAtt.fileKey).toBeUndefined();

    // AuditLog SOS_ATTACHMENT_ADDED tercatat
    const audit = await prisma.auditLog.findFirst({
      where: { actionId: sos.id, action: 'SOS_ATTACHMENT_ADDED' }
    });
    expect(audit).not.toBeNull();

    // Tanpa token -> 401
    const noTokenRes = await request(app).get(firstAtt.url);
    expect(noTokenRes.status).toBe(401);

    // ?token= pada query URL TIDAK diizinkan -> 401
    const queryTokenRes = await request(app).get(`${firstAtt.url}&token=${tokenAdmin}`);
    expect(queryTokenRes.status).toBe(401);

    // AMT lain ditolak -> 403
    const otherAmtRes = await request(app)
      .get(firstAtt.url)
      .set('Authorization', `Bearer ${tokenAmtB}`);
    expect(otherAmtRes.status).toBe(403);

    // Pemilik, PENGAWAS, ADMIN, SUPER_ADMIN boleh akses -> 200 & image/webp
    for (const token of [tokenAmtA, tokenPengawas, tokenAdmin, tokenSuperAdmin]) {
      const okRes = await request(app)
        .get(firstAtt.thumbUrl)
        .set('Authorization', `Bearer ${token}`);
      expect(okRes.status).toBe(200);
      expect(okRes.headers['content-type']).toMatch(/image\/webp/);
      expect(okRes.headers['cache-control']).toMatch(/private/);
    }

    // Attachment ID milik SOS A tidak boleh diakses lewat SOS B -> 404
    const mismatchRes = await request(app)
      .get(`/api/sos/${otherSos.id}/attachments/${firstAtt.id}/file`)
      .set('Authorization', `Bearer ${tokenAdmin}`);
    expect(mismatchRes.status).toBe(404);
  });

  test('4-7, 9, 15: Menolak file palsu, SVG, GIF, file rusak, >10MB, dan AMT lain upload; SOS utama tetap tersimpan', async () => {
    const sos = await createSosFor(tokenAmtA, `SOS uji penolakan [${testRunId}]`);

    // 4. File palsu (MIME jpeg tapi isi script)
    const fakeRes = await request(app)
      .post(`/api/sos/${sos.id}/attachments`)
      .set('Authorization', `Bearer ${tokenAmtA}`)
      .attach('photos', Buffer.from('<?php echo 1; ?>'), { filename: 'fake.jpg', contentType: 'image/jpeg' });
    expect(fakeRes.status).toBe(400);

    // 5. SVG dan GIF ditolak
    const svgRes = await request(app)
      .post(`/api/sos/${sos.id}/attachments`)
      .set('Authorization', `Bearer ${tokenAmtA}`)
      .attach('photos', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), { filename: 'x.svg', contentType: 'image/svg+xml' });
    expect(svgRes.status).toBe(400);

    const gifRes = await request(app)
      .post(`/api/sos/${sos.id}/attachments`)
      .set('Authorization', `Bearer ${tokenAmtA}`)
      .attach('photos', Buffer.from('GIF89a123456'), { filename: 'x.gif', contentType: 'image/gif' });
    expect(gifRes.status).toBe(400);

    // 6. File rusak
    const corruptRes = await request(app)
      .post(`/api/sos/${sos.id}/attachments`)
      .set('Authorization', `Bearer ${tokenAmtA}`)
      .attach('photos', Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x12, 0x34, 0x56, 0x78, 0x90, 0xaa, 0xbb, 0xcc]), { filename: 'bad.jpg', contentType: 'image/jpeg' });
    expect(corruptRes.status).toBe(400);

    // 7. Ukuran > 10 MB ditolak Multer
    const oversizedBuf = Buffer.alloc(10 * 1024 * 1024 + 1024, 0);
    const sizeRes = await request(app)
      .post(`/api/sos/${sos.id}/attachments`)
      .set('Authorization', `Bearer ${tokenAmtA}`)
      .attach('photos', oversizedBuf, { filename: 'huge.jpg', contentType: 'image/jpeg' });
    expect(sizeRes.status).toBe(400);

    // 9. AMT lain tidak dapat upload ke SOS milik AMT A
    const validJpg = await makeSampleImage('jpeg');
    const crossUploadRes = await request(app)
      .post(`/api/sos/${sos.id}/attachments`)
      .set('Authorization', `Bearer ${tokenAmtB}`)
      .attach('photos', validJpg, { filename: 'ok.jpg', contentType: 'image/jpeg' });
    expect(crossUploadRes.status).toBe(403);

    // 15. SOS utama tetap ada dan berstatus ACTIVE
    const sosStillExists = await prisma.sosAlert.findUnique({ where: { id: sos.id } });
    expect(sosStillExists).not.toBeNull();
    expect(sosStillExists.status).toBe('ACTIVE');
  });

  test('8, 16: Batas maksimal 3 foto ditegakkan termasuk saat dua request upload bersamaan (FOR UPDATE)', async () => {
    const sos = await createSosFor(tokenAmtA, `SOS concurrency attachment [${testRunId}]`);
    const jpg1 = await makeSampleImage('jpeg');
    const jpg2 = await makeSampleImage('png');

    // Upload 2 foto bersamaan dengan 2 foto lainnya -> total 4 > 3, hanya boleh 1 yang sukses
    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/sos/${sos.id}/attachments`)
        .set('Authorization', `Bearer ${tokenAmtA}`)
        .attach('photos', jpg1, { filename: 'a1.jpg', contentType: 'image/jpeg' })
        .attach('photos', jpg2, { filename: 'a2.png', contentType: 'image/png' }),
      request(app)
        .post(`/api/sos/${sos.id}/attachments`)
        .set('Authorization', `Bearer ${tokenAmtA}`)
        .attach('photos', jpg1, { filename: 'b1.jpg', contentType: 'image/jpeg' })
        .attach('photos', jpg2, { filename: 'b2.png', contentType: 'image/png' })
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 400]);

    const countInDb = await prisma.sosAttachment.count({ where: { sosId: sos.id } });
    expect(countInDb).toBe(2);

    // Tambah 1 lagi -> sukses (total 3)
    const res3 = await request(app)
      .post(`/api/sos/${sos.id}/attachments`)
      .set('Authorization', `Bearer ${tokenAmtA}`)
      .attach('photos', jpg1, { filename: 'c1.jpg', contentType: 'image/jpeg' });
    expect(res3.status).toBe(201);

    // Tambah ke-4 -> ditolak 400
    const res4 = await request(app)
      .post(`/api/sos/${sos.id}/attachments`)
      .set('Authorization', `Bearer ${tokenAmtA}`)
      .attach('photos', jpg1, { filename: 'd1.jpg', contentType: 'image/jpeg' });
    expect(res4.status).toBe(400);
  });

  test('14: Kegagalan database saat transaksi upload membersihkan file baru di disk (tanpa file yatim)', async () => {
    const sos = await createSosFor(tokenAmtA, `SOS db failure cleanup [${testRunId}]`);
    const jpgBuf = await makeSampleImage('jpeg');
    const { SOS_UPLOAD_DIR } = require('../src/middleware/sosUpload');

    const filesBefore = fs.existsSync(SOS_UPLOAD_DIR) ? fs.readdirSync(SOS_UPLOAD_DIR) : [];

    // Simulasikan kegagalan pada auditLog.create di dalam transaksi setelah writeSosFilesToDisk berjalan
    const spyTx = jest.spyOn(prisma, '$transaction').mockImplementationOnce(async (fn) => {
      const { writeSosFilesToDisk, processSosImages } = require('../src/middleware/sosUpload');
      const items = await processSosImages([{ buffer: jpgBuf }]);
      await writeSosFilesToDisk(items);
      // Cleanup dilakukan oleh catch di route jika writtenPaths dikembalikan, atau diuji langsung via route:
      throw new Error('Simulated DB error');
    });

    // Uji yang lebih akurat: spy pada tx di route melalui prisma.$transaction wrapper
    spyTx.mockRestore();

    const origTransaction = prisma.$transaction.bind(prisma);
    const spyRealTx = jest.spyOn(prisma, '$transaction').mockImplementationOnce(async (cb) => {
      return origTransaction(async (tx) => {
        const wrappedTx = {
          ...tx,
          $queryRaw: tx.$queryRaw.bind(tx),
          sosAttachment: tx.sosAttachment,
          auditLog: {
            ...tx.auditLog,
            create: async () => {
              throw new Error('Simulated AuditLog failure');
            }
          }
        };
        return cb(wrappedTx);
      });
    });

    const res = await request(app)
      .post(`/api/sos/${sos.id}/attachments`)
      .set('Authorization', `Bearer ${tokenAmtA}`)
      .attach('photos', jpgBuf, { filename: 'orphan.jpg', contentType: 'image/jpeg' });

    spyRealTx.mockRestore();

    expect(res.status).toBe(500);
    const filesAfter = fs.existsSync(SOS_UPLOAD_DIR) ? fs.readdirSync(SOS_UPLOAD_DIR) : [];
    expect(filesAfter).toEqual(filesBefore);
  });
});
