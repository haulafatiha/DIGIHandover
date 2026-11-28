const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const ExcelJS = require('exceljs');
const bcrypt = require('bcrypt');
const prisma = require('../src/config/prisma');

const EXCEL_PATH = path.resolve(__dirname, '../../data/DAFTAR NAMA AMT 2026.xlsx');

async function seedAmtFromExcel() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(EXCEL_PATH);

  const ws = wb.getWorksheet('Sheet2') || wb.worksheets[0];
  if (!ws) {
    throw new Error('Worksheet data AMT tidak ditemukan pada file Excel.');
  }

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const nama = String(row.getCell(2).value ?? '').trim();
    const nip = String(row.getCell(4).value ?? '').trim();
    const jbt = String(row.getCell(5).value ?? '').trim() || 'AMT';

    if (!nama || !nip) {
      skippedCount++;
      continue;
    }

    const existing = await prisma.user.findUnique({
      where: { username: nip },
      select: { id: true }
    });

    const hashedPassword = await bcrypt.hash(nip, 10);

    await prisma.user.upsert({
      where: { username: nip },
      update: {
        name: nama,
        password: hashedPassword,
        role: 'AMT',
        jabatan: jbt,
        deletedAt: null
      },
      create: {
        username: nip,
        password: hashedPassword,
        name: nama,
        role: 'AMT',
        jabatan: jbt
      }
    });

    if (existing) {
      updatedCount++;
    } else {
      createdCount++;
    }
  }

  const totalAmt = await prisma.user.count({
    where: { role: 'AMT', deletedAt: null }
  });

  console.log('====================================================');
  console.log('Import Data AMT dari Excel selesai!');
  console.log(`  Baru ditambahkan : ${createdCount}`);
  console.log(`  Diperbarui       : ${updatedCount}`);
  console.log(`  Dilewati         : ${skippedCount}`);
  console.log(`  Total AMT aktif  : ${totalAmt}`);
  console.log('====================================================');
}

seedAmtFromExcel()
  .catch((err) => {
    console.error('Gagal mengimpor data AMT:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
