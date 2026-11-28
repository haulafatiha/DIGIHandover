const EXPECTED_TEST_DB_NAME = 'digihandover_test';
const ALLOWED_PROTOCOLS = ['mysql:'];
const ALLOWED_HOSTNAMES = ['localhost', '127.0.0.1'];
const EXPECTED_PORT = '3306';
const FORBIDDEN_DB_NAMES = ['handover_pertamina', 'mysql', 'information_schema', 'performance_schema', 'sys'];
const SUSPICIOUS_QUERY_KEYS = ['schema', 'database', 'db', 'dbname'];

/**
 * Mengurai DATABASE_URL secara ketat menggunakan WHATWG URL parser (bukan pencarian substring)
 * dan memvalidasi komponen koneksi MySQL testing.
 * @param {string} databaseUrl
 * @returns {URL}
 */
function parseTestDatabaseUrl(databaseUrl) {
  if (typeof databaseUrl !== 'string' || databaseUrl.trim() === '') {
    throw new Error('DATABASE_GUARD_ERROR: DATABASE_URL kosong atau tidak terdefinisi.');
  }

  let parsed;
  try {
    parsed = new URL(databaseUrl.trim());
  } catch (_) {
    throw new Error('DATABASE_GUARD_ERROR: Format DATABASE_URL tidak valid.');
  }

  if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) {
    throw new Error(
      `DATABASE_GUARD_ERROR: Protokol database '${parsed.protocol}' tidak valid (harus mysql: sesuai dukungan Prisma MySQL).`
    );
  }

  if (!parsed.username || parsed.username.trim() === '') {
    throw new Error('DATABASE_GUARD_ERROR: Username database pada DATABASE_URL wajib diisi.');
  }

  const hostname = (parsed.hostname || '').toLowerCase();
  if (!ALLOWED_HOSTNAMES.includes(hostname)) {
    throw new Error(
      `DATABASE_GUARD_ERROR: Hostname '${parsed.hostname || '(kosong)'}' tidak diizinkan untuk integration test. Hanya 'localhost' atau '127.0.0.1' yang diizinkan.`
    );
  }

  if (parsed.port !== EXPECTED_PORT) {
    throw new Error(
      `DATABASE_GUARD_ERROR: Port '${parsed.port || '(kosong)'}' tidak diizinkan untuk integration test. Harus menggunakan port '${EXPECTED_PORT}'.`
    );
  }

  const rawPath = parsed.pathname.replace(/^\/+/, '');
  if (!rawPath || rawPath.includes('/')) {
    throw new Error('DATABASE_GUARD_ERROR: Nama database pada DATABASE_URL tidak ditemukan atau tidak valid.');
  }

  for (const [key, value] of parsed.searchParams.entries()) {
    const normalizedKey = key.trim().toLowerCase();
    const normalizedValue = value.trim().toLowerCase();

    if (SUSPICIOUS_QUERY_KEYS.includes(normalizedKey)) {
      throw new Error(
        `DATABASE_GUARD_ERROR: Query parameter '${key}' tidak diizinkan pada DATABASE_URL integration test.`
      );
    }

    if (FORBIDDEN_DB_NAMES.includes(normalizedValue)) {
      throw new Error(
        `DATABASE_GUARD_ERROR: Query parameter pada DATABASE_URL mengandung referensi database terlarang '${value}'.`
      );
    }
  }

  return parsed;
}

/**
 * Mengembalikan nama database dari DATABASE_URL yang tervalidasi strukturnya.
 * @param {string} databaseUrl
 * @returns {string}
 */
function extractDatabaseName(databaseUrl) {
  const parsed = parseTestDatabaseUrl(databaseUrl);
  const rawPath = parsed.pathname.replace(/^\/+/, '');
  return decodeURIComponent(rawPath);
}

/**
 * Memastikan DATABASE_URL hanya menunjuk ke database testing yang diizinkan (digihandover_test)
 * pada host lokal (localhost / 127.0.0.1) dan port 3306.
 * @param {string} databaseUrl
 * @param {string} [expectedDbName='digihandover_test']
 * @returns {{ valid: true, databaseName: string, hostname: string, port: string }}
 */
function assertTestDatabaseUrl(databaseUrl, expectedDbName = EXPECTED_TEST_DB_NAME) {
  const parsed = parseTestDatabaseUrl(databaseUrl);
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));

  if (FORBIDDEN_DB_NAMES.includes(dbName.toLowerCase())) {
    throw new Error(
      `DATABASE_GUARD_ERROR: Akses ditolak! Integration test dilarang keras terhubung ke database '${dbName}'.`
    );
  }

  if (dbName !== expectedDbName) {
    throw new Error(
      `DATABASE_GUARD_ERROR: Database '${dbName}' tidak diizinkan untuk integration test. Hanya '${expectedDbName}' yang diizinkan.`
    );
  }

  return {
    valid: true,
    databaseName: dbName,
    hostname: parsed.hostname.toLowerCase(),
    port: parsed.port
  };
}

module.exports = {
  EXPECTED_TEST_DB_NAME,
  ALLOWED_PROTOCOLS,
  ALLOWED_HOSTNAMES,
  EXPECTED_PORT,
  FORBIDDEN_DB_NAMES,
  SUSPICIOUS_QUERY_KEYS,
  parseTestDatabaseUrl,
  extractDatabaseName,
  assertTestDatabaseUrl
};
