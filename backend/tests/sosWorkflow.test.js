const request = require('supertest');

// Mock Prisma & Firebase BEFORE importing app so no real DB or Firebase calls occur
const mockState = {
  users: [
    { id: 'USR-AMT1', username: 'amt1', role: 'AMT', name: 'Budi Santoso', jabatan: 'AMT I', deletedAt: null, activeSessionId: 'S-AMT1', sessionStartedAt: new Date(), sessionLastActivityAt: new Date(), sessionExpiresAt: new Date(Date.now() + 3600000), fcmToken: 'fcm-amt1' },
    { id: 'USR-AMT2', username: 'amt2', role: 'AMT', name: 'Andi Wijaya', jabatan: 'AMT II', deletedAt: null, activeSessionId: 'S-AMT2', sessionStartedAt: new Date(), sessionLastActivityAt: new Date(), sessionExpiresAt: new Date(Date.now() + 3600000), fcmToken: null },
    { id: 'USR-LEG', username: 'legacy1', role: 'USER', name: 'Budi', jabatan: 'AMT I', deletedAt: null, activeSessionId: 'S-LEG', sessionStartedAt: new Date(), sessionLastActivityAt: new Date(), sessionExpiresAt: new Date(Date.now() + 3600000), fcmToken: null },
    { id: 'USR-PGW', username: 'pengawas1', role: 'PENGAWAS', name: 'Pengawas Lapangan', jabatan: 'Pengawas', deletedAt: null, activeSessionId: 'S-PGW', sessionStartedAt: new Date(), sessionLastActivityAt: new Date(), sessionExpiresAt: new Date(Date.now() + 3600000), fcmToken: 'fcm-pgw' },
    { id: 'USR-ADM', username: 'admin1', role: 'ADMIN', name: 'Admin Distribusi', jabatan: 'Admin', deletedAt: null, activeSessionId: 'S-ADM', sessionStartedAt: new Date(), sessionLastActivityAt: new Date(), sessionExpiresAt: new Date(Date.now() + 3600000), fcmToken: 'fcm-adm' },
    { id: 'USR-SA', username: 'superadmin1', role: 'SUPER_ADMIN', name: 'Super Admin', jabatan: 'Super Admin', deletedAt: null, activeSessionId: 'S-SA', sessionStartedAt: new Date(), sessionLastActivityAt: new Date(), sessionExpiresAt: new Date(Date.now() + 3600000), fcmToken: 'fcm-sa' }
  ],
  vehicles: [
    { id: 'VH-001', noPolisi: 'B 9001 PERT', barcode: 'BC_B9001PERT', brand: 'Hino', jenisKendaraan: 'Tangki 16KL', status: 'Active' }
  ],
  handovers: [],
  sosAlerts: [],
  notifications: [],
  auditLogs: [],
  failNextAuditLog: false
};

let seq = 1;
const nextId = (prefix) => `${prefix}-${String(seq++).padStart(4, '0')}`;

const mockSendPush = jest.fn().mockRejectedValue(new Error('Firebase unavailable'));

jest.mock('../src/config/firebase', () => ({
  admin: { apps: [] },
  sendPushNotification: (...args) => mockSendPush(...args)
}));

const matchCond = (n, cond) => {
  if (!cond) return true;
  if (cond.targetUserId !== undefined) return n.targetUserId === cond.targetUserId;
  if (cond.isRead !== undefined && n.isRead !== cond.isRead) return false;
  if (cond.actionType?.not !== undefined && n.actionType === cond.actionType.not) return false;
  if (cond.actionType === null && n.actionType !== null && n.actionType !== undefined) return false;
  if (cond.targetRole?.in && !cond.targetRole.in.includes(n.targetRole)) return false;
  if (cond.OR) return cond.OR.some((sub) => matchCond(n, sub));
  if (cond.AND) return cond.AND.every((sub) => matchCond(n, sub));
  return true;
};

jest.mock('../src/config/prisma', () => {
  const buildPrisma = () => ({
    $queryRaw: jest.fn().mockResolvedValue([{ 1: 1 }]),
    $transaction: jest.fn(async (cb) => {
      const snapSos = structuredClone(mockState.sosAlerts);
      const snapLogs = structuredClone(mockState.auditLogs);
      try {
        return await cb(buildPrisma());
      } catch (err) {
        mockState.sosAlerts = snapSos;
        mockState.auditLogs = snapLogs;
        throw err;
      }
    }),
    user: {
      findUnique: jest.fn(async ({ where }) => mockState.users.find(u => u.id === where.id) || null),
      findFirst: jest.fn(async ({ where }) => mockState.users.find(u =>
        (!where.id || u.id === where.id) &&
        (where.deletedAt === undefined || u.deletedAt === where.deletedAt)
      ) || null),
      findMany: jest.fn(async ({ where }) => mockState.users.filter(u => {
        if (where?.deletedAt === null && u.deletedAt !== null) return false;
        if (where?.role?.in && !where.role.in.includes(u.role)) return false;
        return true;
      })),
      count: jest.fn(async ({ where }) => mockState.users.filter(u =>
        (!where?.name || u.name === where.name) &&
        (where?.deletedAt === undefined || u.deletedAt === where.deletedAt)
      ).length),
      update: jest.fn(async ({ where, data }) => {
        const u = mockState.users.find(x => x.id === where.id);
        if (u) Object.assign(u, data);
        return u;
      })
    },
    vehicle: {
      findUnique: jest.fn(async ({ where }) => mockState.vehicles.find(v => v.noPolisi === where.noPolisi || v.id === where.id) || null)
    },
    handover: {
      findFirst: jest.fn(async ({ where }) => {
        const list = mockState.handovers.filter(h => {
          if (where?.userId && h.userId !== where.userId) return false;
          if (where?.noPolisi && h.noPolisi !== where.noPolisi) return false;
          if (where?.type && h.type !== where.type) return false;
          return true;
        });
        return list[0] || null;
      }),
      findMany: jest.fn(async ({ where }) => mockState.handovers.filter(h => {
        if (where?.type && h.type !== where.type) return false;
        if (where?.OR) {
          return where.OR.some(cond =>
            (cond.amt1 && h.amt1 === cond.amt1) || (cond.amt2 && h.amt2 === cond.amt2)
          );
        }
        return true;
      }))
    },
    sosAlert: {
      count: jest.fn(async ({ where } = {}) => mockState.sosAlerts.filter(s => {
        if (where?.status && s.status !== where.status) return false;
        if (where?.sosNo?.startsWith && !(s.sosNo || '').startsWith(where.sosNo.startsWith)) return false;
        return true;
      }).length),
      create: jest.fn(async ({ data }) => {
        const item = {
          id: nextId('SOS'),
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
          reporter: mockState.users.find(u => u.id === data.userId) || null,
          handover: mockState.handovers.find(h => h.id === data.handoverId) || null,
          vehicle: mockState.vehicles.find(v => v.id === data.vehicleId) || null,
          acknowledgedBy: null,
          resolvedBy: null
        };
        mockState.sosAlerts.push(item);
        return item;
      }),
      findMany: jest.fn(async ({ where } = {}) => mockState.sosAlerts.filter(s => {
        if (where?.userId && s.userId !== where.userId) return false;
        if (where?.status && s.status !== where.status) return false;
        return true;
      })),
      findUnique: jest.fn(async ({ where }) => {
        const s = mockState.sosAlerts.find(x => x.id === where.id);
        if (!s) return null;
        return {
          ...s,
          reporter: mockState.users.find(u => u.id === s.userId) || null,
          acknowledgedBy: mockState.users.find(u => u.id === s.acknowledgedById) || null,
          resolvedBy: mockState.users.find(u => u.id === s.resolvedById) || null
        };
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        let count = 0;
        for (const s of mockState.sosAlerts) {
          const statusMatch = typeof where.status === 'string'
            ? s.status === where.status
            : (where.status?.in ? where.status.in.includes(s.status) : true);
          if (s.id === where.id && statusMatch) {
            Object.assign(s, data, { updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      })
    },
    notification: {
      createMany: jest.fn(async ({ data }) => {
        for (const d of data) {
          mockState.notifications.push({ id: nextId('NTF'), createdAt: new Date(), ...d });
        }
        return { count: data.length };
      }),
      create: jest.fn(async ({ data }) => {
        const n = { id: nextId('NTF'), createdAt: new Date(), ...data };
        mockState.notifications.push(n);
        return n;
      }),
      findMany: jest.fn(async ({ where } = {}) => {
        return mockState.notifications.filter(n => matchCond(n, where));
      }),
      findUnique: jest.fn(async ({ where }) => mockState.notifications.find(n => n.id === where.id) || null),
      update: jest.fn(async ({ where, data }) => {
        const n = mockState.notifications.find(x => x.id === where.id);
        if (n) Object.assign(n, data);
        return n;
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        let count = 0;
        for (const n of mockState.notifications) {
          if (where.actionId && n.actionId !== where.actionId) continue;
          if (!matchCond(n, where)) continue;
          Object.assign(n, data);
          count++;
        }
        return { count };
      })
    },
    auditLog: {
      create: jest.fn(async ({ data }) => {
        if (mockState.failNextAuditLog) {
          mockState.failNextAuditLog = false;
          throw new Error('AuditLog DB write error');
        }
        const log = { id: nextId('LOG'), createdAt: new Date(), ...data };
        mockState.auditLogs.push(log);
        return log;
      })
    }
  });
  return buildPrisma();
});

const app = require('../index');
const TokenManager = require('../src/utils/TokenManager');

const makeToken = (user) => TokenManager.generateAccessToken(user, user.activeSessionId);

describe('SOS Emergency Workflow & RBAC (Unit Tests with Mocked DB)', () => {
  const amt1 = mockState.users.find(u => u.id === 'USR-AMT1');
  const amt2 = mockState.users.find(u => u.id === 'USR-AMT2');
  const legacyUser = mockState.users.find(u => u.id === 'USR-LEG');
  const pengawas = mockState.users.find(u => u.id === 'USR-PGW');
  const admin = mockState.users.find(u => u.id === 'USR-ADM');
  const superAdmin = mockState.users.find(u => u.id === 'USR-SA');

  beforeEach(() => {
    mockState.handovers = [
      { id: 'HO-20261128-0001', handoverNo: 'HO-20261128-0001', userId: 'USR-AMT1', noPolisi: 'B 9001 PERT', shift: '07:00', type: 'mulai', status: 'Siap Operasi (Normal)', amt1: 'Budi Santoso', amt2: 'Andi Wijaya', timestamp: new Date(Date.now() - 600000), createdAt: new Date(Date.now() - 600000) }
    ];
    mockState.sosAlerts = [];
    mockState.notifications = [];
    mockState.auditLogs = [];
    mockState.failNextAuditLog = false;
    mockSendPush.mockClear();
  });

  test('1. AMT mengirim SOS: identitas, shift, dan kendaraan murni dari DB/JWT (req.body palsu diabaikan)', async () => {
    const res = await request(app)
      .post('/api/sos')
      .set('Authorization', `Bearer ${makeToken(amt1)}`)
      .send({
        userId: 'USR-AMT2',
        reporterId: 'USR-AMT2',
        shift: 'FAKE_SHIFT',
        noPolisi: 'B 9999 FAKE',
        handoverId: 'HO-FAKE',
        vehicleId: 'VH-FAKE',
        partnerName: 'Partner Palsu',
        description: 'Ban pecah di tol',
        locationLat: -6.2,
        locationLng: 106.8
      });

    expect(res.status).toBe(201);
    expect(res.body.sos.userId).toBe('USR-AMT1');
    expect(res.body.sos.status).toBe('ACTIVE');
    expect(res.body.sos.handoverId).toBe('HO-20261128-0001');
    expect(res.body.sos.vehicleId).toBe('VH-001');
    expect(res.body.sos.noPolisi).toBe('B 9001 PERT');
    expect(res.body.sos.shift).toBe('07:00');
    expect(res.body.sos.partnerName).toBe('Andi Wijaya');
    expect(mockState.auditLogs.some(l => l.action === 'SOS_CREATED')).toBe(true);
  });

  test('2. USER legacy dapat mengirim SOS tanpa handover & mengabaikan shift/identitas dari req.body', async () => {
    const res = await request(app)
      .post('/api/sos')
      .set('Authorization', `Bearer ${makeToken(legacyUser)}`)
      .send({ shift: 'SHIFT_BODY_IGNORED', description: 'Darurat di pool' });

    expect(res.status).toBe(201);
    expect(res.body.sos.userId).toBe('USR-LEG');
    // Nama parsial 'Budi' tidak boleh nyangkut ke handover 'Budi Santoso'
    expect(res.body.sos.handoverId).toBeNull();
    expect(res.body.sos.shift).toBeNull();

    const myRes = await request(app)
      .get('/api/sos/my')
      .set('Authorization', `Bearer ${makeToken(legacyUser)}`);
    expect(myRes.status).toBe(200);
    expect(myRes.body.data).toHaveLength(1);
  });

  test('3. PENGAWAS, ADMIN, dan SUPER_ADMIN ditolak (403) pada POST /api/sos dan GET /api/sos/my', async () => {
    for (const actor of [pengawas, admin, superAdmin]) {
      const postRes = await request(app)
        .post('/api/sos')
        .set('Authorization', `Bearer ${makeToken(actor)}`)
        .send({ description: 'Tes ilegal' });
      expect(postRes.status).toBe(403);

      const myRes = await request(app)
        .get('/api/sos/my')
        .set('Authorization', `Bearer ${makeToken(actor)}`);
      expect(myRes.status).toBe(403);
    }
  });

  test('4. AMT 2 terhubung ke handover aktif melalui exact full-name match', async () => {
    const res = await request(app)
      .post('/api/sos')
      .set('Authorization', `Bearer ${makeToken(amt2)}`)
      .send({ description: 'Kendala rem' });

    expect(res.status).toBe(201);
    expect(res.body.sos.handoverId).toBe('HO-20261128-0001');
    expect(res.body.sos.amtRole).toBe('AMT_2');
    expect(res.body.sos.partnerName).toBe('Budi Santoso');
  });

  test('5. SOS berlaku untuk semua shift dari DB & tetap berhasil tanpa handover aktif dan tanpa GPS', async () => {
    for (const dbShift of ['00:15', '07:00', '15:30', '23:45']) {
      mockState.handovers[0].shift = dbShift;
      const res = await request(app)
        .post('/api/sos')
        .set('Authorization', `Bearer ${makeToken(amt1)}`)
        .send({ description: `Darurat shift ${dbShift}` });

      expect(res.status).toBe(201);
      expect(res.body.sos.shift).toBe(dbShift);
      expect(res.body.sos.locationLat).toBeNull();
      expect(res.body.sos.locationLng).toBeNull();
    }

    // Tanpa handover aktif & tanpa GPS
    mockState.handovers = [];
    const noHandoverRes = await request(app)
      .post('/api/sos')
      .set('Authorization', `Bearer ${makeToken(amt1)}`)
      .send({ description: 'Tanpa handover & tanpa GPS' });

    expect(noHandoverRes.status).toBe(201);
    expect(noHandoverRes.body.sos.handoverId).toBeNull();
    expect(noHandoverRes.body.sos.vehicleId).toBeNull();
    expect(noHandoverRes.body.sos.noPolisi).toBeNull();
    expect(noHandoverRes.body.sos.shift).toBeNull();
  });

  test('6. Firebase gagal / tidak tersedia tetap menyimpan SOS dan notifikasi in-app ke 3 role', async () => {
    const res = await request(app)
      .post('/api/sos')
      .set('Authorization', `Bearer ${makeToken(amt1)}`)
      .send({ description: 'Darurat tanpa FCM' });

    expect(res.status).toBe(201);
    expect(mockState.sosAlerts).toHaveLength(1);
    const rolesNotified = mockState.notifications.map(n => n.targetRole).sort();
    expect(rolesNotified).toEqual(['ADMIN', 'PENGAWAS', 'SUPER_ADMIN']);
  });

  test('7. Isolasi notifikasi antar-role pada GET, PUT /:id/read, dan PUT /read-all + regresi notif lama', async () => {
    await request(app)
      .post('/api/sos')
      .set('Authorization', `Bearer ${makeToken(amt1)}`)
      .send({ description: 'Isolasi notif' });

    // Non-SOS notification (regresi)
    mockState.notifications.push({
      id: 'NTF-LEGACY',
      title: 'Isu Kendaraan',
      message: 'Ban tipis',
      type: 'WARNING',
      targetRole: 'ADMIN',
      targetUserId: null,
      actionType: 'VIEW_ISSUE',
      actionId: 'ISS-0001',
      isRead: false,
      createdAt: new Date()
    });

    // Pengawas hanya melihat miliknya
    const pgwList = await request(app).get('/api/notifications').set('Authorization', `Bearer ${makeToken(pengawas)}`);
    expect(pgwList.status).toBe(200);
    expect(pgwList.body.notifications.every(n => n.actionType !== 'VIEW_SOS' || n.targetUserId === pengawas.id)).toBe(true);

    // Admin melihat notif legacy + hanya VIEW_SOS miliknya sendiri
    const admList = await request(app).get('/api/notifications').set('Authorization', `Bearer ${makeToken(admin)}`);
    expect(admList.status).toBe(200);
    expect(admList.body.notifications.some(n => n.id === 'NTF-LEGACY')).toBe(true);
    expect(admList.body.notifications.filter(n => n.actionType === 'VIEW_SOS').every(n => n.targetUserId === admin.id)).toBe(true);

    // Pengawas menandai miliknya read -> Admin & Super Admin tetap unread
    const pgwNotif = mockState.notifications.find(n => n.targetRole === 'PENGAWAS');
    const readRes = await request(app)
      .put(`/api/notifications/${pgwNotif.id}/read`)
      .set('Authorization', `Bearer ${makeToken(pengawas)}`);
    expect(readRes.status).toBe(200);

    const admNotif = mockState.notifications.find(n => n.targetRole === 'ADMIN' && n.actionType === 'VIEW_SOS');
    const saNotif = mockState.notifications.find(n => n.targetRole === 'SUPER_ADMIN' && n.actionType === 'VIEW_SOS');
    expect(admNotif.isRead).toBe(false);
    expect(saNotif.isRead).toBe(false);

    // Admin read-all -> hanya menandai notif milik Admin & notif non-SOS ADMIN, tidak memengaruhi Super Admin
    const readAllAdm = await request(app)
      .put('/api/notifications/read-all')
      .set('Authorization', `Bearer ${makeToken(admin)}`);
    expect(readAllAdm.status).toBe(200);
    expect(admNotif.isRead).toBe(true);
    expect(saNotif.isRead).toBe(false);

    // Admin tidak boleh membaca notifikasi SOS milik Super Admin
    const crossRead = await request(app)
      .put(`/api/notifications/${saNotif.id}/read`)
      .set('Authorization', `Bearer ${makeToken(admin)}`);
    expect(crossRead.status).toBe(403);
  });

  test('8. Concurrency & AuditLog atomicity: 200 vs 409, tanpa AuditLog duplikat, dan rollback jika AuditLog gagal', async () => {
    const createRes = await request(app)
      .post('/api/sos')
      .set('Authorization', `Bearer ${makeToken(amt1)}`)
      .send({ description: 'Butuh bantuan segera' });
    const sosId = createRes.body.sos.id;

    const [r1, r2] = await Promise.all([
      request(app).put(`/api/sos/${sosId}/acknowledge`).set('Authorization', `Bearer ${makeToken(pengawas)}`),
      request(app).put(`/api/sos/${sosId}/acknowledge`).set('Authorization', `Bearer ${makeToken(admin)}`)
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    // AuditLog SOS_ACKNOWLEDGED hanya dibuat 1 kali (tidak dibuat untuk yang count === 0)
    expect(mockState.auditLogs.filter(l => l.action === 'SOS_ACKNOWLEDGED')).toHaveLength(1);

    // Simulasi kegagalan AuditLog saat resolve -> rollback status SOS tetap RESPONDING
    mockState.failNextAuditLog = true;
    const failedResolve = await request(app)
      .put(`/api/sos/${sosId}/resolve`)
      .set('Authorization', `Bearer ${makeToken(superAdmin)}`)
      .send({ resolutionNotes: 'Harus rollback' });
    expect(failedResolve.status).toBe(500);
    expect(mockState.sosAlerts.find(s => s.id === sosId).status).toBe('RESPONDING');
    expect(mockState.auditLogs.filter(l => l.action === 'SOS_RESOLVED')).toHaveLength(0);

    // Resolve sukses
    const resolveRes = await request(app)
      .put(`/api/sos/${sosId}/resolve`)
      .set('Authorization', `Bearer ${makeToken(superAdmin)}`)
      .send({ resolutionNotes: 'Unit telah dievakuasi' });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.sos.status).toBe('RESOLVED');
    expect(mockState.auditLogs.filter(l => l.action === 'SOS_RESOLVED')).toHaveLength(1);

    const invalidTransition = await request(app)
      .put(`/api/sos/${sosId}/acknowledge`)
      .set('Authorization', `Bearer ${makeToken(pengawas)}`);
    expect(invalidTransition.status).toBe(409);

    // Notifikasi update hanya ke AMT pelapor, tidak memengaruhi status baca penerima lain
    const amtUpdateNotifs = mockState.notifications.filter(n => n.targetUserId === 'USR-AMT1');
    expect(amtUpdateNotifs).toHaveLength(2);
  });

  test('9. AMT lain ditolak (403) saat membuka detail SOS milik AMT lain', async () => {
    const createRes = await request(app)
      .post('/api/sos')
      .set('Authorization', `Bearer ${makeToken(amt1)}`)
      .send({ description: 'Privat AMT 1' });
    const sosId = createRes.body.sos.id;

    const forbiddenRes = await request(app)
      .get(`/api/sos/${sosId}`)
      .set('Authorization', `Bearer ${makeToken(amt2)}`);
    expect(forbiddenRes.status).toBe(403);

    const ownerRes = await request(app)
      .get(`/api/sos/${sosId}`)
      .set('Authorization', `Bearer ${makeToken(amt1)}`);
    expect(ownerRes.status).toBe(200);
  });
});
