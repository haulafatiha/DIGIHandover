const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const ExcelJS = require('exceljs');
const QRCode = require('qrcode');
const prisma = require('../src/config/prisma');

const VEHICLE_EXCEL_PATH = path.resolve(__dirname, '../../data/Nomor Polisi Mobil Tanki dan Kapasitas.xlsx');
const POLA_SEWA_EXCEL_PATH = path.resolve(__dirname, '../../data/Data MT Pola Sewa.xlsx');
const BARCODES_DIR = path.resolve(__dirname, '../barcodes');

function getJenisKendaraan(kapasitas) {
  if (kapasitas === 24) return 'Mobil Tanki 24 KL';
  if (kapasitas === 16) return 'Mobil Tanki 16 KL';
  if (kapasitas === 8) return 'Mobil Tanki 8 KL';
  return 'Mobil Tanki';
}

function cellText(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && val.result !== undefined) return String(val.result ?? '').trim();
  return String(val).trim();
}

async function loadBrandMap() {
  const brandMap = new Map();
  if (!fs.existsSync(POLA_SEWA_EXCEL_PATH)) return brandMap;

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(POLA_SEWA_EXCEL_PATH);
  const ws = wb.worksheets[0];
  if (!ws) return brandMap;

  for (let r = 7; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const rawNopol = cellText(row.getCell(2).value);
    const merk = cellText(row.getCell(17).value);
    if (rawNopol && merk) {
      brandMap.set(rawNopol.replace(/\s+/g, '').toUpperCase(), merk);
    }
  }
  return brandMap;
}

async function seedVehiclesFromExcel() {
  if (!fs.existsSync(BARCODES_DIR)) {
    fs.mkdirSync(BARCODES_DIR, { recursive: true });
  }

  const brandMap = await loadBrandMap();

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(VEHICLE_EXCEL_PATH);
  const ws = wb.getWorksheet('D. Pemasangan GPS sesuai fitur ') || wb.worksheets[0];
  if (!ws) {
    throw new Error('Worksheet data kendaraan tidak ditemukan pada file Excel.');
  }

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (let r = 8; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const noPolisi = cellText(row.getCell(2).value);
    const kapRaw = row.getCell(3).value;
    const kapasitas = kapRaw !== null && kapRaw !== undefined && !Number.isNaN(Number(kapRaw))
      ? Number(kapRaw)
      : null;

    if (!noPolisi) {
      skippedCount++;
      continue;
    }

    const jenisKendaraan = getJenisKendaraan(kapasitas);
    const brand = brandMap.get(noPolisi.replace(/\s+/g, '').toUpperCase()) || 'Pertamina';
    const barcode = noPolisi;

    const existing = await prisma.vehicle.findUnique({
      where: { noPolisi },
      select: { id: true, kapasitas: true, jenisKendaraan: true, brand: true, barcode: true }
    });

    if (existing) {
      if (
        existing.kapasitas !== kapasitas ||
        existing.jenisKendaraan !== jenisKendaraan ||
        existing.brand !== brand
      ) {
        await prisma.vehicle.update({
          where: { id: existing.id },
          data: { kapasitas, jenisKendaraan, brand }
        });
        updatedCount++;
      } else {
        skippedCount++;
      }
    } else {
      await prisma.vehicle.create({
        data: {
          noPolisi,
          barcode,
          jenisKendaraan,
          kapasitas,
          brand,
          status: 'READY_TO_START'
        }
      });
      createdCount++;
    }

    const qrPath = path.join(BARCODES_DIR, `${barcode}.png`);
    if (!fs.existsSync(qrPath)) {
      await QRCode.toFile(qrPath, barcode, {
        errorCorrectionLevel: 'H',
        width: 1024,
        margin: 4,
        color: { dark: '#000000', light: '#FFFFFF' }
      });
    }
  }

  const totalVehicles = await prisma.vehicle.count();

  console.log('====================================================');
  console.log('Sinkronisasi Data Kendaraan dari Excel selesai!');
  console.log(`  Baru ditambahkan : ${createdCount}`);
  console.log(`  Diperbarui       : ${updatedCount}`);
  console.log(`  Dilewati/Sesuai  : ${skippedCount}`);
  console.log(`  Total Kendaraan  : ${totalVehicles}`);
  console.log('====================================================');
}

seedVehiclesFromExcel()
  .catch((err) => {
    console.error('Gagal menyinkronkan data kendaraan:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
