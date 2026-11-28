require('dotenv').config();
const prisma = require('../src/config/prisma');
const {
  DEFAULT_OVERVIEW_PHOTOS,
  INCLUDE_VERSION_FULL,
  ensureDefaultCategories,
  logChecklistAudit
} = require('../src/services/checklistVersionService');

const DIIS_BASELINE_ITEMS = [
  // Kategori A — Perlengkapan & Kondisi Kendaraan Tangki
  { id: 'A1', category: 'A', name: 'Kondisi Rem', severity: 'Major', angle: 'Close-Up Komponen Rem / Tuas Rem', objects: ['Rem Truk', 'Selang Rem', 'Tuas Rem'], instruction: 'Foto komponen rem / selang rem / indikator rem secara jelas. Jika rusak/bocor, foto area kerusakan dengan fokus.' },
  { id: 'A2', category: 'A', name: 'Kondisi Wiper', severity: 'Minor', angle: 'Tampak Kaca Depan & Wiper', objects: ['Wiper Kaca Depan', 'Karet Wiper'], instruction: 'Foto bilah wiper kaca depan secara penuh. Jika patah/karet lepas, foto kondisi wiper yang rusak.' },
  { id: 'A3', category: 'A', name: 'Kondisi Kompartemen Tangki', severity: 'Major', angle: 'Kompartemen / Manhole / Bottom Loading', objects: ['Kompartemen Tangki', 'Manhole', 'Valve Tangki'], instruction: 'Foto kompartemen tangki, tutup manhole, atau valve bongkar muat secara jelas.' },
  { id: 'A4', category: 'A', name: 'Keberadaan DCP/ CO2', severity: 'Major', angle: 'Tabung APAR DCP / CO2', objects: ['Tabung APAR', 'APAR DCP', 'APAR CO2'], instruction: 'Foto tabung APAR DCP/CO2 beserta segel dan indikator tekanannya. Jika tidak ada, foto dudukan APAR yang kosong.' },
  { id: 'A5', category: 'A', name: 'Oli Mesin', severity: 'Major', angle: 'Dipstick Oli / Ruang Mesin', objects: ['Dipstick Oli', 'Tutup Oli Mesin'], instruction: 'Foto pengecekan dipstick oli mesin atau area mesin terkait.' },
  { id: 'A6', category: 'A', name: 'Air Radiator', severity: 'Minor', angle: 'Tabung Reservoir Air Radiator', objects: ['Tabung Radiator', 'Reservoir Coolant'], instruction: 'Foto tabung cadangan air radiator secara jelas.' },
  { id: 'A7', category: 'A', name: 'Keberadaan STNK', severity: 'Major', angle: 'Dokumen STNK Asli', objects: ['Dokumen STNK'], instruction: 'Foto dokumen STNK kendaraan secara terbaca. Jika tidak membawa, foto map/tempat penyimpanan dokumen yang kosong.' },
  { id: 'A8', category: 'A', name: 'Keberadaan Surat Keur', severity: 'Major', angle: 'Buku / Kartu Uji KIR', objects: ['Surat Keur', 'Kartu Uji KIR'], instruction: 'Foto surat/kartu uji KIR kendaraan. Jika tidak membawa, foto map dokumen yang kosong.' },
  { id: 'A9', category: 'A', name: 'Keberadaan Surat Tera', severity: 'Major', angle: 'Sertifikat / Surat Tera Tangki', objects: ['Surat Tera'], instruction: 'Foto surat tera tangki yang berlaku. Jika tidak membawa, foto tempat dokumen yang kosong.' },
  { id: 'A10', category: 'A', name: 'Keberadaan Kotak P3K', severity: 'Minor', angle: 'Kotak P3K & Isi', objects: ['Kotak P3K'], instruction: 'Foto kotak P3K kendaraan. Jika tidak ada/kosong, foto lokasi penyimpanan P3K.' },
  { id: 'A11', category: 'A', name: 'Keberadaan Flame Trap', severity: 'Major', angle: 'Knalpot & Flame Trap', objects: ['Flame Trap', 'Ujung Knalpot'], instruction: 'Foto flame trap terpasang pada knalpot kendaraan. Jika tidak ada, foto ujung knalpot.' },
  { id: 'A12', category: 'A', name: 'Keberadaan Tools Kit termasuk dongkrak', severity: 'Minor', angle: 'Tools Kit & Dongkrak', objects: ['Tools Kit', 'Dongkrak'], instruction: 'Foto perlengkapan tools kit dan dongkrak. Jika tidak lengkap/tidak ada, foto kotak penyimpanan.' },
  { id: 'A13', category: 'A', name: 'Keberadaan Selang bongkar', severity: 'Major', angle: 'Selang Bongkar BBM', objects: ['Selang Bongkar', 'Hose BBM'], instruction: 'Foto selang bongkar pada kompartemen/rak selang kendaraan. Jika tidak ada atau sobek, foto kondisi aktualnya.' },
  { id: 'A14', category: 'A', name: 'Keberadaan Grounding Cable', severity: 'Major', angle: 'Kabel & Penjepit Grounding', objects: ['Grounding Cable', 'Klem Grounding'], instruction: 'Foto kabel grounding dan klem penjepitnya. Jika putus/tidak ada, foto gulungan atau dudukannya.' },
  { id: 'A15', category: 'A', name: 'Keberadaan Spill Kit', severity: 'Minor', angle: 'Tas / Box Spill Kit', objects: ['Spill Kit'], instruction: 'Foto perlengkapan Spill Kit. Jika tidak ada, foto area penyimpanan yang kosong.' },

  // Kategori B — Perlengkapan & Kepatuhan AMT
  { id: 'B1', category: 'B', name: 'Membawa SIM Sesuai Kendaraan', severity: '-', angle: 'Kartu SIM Pengemudi', objects: ['Kartu SIM'], instruction: 'Foto kartu SIM pengemudi yang sesuai golongan kendaraan. Jika tidak membawa, foto dompet/tempat kartu kosong atau keterangan aktual.' },
  { id: 'B2', category: 'B', name: 'ID/ HSE Paspor Berlaku', severity: '-', angle: 'Kartu ID / HSE Paspor', objects: ['ID Card', 'HSE Paspor'], instruction: 'Foto ID Card / HSE Paspor AMT yang berlaku. Jika tidak membawa, foto kondisi aktual.' },
  { id: 'B3', category: 'B', name: 'Dokumen KIM', severity: '-', angle: 'Dokumen KIM', objects: ['Dokumen KIM'], instruction: 'Foto dokumen KIM secara jelas. Jika tidak membawa, foto tempat penyimpanan dokumen.' },
  { id: 'B4', category: 'B', name: 'Menggunakan Seragam Kerja', severity: '-', angle: 'Tampak Badan Seragam AMT', objects: ['Seragam Kerja Pertamina'], instruction: 'Foto petugas mengenakan seragam kerja. Jika tidak memakai, foto kondisi pakaian aktual petugas.' },
  { id: 'B5', category: 'B', name: 'Menggunakan Safety Shoes', severity: '-', angle: 'Tampak Kaki / Sepatu Safety', objects: ['Safety Shoes'], instruction: 'Foto sepatu safety yang dikenakan petugas. Jika tidak memakai, foto alas kaki yang dipakai.' },
  { id: 'B6', category: 'B', name: 'Menggunakan Safety Helm', severity: '-', angle: 'Tampak Kepala / Helm Safety', objects: ['Safety Helmet'], instruction: 'Foto helm safety yang dikenakan petugas. Jika tidak memakai, foto kondisi kepala petugas.' },
  { id: 'B7', category: 'B', name: 'Menggunakan Safety Glove', severity: '-', angle: 'Sarung Tangan Safety', objects: ['Safety Gloves'], instruction: 'Foto sarung tangan safety. Jika tidak memakai/tidak membawa, foto tangan atau perlengkapan aktual.' },
  { id: 'B8', category: 'B', name: 'Membawa Jas Hujan', severity: '-', angle: 'Jas Hujan AMT', objects: ['Jas Hujan'], instruction: 'Foto jas hujan yang dibawa petugas. Jika tidak membawa, foto tas/loker penyimpanan yang kosong.' },
  { id: 'B9', category: 'B', name: 'Membawa Buku Saku AMT', severity: '-', angle: 'Buku Saku AMT', objects: ['Buku Saku AMT'], instruction: 'Foto Buku Saku AMT. Jika tidak membawa, foto tempat penyimpanan dokumen.' }
];

async function seedDiisBaseline(client = prisma, actorId = 'SYSTEM') {
  await ensureDefaultCategories(client);

  // 1. Sinkronkan tabel legacy ChecklistItem (A1..A15, B1..B9) agar UI lama & DIIS konsisten
  for (let i = 0; i < DIIS_BASELINE_ITEMS.length; i++) {
    const it = DIIS_BASELINE_ITEMS[i];
    await client.checklistItem.upsert({
      where: { id: it.id },
      update: {
        category: it.category,
        name: it.name,
        severity: it.severity,
        sortOrder: i + 1,
        instruction: it.instruction,
        photoRequired: true,
        photoCount: 1,
        requiredAngle: it.angle,
        photoCriteria: it.instruction,
        aiValidationEnabled: true,
        isActive: true,
        isArchived: false
      },
      create: {
        id: it.id,
        category: it.category,
        name: it.name,
        severity: it.severity,
        sortOrder: i + 1,
        instruction: it.instruction,
        photoRequired: true,
        photoCount: 1,
        requiredAngle: it.angle,
        photoCriteria: it.instruction,
        aiValidationEnabled: true,
        isActive: true,
        isArchived: false
      }
    });
  }

  // 2. Pastikan template DEFAULT_HANDOVER ada
  let template = await client.checklistTemplate.findFirst({
    where: { code: 'DEFAULT_HANDOVER', isArchived: false }
  });
  if (!template) {
    template = await client.checklistTemplate.create({
      data: {
        code: 'DEFAULT_HANDOVER',
        name: 'Standar Inspeksi Handover Kendaraan Tangki (DIIS)',
        description: 'Standar inspeksi wajib foto bukti AI untuk seluruh item Kategori A, Kategori B, dan 4 Foto Tampak Kendaraan.',
        appliesToType: 'ALL',
        isActive: true,
        createdById: actorId
      }
    });
  }

  // Cek apakah sudah ada versi PUBLISHED yang punya kriteria AI lengkap
  const currentPublished = await client.checklistVersion.findFirst({
    where: { templateId: template.id, status: 'PUBLISHED' },
    orderBy: { versionNumber: 'desc' },
    include: INCLUDE_VERSION_FULL
  });

  if (
    currentPublished &&
    currentPublished.items.length >= DIIS_BASELINE_ITEMS.length &&
    currentPublished.items.some(it => it.aiValidationEnabled && it.criteria?.length > 0)
  ) {
    console.log(`Versi PUBLISHED aktif (${currentPublished.id} v${currentPublished.versionNumber}) sudah memiliki konfigurasi AI DIIS.`);
    return currentPublished;
  }

  const latestVersion = await client.checklistVersion.findFirst({
    where: { templateId: template.id },
    orderBy: { versionNumber: 'desc' }
  });
  const nextVersionNumber = (latestVersion?.versionNumber || 0) + 1;

  const publishedVersion = await client.$transaction(async (tx) => {
    await tx.checklistVersion.updateMany({
      where: { templateId: template.id, status: 'PUBLISHED' },
      data: { status: 'ARCHIVED', archivedAt: new Date() }
    });

    const createdVersion = await tx.checklistVersion.create({
      data: {
        templateId: template.id,
        versionNumber: nextVersionNumber,
        status: 'PUBLISHED',
        title: `Versi ${nextVersionNumber}.0 (DIIS AI Wajib Foto A & B)`,
        notes: 'Seluruh item Kategori A, Kategori B, dan 4 Foto Overview wajib melampirkan foto bukti pada kondisi normal maupun rusak/tidak membawa.',
        publishedAt: new Date(),
        publishedById: actorId,
        createdById: actorId
      }
    });

    for (let i = 0; i < DIIS_BASELINE_ITEMS.length; i++) {
      const it = DIIS_BASELINE_ITEMS[i];
      const itemVersion = await tx.checklistItemVersion.create({
        data: {
          versionId: createdVersion.id,
          legacyChecklistItemId: it.id,
          code: it.id,
          category: it.category,
          name: it.name,
          description: `Pemeriksaan ${it.name} (${it.category === 'A' ? 'Kondisi/Perlengkapan Kendaraan' : 'Kepatuhan/APD AMT'}).`,
          severity: it.severity,
          sortOrder: i + 1,
          instruction: it.instruction,
          appliesToType: 'ALL',
          itemKind: 'CHECKLIST_ITEM',
          isRequired: true,
          isActive: true,
          aiValidationEnabled: true,
          maxRetries: 3
        }
      });

      await tx.checklistPhotoRequirement.create({
        data: {
          itemVersionId: itemVersion.id,
          label: `Foto ${it.name}`,
          requiredAngle: it.angle,
          instruction: it.instruction,
          minPhotos: 1,
          maxPhotos: 2,
          cameraOnly: true,
          requireWhenDamagedOnly: false,
          isRequired: true,
          sortOrder: 1
        }
      });

      await tx.checklistCriterion.create({
        data: {
          itemVersionId: itemVersion.id,
          name: `Validasi Visual ${it.name}`,
          description: `Memastikan foto fokus & relevan untuk ${it.name}, baik kondisi normal maupun rusak/tidak membawa.`,
          validationType: 'VISUAL',
          photoInstruction: it.instruction,
          requiredObjects: it.objects,
          requiredVisibleParts: [it.angle],
          qualityStandards: { requireFullObject: true, minSharpness: 0.6 },
          isRequired: true,
          confidenceThreshold: 0.72,
          sortOrder: 1,
          isActive: true
        }
      });
    }

    for (const ovw of DEFAULT_OVERVIEW_PHOTOS) {
      const ovwItem = await tx.checklistItemVersion.create({
        data: {
          versionId: createdVersion.id,
          code: ovw.code,
          category: 'A',
          name: ovw.name,
          description: `Dokumentasi kondisi eksterior sisi ${ovw.requiredAngle}.`,
          severity: 'Minor',
          sortOrder: ovw.sortOrder,
          instruction: `Ambil foto penuh kendaraan dari sisi ${ovw.requiredAngle} dengan pencahayaan cukup.`,
          appliesToType: 'ALL',
          itemKind: 'OVERVIEW_PHOTO',
          isRequired: true,
          isActive: true,
          aiValidationEnabled: true,
          maxRetries: 3
        }
      });

      await tx.checklistPhotoRequirement.create({
        data: {
          itemVersionId: ovwItem.id,
          label: `Foto ${ovw.requiredAngle}`,
          requiredAngle: ovw.requiredAngle,
          instruction: `Pastikan seluruh sisi ${ovw.requiredAngle} kendaraan masuk ke dalam frame kamera.`,
          minPhotos: 1,
          maxPhotos: 1,
          cameraOnly: true,
          requireWhenDamagedOnly: false,
          isRequired: true,
          sortOrder: 1
        }
      });

      await tx.checklistCriterion.create({
        data: {
          itemVersionId: ovwItem.id,
          name: `Validasi Sisi ${ovw.requiredAngle} Kendaraan`,
          description: `Memastikan seluruh sisi ${ovw.requiredAngle} kendaraan terlihat jelas tanpa terpotong.`,
          validationType: 'VISUAL',
          photoInstruction: `Foto sisi ${ovw.requiredAngle} kendaraan tangki secara utuh.`,
          requiredObjects: ['Truk Tangki BBM'],
          requiredVisibleParts: [`Sisi ${ovw.requiredAngle}`],
          qualityStandards: { requireFullObject: true },
          isRequired: true,
          confidenceThreshold: 0.72,
          sortOrder: 1,
          isActive: true
        }
      });
    }

    await tx.checklistTemplate.update({
      where: { id: template.id },
      data: { activeVersionId: createdVersion.id }
    });

    return tx.checklistVersion.findUnique({
      where: { id: createdVersion.id },
      include: INCLUDE_VERSION_FULL
    });
  });

  await logChecklistAudit(client, actorId, 'SEED_DIIS_BASELINE_CHECKLIST', publishedVersion.id, {
    templateId: template.id,
    versionNumber: publishedVersion.versionNumber,
    totalItems: publishedVersion.items.length
  });

  console.log(`Seeded DIIS Baseline v${publishedVersion.versionNumber} dengan ${publishedVersion.items.length} item aktif.`);
  return publishedVersion;
}

if (require.main === module) {
  seedDiisBaseline()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Gagal seeding DIIS baseline:', err);
      process.exit(1);
    });
}

module.exports = { DIIS_BASELINE_ITEMS, seedDiisBaseline };
