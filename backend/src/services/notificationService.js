const prisma = require('../config/prisma');
const { sendPushNotification } = require('../config/firebase');

// 1. Notifikasi Isu Kerusakan Kendaraan (Kategori A)
async function sendNotification(handoverId, noPolisi, issueItems = [], isBlocked = false, type = 'NEW_ISSUE') {
  console.log(`[NOTIFICATION VEHICLE] Kendaraan: ${noPolisi}, Tipe: ${type}, Blocked: ${isBlocked}`);

  try {
    const isResolved = type === 'RESOLVED';
    let textBody = isResolved
      ? `Perbaikan pada kendaraan ${noPolisi} telah selesai dan kendaraan dapat beroperasi kembali.`
      : `Kendaraan ${noPolisi} dilaporkan memiliki temuan isu kendaraan:\n${issueItems.map(i => '- ' + i.name).join('\n')}\n\nStatus: ${isBlocked ? 'MAINTENANCE (Kendaraan Perlu Perbaikan)' : 'PERLU PERBAIKAN'}`;

    const notificationTitle = isResolved 
      ? `Isu Kendaraan Selesai: ${noPolisi}` 
      : (isBlocked ? `Kendaraan Perlu Perbaikan Segera: ${noPolisi}` : `Temuan Isu Kendaraan: ${noPolisi}`);
    const notificationType = isResolved ? 'SUCCESS' : (isBlocked ? 'ERROR' : 'WARNING');
    const actionType = isResolved ? 'VIEW_HANDOVER' : 'VIEW_ISSUE';

    let targetActionId = handoverId;
    if (actionType === 'VIEW_ISSUE') {
      const relatedIssue = await prisma.issue.findFirst({ where: { handoverId } });
      if (relatedIssue) targetActionId = relatedIssue.id;
    }

    const notifRows = [
      { title: notificationTitle, message: textBody, type: notificationType, targetRole: 'ADMIN', actionType, actionId: targetActionId, noPolisi },
      { title: notificationTitle, message: textBody, type: notificationType, targetRole: 'PENGAWAS', actionType, actionId: targetActionId, noPolisi }
    ];

    if (handoverId) {
      try {
        const handover = await prisma.handover.findUnique({ where: { id: handoverId } });
        if (handover && handover.userId) {
          if (isResolved) {
            notifRows.push({
              title: `Isu Kendaraan Selesai: ${noPolisi}`,
              message: `Perbaikan pada kendaraan ${noPolisi} telah selesai dan kendaraan siap digunakan kembali.`,
              type: 'SUCCESS',
              targetRole: 'USER',
              targetUserId: handover.userId,
              actionType: 'VIEW_HANDOVER',
              actionId: handoverId,
              noPolisi
            });
          } else {
            notifRows.push({
              title: `Kendaraan Perlu Perbaikan: ${noPolisi}`,
              message: `Kendaraan ${noPolisi} tercatat memerlukan perbaikan sebelum dapat dioperasikan. Silakan lakukan verifikasi jika telah selesai diperbaiki.`,
              type: 'WARNING',
              targetRole: 'USER',
              targetUserId: handover.userId,
              actionType: 'VIEW_ISSUE',
              actionId: targetActionId,
              noPolisi
            });
          }
        }
      } catch (e) { }
    }

    await prisma.notification.createMany({
      data: notifRows
    });

    // FCM Push Notifications
    const targetUsers = await prisma.user.findMany({
      where: {
        role: { in: ['ADMIN', 'PENGAWAS'] },
        fcmToken: { not: null },
        deletedAt: null
      }
    });

    for (const u of targetUsers) {
      if (u.fcmToken) {
        await sendPushNotification(
          u.fcmToken,
          notificationTitle,
          textBody,
          { handoverId, noPolisi, type }
        );
      }
    }
  } catch (error) {
    console.error('Gagal mengirim notifikasi kendaraan:', error);
  }
}

// 2. Notifikasi Isu Perlengkapan / Kepatuhan AMT (Kategori B)
async function sendAmtComplianceNotification(handoverId, noPolisi, amtIssueItems = [], user = null, amtName = 'Petugas AMT') {
  console.log(`[NOTIFICATION AMT COMPLIANCE] AMT: ${amtName}, Kendaraan: ${noPolisi}, Items: ${amtIssueItems.length}`);

  try {
    const listItems = amtIssueItems.map(i => i.name).join(', ');
    const notificationTitle = `Temuan Kepatuhan AMT: ${amtName}`.slice(0, 190);
    const textBody = `Petugas ${amtName} (${noPolisi}) catatan kepatuhan belum lengkap: ${listItems}`.slice(0, 190);

    const notifData = [
      {
        title: notificationTitle,
        message: textBody,
        type: 'WARNING',
        targetRole: 'PENGAWAS',
        targetUserId: null,
        actionType: 'VIEW_AMT_ISSUE',
        actionId: handoverId,
        noPolisi
      },
      {
        title: notificationTitle,
        message: textBody,
        type: 'WARNING',
        targetRole: 'ADMIN',
        targetUserId: null,
        actionType: 'VIEW_AMT_ISSUE',
        actionId: handoverId,
        noPolisi
      }
    ];

    if (user && user.id) {
      notifData.push({
        title: `Peringatan Perlengkapan Kerja: ${amtName}`.slice(0, 190),
        message: `Catatan perlengkapan belum lengkap: ${listItems}`.slice(0, 190),
        type: 'WARNING',
        targetRole: 'USER',
        targetUserId: user.id,
        actionType: 'VIEW_AMT_ISSUE',
        actionId: handoverId,
        noPolisi
      });
    }

    await prisma.notification.createMany({
      data: notifData
    });

    // FCM Push ke AMT dan Pengawas
    const targetUserIds = [];
    if (user && user.id) targetUserIds.push(user.id);

    const fcmUsers = await prisma.user.findMany({
      where: {
        OR: [
          { role: { in: ['PENGAWAS', 'ADMIN'] } },
          { id: { in: targetUserIds } }
        ],
        fcmToken: { not: null },
        deletedAt: null
      }
    });

    for (const u of fcmUsers) {
      if (u.fcmToken) {
        await sendPushNotification(
          u.fcmToken,
          notificationTitle,
          textBody,
          { handoverId, noPolisi, type: 'AMT_COMPLIANCE' }
        );
      }
    }
  } catch (error) {
    console.error('Gagal mengirim notifikasi kepatuhan AMT:', error);
  }
}

// 3. Notifikasi Darurat SOS Baru -> PENGAWAS, ADMIN, SUPER_ADMIN (In-App per user + FCM non-blocking)
async function sendSosCreatedNotifications(sosAlert, reporter) {
  if (!sosAlert) return;
  try {
    const reporterName = reporter?.name || reporter?.username || 'Petugas AMT';
    const unitInfo = sosAlert.noPolisi ? `Unit ${sosAlert.noPolisi}` : 'Tanpa Unit Aktif';
    const shiftInfo = sosAlert.shift ? `Shift ${sosAlert.shift}` : 'Di Luar Shift';
    const title = `DARURAT SOS: ${reporterName} (${unitInfo})`.slice(0, 190);
    const messageParts = [
      `Laporan SOS diterima dari ${reporterName} (${unitInfo}, ${shiftInfo}).`,
      sosAlert.description ? `Keterangan: ${sosAlert.description}` : null,
      sosAlert.locationAddress ? `Lokasi: ${sosAlert.locationAddress}` : null
    ].filter(Boolean);
    const message = messageParts.join(' ');

    const recipients = await prisma.user.findMany({
      where: {
        role: { in: ['PENGAWAS', 'ADMIN', 'SUPER_ADMIN'] },
        deletedAt: null
      },
      select: { id: true, role: true, fcmToken: true }
    });

    if (recipients.length > 0) {
      await prisma.notification.createMany({
        data: recipients.map((u) => ({
          title,
          message,
          type: 'ERROR',
          targetRole: u.role,
          targetUserId: u.id,
          actionType: 'VIEW_SOS',
          actionId: sosAlert.id,
          noPolisi: sosAlert.noPolisi || null,
          isRead: false
        }))
      });

      for (const u of recipients) {
        if (u.fcmToken) {
          try {
            await sendPushNotification(u.fcmToken, title, message, {
              sosId: sosAlert.id,
              status: sosAlert.status,
              noPolisi: sosAlert.noPolisi || '',
              type: 'SOS_ALERT'
            });
          } catch (fcmErr) {
            console.warn(`Gagal kirim FCM SOS ke user ${u.id}:`, fcmErr.message);
          }
        }
      }
    }
  } catch (error) {
    console.error('Gagal mengirim notifikasi SOS baru (non-fatal):', error.message);
  }
}

// 4. Notifikasi Update Status SOS -> Khusus AMT Pelapor
async function sendSosStatusNotification(sosAlert, handlerUser, nextStatus) {
  if (!sosAlert || !sosAlert.userId) return;
  try {
    const handlerName = handlerUser?.name || handlerUser?.username || 'Petugas';
    const isResolved = nextStatus === 'RESOLVED';
    const title = isResolved
      ? 'Laporan SOS Diselesaikan'
      : 'Laporan SOS Sedang Ditangani';
    const message = isResolved
      ? `Laporan SOS ${sosAlert.sosNo || ''} telah diselesaikan oleh ${handlerName}.${sosAlert.resolutionNotes ? ` Catatan: ${sosAlert.resolutionNotes}` : ''}`
      : `Laporan SOS ${sosAlert.sosNo || ''} sedang ditangani oleh ${handlerName}.`;

    await prisma.notification.create({
      data: {
        title,
        message,
        type: isResolved ? 'SUCCESS' : 'INFO',
        targetRole: 'USER',
        targetUserId: sosAlert.userId,
        actionType: 'VIEW_SOS',
        actionId: sosAlert.id,
        noPolisi: sosAlert.noPolisi || null,
        isRead: false
      }
    });

    const reporter = await prisma.user.findUnique({
      where: { id: sosAlert.userId },
      select: { fcmToken: true }
    });
    if (reporter?.fcmToken) {
      try {
        await sendPushNotification(reporter.fcmToken, title, message, {
          sosId: sosAlert.id,
          status: nextStatus,
          type: 'SOS_STATUS_UPDATE'
        });
      } catch (fcmErr) {
        console.warn(`Gagal kirim FCM update SOS ke AMT ${sosAlert.userId}:`, fcmErr.message);
      }
    }
  } catch (error) {
    console.error('Gagal mengirim notifikasi status SOS (non-fatal):', error.message);
  }
}

module.exports = {
  sendNotification,
  sendAmtComplianceNotification,
  sendSosCreatedNotifications,
  sendSosStatusNotification
};
