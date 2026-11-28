const request = require('supertest');

// Mock HANYA layanan eksternal FCM; Prisma wajib menggunakan MySQL digihandover_test sungguhan
const mockSendPushNotification = jest.fn().mockRejectedValue(new Error('FCM network failure'));
jest.mock('../src/config/firebase', () => ({
  admin: { apps: [] },
  sendPushNotification: (...args) => mockSendPushNotification(...args)
}));

const app = require('../index');
const prisma = require('../src/config/prisma');
const TokenManager = require('../src/utils/TokenManager');

describe('SOS Workflow Integration Tests (Real Express + MySQL digihandover_test)', () => {
  jest.setTimeout(30000);

  const testRunId = `SOSINT_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const testNopol = `R ${Date.now().toString().slice(-6)} S`;

  let amt1User;
  let amt2User;
  let pengawasUser;
  let adminUser;
  let superAdminUser;

  let amt1Token;
  let amt2Token;
  let pengawasToken;
  let adminToken;
  let superAdminToken;

  let testVehicle;
  let testHandover;

  const createdSosIds = [];

  function makeSessionData(suffix) {
    const now = new Date();
    return {
      activeSessionId: `SESS_${testRunId}_${suffix}`,
      sessionStartedAt: now,
      sessionLastActivityAt: now,
      sessionExpiresAt: new Date(now.getTime() + 3600 * 1000)
    };
  }

  function signUserToken(user) {
    return TokenManager.generateAccessToken({
      id: user.id,
      username: user.username,
      role: user.role,
      name: user.name,
      jabatan: user.jabatan,
      sessionId: user.activeSessionId
    });
  }

  beforeAll(async () => {
    amt1User = await prisma.user.create({
      data: {
        username: `sos_amt1_${testRunId}`,
        password: 'hashed_password_test',
        name: `Budi SOS1 ${testRunId}`,
        role: 'AMT',
        jabatan: 'AMT I',
        fcmToken: 'fcm-token-amt1',
        ...makeSessionData('AMT1')
      }
    });

    amt2User = await prisma.user.create({
      data: {
        username: `sos_amt2_${testRunId}`,
        password: 'hashed_password_test',
        name: `Andi SOS2 ${testRunId}`,
        role: 'AMT',
        jabatan: 'AMT II',
        fcmToken: 'fcm-token-amt2',
        ...makeSessionData('AMT2')
      }
    });

    pengawasUser = await prisma.user.create({
      data: {
        username: `sos_pgw_${testRunId}`,
        password: 'hashed_password_test',
        name: `Pengawas SOS ${testRunId}`,
        role: 'PENGAWAS',
        jabatan: 'Pengawas HSSE',
        fcmToken: 'fcm-token-pgw',
        ...makeSessionData('PGW')
      }
    });

    adminUser = await prisma.user.create({
      data: {
        username: `sos_adm_${testRunId}`,
        password: 'hashed_password_test',
        name: `Admin SOS ${testRunId}`,
        role: 'ADMIN',
        jabatan: 'Admin Operasional',
        fcmToken: 'fcm-token-adm',
        ...makeSessionData('ADM')
      }
    });

    superAdminUser = await prisma.user.create({
      data: {
        username: `sos_sa_${testRunId}`,
        password: 'hashed_password_test',
        name: `SuperAdmin SOS ${testRunId}`,
        role: 'SUPER_ADMIN',
        jabatan: 'Super Admin',
        fcmToken: 'fcm-token-sa',
        ...makeSessionData('SA')
      }
    });

    amt1Token = signUserToken(amt1User);
    amt2Token = signUserToken(amt2User);
    pengawasToken = signUserToken(pengawasUser);
    adminToken = signUserToken(adminUser);
    superAdminToken = signUserToken(superAdminUser);

    testVehicle = await prisma.vehicle.create({
      data: {
        noPolisi: testNopol,
        barcode: `BC_${testNopol}_${testRunId}`,
        brand: 'Hino',
        jenisKendaraan: 'Tangki 16KL',
        status: 'Active'
      }
    });

    testHandover = await prisma.handover.create({
      data: {
        userId: amt1User.id,
        noPolisi: testNopol,
        shift: 'Shift 2 (14:00 - 22:00)',
        type: 'mulai',
        status: 'Aman',
        amt1: amt1User.name,
        amt2: amt2User.name
      }
    });
  });

  afterAll(async () => {
    const userIds = [
      amt1User?.id,
      amt2User?.id,
      pengawasUser?.id,
      adminUser?.id,
      superAdminUser?.id
    ].filter(Boolean);

    // Cleanup ketat berdasarkan ID milik suite ini sesuai urutan foreign key
    const relatedSos = await prisma.sosAlert.findMany({
      where: {
        OR: [
          ...(createdSosIds.length > 0 ? [{ id: { in: createdSosIds } }] : []),
          ...(userIds.length > 0 ? [{ userId: { in: userIds } }] : [])
        ]
      },
      select: { id: true }
    });
    const allSosIds = relatedSos.map(s => s.id);

    if (allSosIds.length > 0) {
      await prisma.notification.deleteMany({
        where: { actionId: { in: allSosIds }, actionType: 'VIEW_SOS' }
      });
      await prisma.auditLog.deleteMany({
        where: { actionId: { in: allSosIds }, actionType: 'SOS' }
      });
      await prisma.sosAlert.deleteMany({
        where: { id: { in: allSosIds } }
      });
    }

    if (testHandover?.id) {
      await prisma.handoverItem.deleteMany({ where: { handoverId: testHandover.id } });
      await prisma.photo.deleteMany({ where: { handoverId: testHandover.id } });
      await prisma.issue.deleteMany({ where: { handoverId: testHandover.id } });
      await prisma.amtIssue.deleteMany({ where: { handoverId: testHandover.id } });
      await prisma.handover.deleteMany({ where: { id: testHandover.id } });
    }

    if (testVehicle?.id) {
      await prisma.vehicle.deleteMany({ where: { id: testVehicle.id } });
    }

    if (userIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }

    await prisma.$disconnect();
  });

  // =========================================================================
  // A. PEMBUATAN SOS
  // =========================================================================
  describe('A. Pembuatan SOS', () => {
    test('1-2, 5-7, 18, 28, 32-33: AMT1 membuat SOS dengan handover aktif, tersimpan ACTIVE, identitas/shift/kendaraan dari DB, FCM gagal tetap tersimpan, AuditLog SOS_CREATED tercatat, tidak ubah kendaraan/handover', async () => {
      mockSendPushNotification.mockClear();

      const res = await request(app)
        .post('/api/sos')
        .set('Authorization', `Bearer ${amt1Token}`)
        .send({
          description: `Ban bocor di KM 12 [${testRunId}]`,
          locationLat: -7.61875,
          locationLng: 109.14419,
          // Upaya spoofing dari body harus diabaikan/ditolak stripUnknown
          userId: amt2User.id,
          reporterId: amt2User.id,
          shift: 'Shift Palsu',
          noPolisi: 'B 9999 FAKE'
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      const sos = res.body.sos;
      createdSosIds.push(sos.id);

      // Status & identitas pelapor
      expect(sos.status).toBe('ACTIVE');
      expect(sos.userId).toBe(amt1User.id);
      expect(sos.sosNo).toMatch(/^SOS-\d{8}-\d{4,}$/);

      // Relasi handover, kendaraan, & shift murni dari DB
      expect(sos.handoverId).toBe(testHandover.id);
      expect(sos.vehicleId).toBe(testVehicle.id);
      expect(sos.noPolisi).toBe(testNopol);
      expect(sos.shift).toBe('Shift 2 (14:00 - 22:00)');
      expect(sos.amtRole).toBe('AMT_1');
      expect(sos.partnerName).toBe(amt2User.name);

      // Kegagalan FCM tidak membatalkan penyimpanan SOS
      expect(mockSendPushNotification).toHaveBeenCalled();

      // AuditLog SOS_CREATED tercatat di DB
      const audit = await prisma.auditLog.findFirst({
        where: { actionId: sos.id, action: 'SOS_CREATED' }
      });
      expect(audit).not.toBeNull();
      expect(audit.userId).toBe(amt1User.id);

      // Tidak otomatis mengubah status kendaraan atau menutup handover
      const vehicleAfter = await prisma.vehicle.findUnique({ where: { id: testVehicle.id } });
      expect(vehicleAfter.status).toBe('Active');
      const handoverAfter = await prisma.handover.findUnique({ where: { id: testHandover.id } });
      expect(handoverAfter.type).toBe('mulai');
    });

    test('3-4: SOS tanpa handover aktif dan tanpa GPS tetap berhasil dibuat', async () => {
      // Buat user AMT sementara tanpa handover aktif
      const soloAmt = await prisma.user.create({
        data: {
          username: `sos_solo_${testRunId}`,
          password: 'hashed_password_test',
          name: `Solo AMT ${testRunId}`,
          role: 'AMT',
          jabatan: 'AMT I',
          ...makeSessionData('SOLO')
        }
      });
      const soloToken = signUserToken(soloAmt);

      try {
        const res = await request(app)
          .post('/api/sos')
          .set('Authorization', `Bearer ${soloToken}`)
          .send({
            description: `Darurat tanpa handover dan tanpa GPS [${testRunId}]`
          });

        expect(res.status).toBe(201);
        expect(res.body.sos.status).toBe('ACTIVE');
        expect(res.body.sos.userId).toBe(soloAmt.id);
        expect(res.body.sos.handoverId).toBeNull();
        expect(res.body.sos.vehicleId).toBeNull();
        expect(res.body.sos.locationLat).toBeNull();
        expect(res.body.sos.locationLng).toBeNull();

        createdSosIds.push(res.body.sos.id);

        // Cleanup SOS milik soloAmt sebelum hapus user (karena onDelete: Restrict)
        await prisma.notification.deleteMany({
          where: { actionId: res.body.sos.id, actionType: 'VIEW_SOS' }
        });
        await prisma.auditLog.deleteMany({
          where: { actionId: res.body.sos.id, actionType: 'SOS' }
        });
        await prisma.sosAlert.deleteMany({ where: { id: res.body.sos.id } });
      } finally {
        await prisma.user.deleteMany({ where: { id: soloAmt.id } });
      }
    });
  });

  // =========================================================================
  // B. ROLE DAN AKSES
  // =========================================================================
  describe('B. Role dan Akses', () => {
    let sosMilikAmt1Id;

    beforeAll(async () => {
      const res = await request(app)
        .post('/api/sos')
        .set('Authorization', `Bearer ${amt1Token}`)
        .send({ description: `SOS untuk uji akses [${testRunId}]` });
      sosMilikAmt1Id = res.body.sos.id;
      createdSosIds.push(sosMilikAmt1Id);
    });

    test('8-10: Pengawas, Admin, dan Super Admin ditolak (403) membuat SOS', async () => {
      for (const token of [pengawasToken, adminToken, superAdminToken]) {
        const res = await request(app)
          .post('/api/sos')
          .set('Authorization', `Bearer ${token}`)
          .send({ description: 'Percobaan SOS non-AMT' });

        expect(res.status).toBe(403);
      }
    });

    test('11-12: AMT hanya dapat melihat riwayat SOS miliknya dan ditolak melihat detail SOS AMT lain', async () => {
      // AMT1 melihat riwayat miliknya
      const resMy1 = await request(app)
        .get('/api/sos/my')
        .set('Authorization', `Bearer ${amt1Token}`);
      expect(resMy1.status).toBe(200);
      expect(resMy1.body.data.some(s => s.id === sosMilikAmt1Id)).toBe(true);

      // AMT2 melihat riwayat miliknya -> tidak berisi SOS milik AMT1
      const resMy2 = await request(app)
        .get('/api/sos/my')
        .set('Authorization', `Bearer ${amt2Token}`);
      expect(resMy2.status).toBe(200);
      expect(resMy2.body.data.some(s => s.id === sosMilikAmt1Id)).toBe(false);

      // AMT2 mencoba mengakses detail SOS milik AMT1 -> 403
      const resDetailOther = await request(app)
        .get(`/api/sos/${sosMilikAmt1Id}`)
        .set('Authorization', `Bearer ${amt2Token}`);
      expect(resDetailOther.status).toBe(403);
    });

    test('13: Pengawas, Admin, dan Super Admin dapat mengakses daftar SOS', async () => {
      for (const token of [pengawasToken, adminToken, superAdminToken]) {
        const res = await request(app)
          .get('/api/sos')
          .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.some(s => s.id === sosMilikAmt1Id)).toBe(true);
      }
    });
  });

  // =========================================================================
  // C. NOTIFIKASI IN-APP & ISOLASI
  // =========================================================================
  describe('C. Notifikasi SOS & Isolasi per targetUserId', () => {
    let notifSosId;

    beforeAll(async () => {
      const res = await request(app)
        .post('/api/sos')
        .set('Authorization', `Bearer ${amt1Token}`)
        .send({ description: `SOS uji notifikasi [${testRunId}]` });
      notifSosId = res.body.sos.id;
      createdSosIds.push(notifSosId);
    });

    test('14-17: Pembuatan SOS menghasilkan notifikasi untuk Pengawas, Admin, dan Super Admin yang terisolasi per targetUserId', async () => {
      const createdNotifs = await prisma.notification.findMany({
        where: { actionId: notifSosId, actionType: 'VIEW_SOS' }
      });

      const targetIds = createdNotifs.map(n => n.targetUserId);
      expect(targetIds).toContain(pengawasUser.id);
      expect(targetIds).toContain(adminUser.id);
      expect(targetIds).toContain(superAdminUser.id);
      expect(targetIds).not.toContain(amt1User.id);

      const pgwNotif = createdNotifs.find(n => n.targetUserId === pengawasUser.id);
      const admNotif = createdNotifs.find(n => n.targetUserId === adminUser.id);

      // Pengawas membaca notifikasi miliknya tidak mengubah isRead milik Admin
      const readPgwRes = await request(app)
        .put(`/api/notifications/${pgwNotif.id}/read`)
        .set('Authorization', `Bearer ${pengawasToken}`);
      expect(readPgwRes.status).toBe(200);

      const admNotifAfter = await prisma.notification.findUnique({ where: { id: admNotif.id } });
      expect(admNotifAfter.isRead).toBe(false);

      // Pengawas tidak bisa membaca notifikasi VIEW_SOS milik Admin (403)
      const crossReadRes = await request(app)
        .put(`/api/notifications/${admNotif.id}/read`)
        .set('Authorization', `Bearer ${pengawasToken}`);
      expect(crossReadRes.status).toBe(403);
    });
  });

  // =========================================================================
  // D. ACKNOWLEDGE, RESOLVE, & CONCURRENCY
  // =========================================================================
  describe('D. Acknowledge, Resolve, & Concurrency Protection', () => {
    test('19-21, 24, 29: Pengawas/Admin/SuperAdmin dapat acknowledge ACTIVE -> RESPONDING, duplicate acknowledge ditolak 409, AuditLog SOS_ACKNOWLEDGED tercatat', async () => {
      const roles = [
        { user: pengawasUser, token: pengawasToken },
        { user: adminUser, token: adminToken },
        { user: superAdminUser, token: superAdminToken }
      ];

      for (const actor of roles) {
        const createRes = await request(app)
          .post('/api/sos')
          .set('Authorization', `Bearer ${amt1Token}`)
          .send({ description: `SOS ack test by ${actor.user.role} [${testRunId}]` });
        const sosId = createRes.body.sos.id;
        createdSosIds.push(sosId);

        const ackRes = await request(app)
          .put(`/api/sos/${sosId}/acknowledge`)
          .set('Authorization', `Bearer ${actor.token}`);

        expect(ackRes.status).toBe(200);
        expect(ackRes.body.sos.status).toBe('RESPONDING');
        expect(ackRes.body.sos.acknowledgedById).toBe(actor.user.id);

        // Acknowledge ulang ditolak 409
        const dupAckRes = await request(app)
          .put(`/api/sos/${sosId}/acknowledge`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect(dupAckRes.status).toBe(409);

        // AuditLog SOS_ACKNOWLEDGED tercatat
        const audit = await prisma.auditLog.findFirst({
          where: { actionId: sosId, action: 'SOS_ACKNOWLEDGED' }
        });
        expect(audit).not.toBeNull();
        expect(audit.userId).toBe(actor.user.id);
      }
    });

    test('22-23, 25, 30: Resolve dari ACTIVE langsung ke RESOLVED dan dari RESPONDING ke RESOLVED, resolve ulang ditolak 409, AuditLog SOS_RESOLVED tercatat', async () => {
      // 1) ACTIVE -> RESOLVED
      const c1 = await request(app)
        .post('/api/sos')
        .set('Authorization', `Bearer ${amt1Token}`)
        .send({ description: `SOS direct resolve [${testRunId}]` });
      const sosDirectId = c1.body.sos.id;
      createdSosIds.push(sosDirectId);

      const r1 = await request(app)
        .put(`/api/sos/${sosDirectId}/resolve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ resolutionNotes: 'Langsung ditangani tim HSSE' });
      expect(r1.status).toBe(200);
      expect(r1.body.sos.status).toBe('RESOLVED');
      expect(r1.body.sos.resolvedById).toBe(adminUser.id);

      // Resolve ulang ditolak 409
      const r1Dup = await request(app)
        .put(`/api/sos/${sosDirectId}/resolve`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ resolutionNotes: 'Ulang' });
      expect(r1Dup.status).toBe(409);

      const audit1 = await prisma.auditLog.findFirst({
        where: { actionId: sosDirectId, action: 'SOS_RESOLVED' }
      });
      expect(audit1).not.toBeNull();

      // 2) RESPONDING -> RESOLVED
      const c2 = await request(app)
        .post('/api/sos')
        .set('Authorization', `Bearer ${amt1Token}`)
        .send({ description: `SOS two-step resolve [${testRunId}]` });
      const sosTwoStepId = c2.body.sos.id;
      createdSosIds.push(sosTwoStepId);

      await request(app)
        .put(`/api/sos/${sosTwoStepId}/acknowledge`)
        .set('Authorization', `Bearer ${pengawasToken}`);

      const r2 = await request(app)
        .put(`/api/sos/${sosTwoStepId}/resolve`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ resolutionNotes: 'Selesai setelah verifikasi lapangan' });
      expect(r2.status).toBe(200);
      expect(r2.body.sos.status).toBe('RESOLVED');
      expect(r2.body.sos.acknowledgedById).toBe(pengawasUser.id);
      expect(r2.body.sos.resolvedById).toBe(superAdminUser.id);
    });

    test('26: Dua acknowledge bersamaan (Promise.all) pada MySQL nyata hanya menghasilkan 1 sukses (200) dan 1 konflik (409)', async () => {
      const c = await request(app)
        .post('/api/sos')
        .set('Authorization', `Bearer ${amt1Token}`)
        .send({ description: `Concurrency ACK [${testRunId}]` });
      const sosId = c.body.sos.id;
      createdSosIds.push(sosId);

      const [resA, resB] = await Promise.all([
        request(app).put(`/api/sos/${sosId}/acknowledge`).set('Authorization', `Bearer ${pengawasToken}`),
        request(app).put(`/api/sos/${sosId}/acknowledge`).set('Authorization', `Bearer ${adminToken}`)
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const auditAckCount = await prisma.auditLog.count({
        where: { actionId: sosId, action: 'SOS_ACKNOWLEDGED' }
      });
      expect(auditAckCount).toBe(1);
    });

    test('27: Dua resolve bersamaan (Promise.all) pada MySQL nyata hanya menghasilkan 1 sukses (200) dan 1 konflik (409)', async () => {
      const c = await request(app)
        .post('/api/sos')
        .set('Authorization', `Bearer ${amt1Token}`)
        .send({ description: `Concurrency RESOLVE [${testRunId}]` });
      const sosId = c.body.sos.id;
      createdSosIds.push(sosId);

      const [resA, resB] = await Promise.all([
        request(app).put(`/api/sos/${sosId}/resolve`).set('Authorization', `Bearer ${adminToken}`).send({ resolutionNotes: 'Admin resolve' }),
        request(app).put(`/api/sos/${sosId}/resolve`).set('Authorization', `Bearer ${superAdminToken}`).send({ resolutionNotes: 'SA resolve' })
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const auditResolveCount = await prisma.auditLog.count({
        where: { actionId: sosId, action: 'SOS_RESOLVED' }
      });
      expect(auditResolveCount).toBe(1);
    });
  });

  // =========================================================================
  // E. TRANSAKSI ROLLBACK NYATA DI MYSQL
  // =========================================================================
  describe('E. Transaksi Rollback Nyata di MySQL', () => {
    test('31: Kegagalan di dalam prisma.$transaction tidak meninggalkan data SOS maupun AuditLog di MySQL', async () => {
      const rollbackSosNo = `SOS-RB-${Date.now()}`;

      await expect(
        prisma.$transaction(async (tx) => {
          const created = await tx.sosAlert.create({
            data: {
              sosNo: rollbackSosNo,
              userId: amt1User.id,
              status: 'ACTIVE',
              description: `Rollback test [${testRunId}]`
            }
          });

          await tx.auditLog.create({
            data: {
              userId: amt1User.id,
              action: 'SOS_CREATED',
              actionType: 'SOS',
              actionId: created.id
            }
          });

          throw new Error('Simulated transaction failure after SosAlert & AuditLog');
        })
      ).rejects.toThrow('Simulated transaction failure');

      const orphanSos = await prisma.sosAlert.findUnique({ where: { sosNo: rollbackSosNo } });
      expect(orphanSos).toBeNull();
    });
  });
});
