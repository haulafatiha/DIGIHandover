const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { assertTestDatabaseUrl } = require('../src/utils/testDbGuard');

const envTestPath = path.resolve(__dirname, '../.env.test');

if (!fs.existsSync(envTestPath)) {
  throw new Error(
    `INTEGRATION_SETUP_ERROR: File '${envTestPath}' tidak ditemukan. Integration test dilarang fallback ke backend/.env.`
  );
}

// Muat .env.test secara eksplisit dengan override: true sebelum modul aplikasi/Prisma di-import
dotenv.config({ path: envTestPath, override: true });
process.env.NODE_ENV = 'test';
process.env.INTEGRATION_TEST = 'true';

// Validasi ketat bahwa DATABASE_URL hanya menunjuk ke digihandover_test
assertTestDatabaseUrl(process.env.DATABASE_URL);
