const fs = require('fs');
const PDFDocument = require('pdfkit-table');
const prisma = require('../config/prisma');
const { resolveSafeEvidencePath } = require('../middleware/evidenceUpload');

function formatDateTimeId(d) {
  if (!d) return '-';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '-';
  const pad = n => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())} WIB`;
}

/**
 * Menyusun data ringkasan laporan terpadu DIIS untuk handover tertentu (menggunakan versi checklist & evidence aktual).
 */
async function buildDiisHandoverSummary(handoverId, db = prisma) {
  const handover = await db.handover.findUnique({
    where: { id: handoverId },
    include: {
      user: { select: { id: true, name: true, jabatan: true, role: true } },
      items: true,
      photos: true,
      issue: true,
      amtIssues: true,
      checklistVersion: { include: { template: true } },
      evidences: {
        where: { isActive: true },
        include: {
          itemVersion: { select: { id: true, name: true, category: true, severity: true } },
          validationResults: { orderBy: { createdAt: 'desc' }, take: 1 },
          validationAttempts: { orderBy: { attemptNumber: 'asc' } }
        }
      }
    }
  });

  if (!handover) return null;

  const vehicle = await db.vehicle.findUnique({ where: { noPolisi: handover.noPolisi } }).catch(() => null);

  return {
    handoverNo: handover.handoverNo || handover.id,
    handoverId: handover.id,
    type: handover.type,
    shift: handover.shift,
    inspectionDate: handover.timestamp,
    status: handover.status,
    vehicle: {
      id: vehicle?.id || null,
      noPolisi: handover.noPolisi,
      jenisKendaraan: vehicle?.jenisKendaraan || '-',
      brand: vehicle?.brand || '-',
      operationalStatus: vehicle?.status || '-'
    },
    crew: {
      amt1: handover.amt1 || '-',
      amt2: handover.amt2 || '-',
      submittedBy: handover.user?.name || '-'
    },
    checklistVersion: {
      id: handover.checklistVersionId,
      versionNumber: handover.checklistVersionNo || handover.checklistVersion?.versionNumber || 1,
      templateName: handover.checklistVersion?.template?.name || 'Standar DIGIHandover'
    },
    items: handover.items.map(it => ({
      id: it.id,
      category: it.category,
      name: it.name,
      isGood: it.isGood,
      severity: it.severity || '-',
      notes: it.notes || '-',
      aiValidationStatus: it.aiValidationStatus || 'NOT_REQUIRED',
      aiInspectionFinding: it.aiInspectionFinding || (it.isGood ? 'PASS' : 'FAIL'),
      aiFindingSummary: it.aiFindingSummary || '-'
    })),
    evidences: handover.evidences.map(ev => {
      const latestVr = ev.validationResults?.[0] || null;
      const failedCriteria = (latestVr?.criteriaChecks || []).filter(c => c.status !== 'PASS');
      return {
        evidenceId: ev.id,
        partName: ev.partName,
        angle: ev.angle,
        validationStatus: ev.validationStatus,
        inspectionFinding: ev.inspectionFinding,
        confidence: ev.confidence,
        rejectionReason: ev.rejectionReason,
        retakeCount: ev.retryCount,
        latencyMs: latestVr?.latencyMs || null,
        provider: ev.aiProvider,
        model: ev.aiModel,
        sha256Hash: ev.sha256Hash,
        failedCriteria,
        damageIndications: ev.damageIndications || [],
        previewFileKey: ev.previewFileKey,
        thumbFileKey: ev.thumbFileKey
      };
    }),
    damageSummary: handover.items.filter(i => !i.isGood).map(i => ({
      name: i.name,
      category: i.category,
      severity: i.severity,
      notes: i.notes
    })),
    issueStatus: handover.issue?.status || 'NONE'
  };
}

const getDiisReportSummary = async (req, res) => {
  try {
    const summary = await buildDiisHandoverSummary(req.params.handoverId);
    if (!summary) return res.status(404).json({ error: 'Handover tidak ditemukan.' });

    // RBAC / Ownership: AMT hanya boleh lihat laporannya sendiri
    if (['AMT', 'USER'].includes(req.user.role)) {
      const h = await prisma.handover.findUnique({ where: { id: req.params.handoverId }, select: { userId: true } });
      if (!h || h.userId !== req.user.id) {
        return res.status(403).json({ error: 'Akses ditolak: Anda hanya dapat mengakses laporan inspeksi milik sendiri.' });
      }
    }

    return res.json({
      success: true,
      generatedBy: { id: req.user.id, name: req.user.name, role: req.user.role },
      generatedAt: new Date(),
      report: summary
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

const exportDiisPdf = async (req, res) => {
  try {
    const summary = await buildDiisHandoverSummary(req.params.handoverId);
    if (!summary) return res.status(404).json({ error: 'Handover tidak ditemukan.' });

    const doc = new PDFDocument({ margin: 36, size: 'A4' });
    const safePlate = (summary.vehicle.noPolisi || 'UNIT').replace(/[^a-zA-Z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="DIIS_Report_${safePlate}_${summary.handoverNo}.pdf"`);
    doc.pipe(res);

    // Header band
    doc.rect(0, 0, doc.page.width, 10).fill('#002060');
    doc.rect(0, 10, doc.page.width, 3).fill('#ED1C24');
    doc.rect(0, 13, doc.page.width, 3).fill('#00A651');
    doc.y = 32;

    doc.fillColor('#002060').font('Helvetica-Bold').fontSize(16).text('DIGIHANDOVER INTELLIGENT INSPECTION REPORT (DIIS)');
    doc.fillColor('#475569').font('Helvetica').fontSize(9).text(`Nomor Handover: ${summary.handoverNo} | Versi Checklist: v${summary.checklistVersion.versionNumber} (${summary.checklistVersion.templateName})`);
    doc.moveDown(0.8);

    // Identitas kendaraan & petugas
    await doc.table({
      headers: [
        { label: 'INFORMASI KENDARAAN', property: 'col1', width: 260 },
        { label: 'INFORMASI PEMERIKSAAN', property: 'col2', width: 260 }
      ],
      datas: [
        {
          col1: `No. Polisi: ${summary.vehicle.noPolisi}\nJenis: ${summary.vehicle.jenisKendaraan}\nStatus Kendaraan: ${summary.vehicle.operationalStatus}`,
          col2: `AMT 1: ${summary.crew.amt1} | AMT 2: ${summary.crew.amt2}\nShift/Tipe: ${summary.shift} (${summary.type})\nTanggal: ${formatDateTimeId(summary.inspectionDate)}`
        }
      ]
    });

    doc.moveDown(0.6);
    doc.fillColor('#002060').font('Helvetica-Bold').fontSize(11).text('1. HASIL CHECKLIST & VALIDASI AI');
    await doc.table({
      headers: [
        { label: 'KAT', property: 'cat', width: 35 },
        { label: 'ITEM PEMERIKSAAN', property: 'name', width: 170 },
        { label: 'KONDISI', property: 'cond', width: 70 },
        { label: 'VALIDASI AI', property: 'ai', width: 95 },
        { label: 'RINGKASAN TEMUAN', property: 'note', width: 150 }
      ],
      datas: summary.items.map(it => ({
        cat: it.category,
        name: it.name,
        cond: it.isGood ? 'BAIK' : `RUSAK (${it.severity})`,
        ai: `${it.aiValidationStatus} / ${it.aiInspectionFinding}`,
        note: it.aiFindingSummary !== '-' ? it.aiFindingSummary : it.notes
      }))
    });

    if (summary.evidences.length > 0) {
      doc.moveDown(0.6);
      doc.fillColor('#002060').font('Helvetica-Bold').fontSize(11).text('2. RINGKASAN BUKTI FOTO & AUDIT AI VISION');
      await doc.table({
        headers: [
          { label: 'OBJEK / SUDUT', property: 'part', width: 130 },
          { label: 'STATUS BUKTI', property: 'status', width: 90 },
          { label: 'TEMUAN', property: 'finding', width: 80 },
          { label: 'RETRY / LATENCY', property: 'perf', width: 95 },
          { label: 'KRITERIA GAGAL / ALASAN', property: 'reason', width: 125 }
        ],
        datas: summary.evidences.map(ev => ({
          part: `${ev.partName}\n(${ev.angle || '-'})`,
          status: `${ev.validationStatus}\nConf: ${ev.confidence != null ? Math.round(ev.confidence * 100) + '%' : '-'}`,
          finding: ev.inspectionFinding || '-',
          perf: `Retake: ${ev.retakeCount}\n${ev.latencyMs != null ? ev.latencyMs + ' ms' : '-'}`,
          reason: ev.rejectionReason || (ev.failedCriteria.length > 0 ? ev.failedCriteria.map(c => c.criterionName).join(', ') : 'Lulus seluruh kriteria')
        }))
      });

      // Sisipkan thumbnail foto bukti yang ada di disk jika tersedia
      const thumbsWithPath = summary.evidences
        .map(ev => ({ ev, imgPath: resolveSafeEvidencePath(ev.thumbFileKey || ev.previewFileKey) }))
        .filter(x => x.imgPath && fs.existsSync(x.imgPath))
        .slice(0, 6);

      if (thumbsWithPath.length > 0) {
        doc.moveDown(0.5);
        doc.fillColor('#002060').font('Helvetica-Bold').fontSize(10).text('LAMPIRAN FOTO BUKTI INSPEKSI');
        doc.moveDown(0.3);
        let xCursor = 36;
        let yCursor = doc.y;
        for (const item of thumbsWithPath) {
          if (xCursor + 150 > doc.page.width - 36) {
            xCursor = 36;
            yCursor += 125;
          }
          if (yCursor + 120 > doc.page.height - 50) {
            doc.addPage();
            xCursor = 36;
            yCursor = 40;
          }
          try {
            doc.image(item.imgPath, xCursor, yCursor, { width: 130, height: 90, fit: [130, 90] });
            doc.font('Helvetica').fontSize(7.5).fillColor('#334155').text(`${item.ev.partName} [${item.ev.validationStatus}]`, xCursor, yCursor + 94, { width: 130 });
          } catch (_) {}
          xCursor += 165;
        }
        doc.y = yCursor + 120;
      }
    }

    doc.moveDown(0.8);
    doc.fillColor('#475569').font('Helvetica').fontSize(8).text(`Dicetak oleh: ${req.user.name} (${req.user.role}) pada ${formatDateTimeId(new Date())}`);

    try {
      await prisma.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'EXPORT_DIIS_PDF',
          actionType: 'REPORT',
          actionId: summary.handoverId,
          noPolisi: summary.vehicle.noPolisi,
          details: `Exported DIIS Inspection PDF for ${summary.handoverNo}`
        }
      });
    } catch (_) {}

    doc.end();
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.end();
    }
  }
};

module.exports = {
  buildDiisHandoverSummary,
  getDiisReportSummary,
  exportDiisPdf
};
