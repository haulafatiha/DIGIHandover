const {
  EXPECTED_TEST_DB_NAME,
  extractDatabaseName,
  assertTestDatabaseUrl
} = require('../src/utils/testDbGuard');

describe('Database Safety Guard (Pure Unit Tests — No DB Connection)', () => {
  test('Menerima URL valid digihandover_test dengan localhost atau 127.0.0.1, port 3306, dan username valid', () => {
    const validUrls = [
      'mysql://root:@127.0.0.1:3306/digihandover_test',
      'mysql://user:pass@localhost:3306/digihandover_test',
      'mysql://tester:secret@127.0.0.1:3306/digihandover_test?connection_limit=5'
    ];

    for (const url of validUrls) {
      expect(extractDatabaseName(url)).toBe(EXPECTED_TEST_DB_NAME);
      const result = assertTestDatabaseUrl(url);
      expect(result.valid).toBe(true);
      expect(result.databaseName).toBe('digihandover_test');
      expect(['localhost', '127.0.0.1']).toContain(result.hostname);
      expect(result.port).toBe('3306');
    }
  });

  test('Menolak keras database development handover_pertamina (termasuk trik substring/query)', () => {
    const forbiddenUrls = [
      'mysql://root:@localhost:3306/handover_pertamina',
      'mysql://root:pass@127.0.0.1:3306/handover_pertamina?schema=digihandover_test',
      'mysql://digihandover_test:pass@localhost:3306/handover_pertamina'
    ];

    for (const url of forbiddenUrls) {
      expect(() => assertTestDatabaseUrl(url)).toThrow(/DATABASE_GUARD_ERROR/);
    }
  });

  test('Menolak nama database lain selain digihandover_test', () => {
    const otherDbUrls = [
      'mysql://root:@localhost:3306/digihandover_test_2',
      'mysql://root:@localhost:3306/other_db',
      'mysql://root:@localhost:3306/mysql',
      'mysql://root:@localhost:3306/'
    ];

    for (const url of otherDbUrls) {
      expect(() => assertTestDatabaseUrl(url)).toThrow(/DATABASE_GUARD_ERROR/);
    }
  });

  test('Menolak host selain localhost dan 127.0.0.1', () => {
    const invalidHostUrls = [
      'mysql://root:@192.168.1.10:3306/digihandover_test',
      'mysql://root:@db.production.local:3306/digihandover_test',
      'mysql://root:@0.0.0.0:3306/digihandover_test'
    ];

    for (const url of invalidHostUrls) {
      expect(() => assertTestDatabaseUrl(url)).toThrow(/DATABASE_GUARD_ERROR/);
    }
  });

  test('Menolak port selain 3306 (termasuk port kosong)', () => {
    const invalidPortUrls = [
      'mysql://root:@127.0.0.1:3307/digihandover_test',
      'mysql://root:@localhost:5432/digihandover_test',
      'mysql://root:@localhost/digihandover_test'
    ];

    for (const url of invalidPortUrls) {
      expect(() => assertTestDatabaseUrl(url)).toThrow(/DATABASE_GUARD_ERROR/);
    }
  });

  test('Menolak username kosong pada DATABASE_URL', () => {
    const missingUserUrls = [
      'mysql://127.0.0.1:3306/digihandover_test',
      'mysql://:pass@localhost:3306/digihandover_test'
    ];

    for (const url of missingUserUrls) {
      expect(() => assertTestDatabaseUrl(url)).toThrow(/DATABASE_GUARD_ERROR/);
    }
  });

  test('Menolak query parameter mencurigakan yang mengarah ke schema/database lain', () => {
    const suspiciousQueryUrls = [
      'mysql://root:@127.0.0.1:3306/digihandover_test?schema=handover_pertamina',
      'mysql://root:@127.0.0.1:3306/digihandover_test?database=other_db',
      'mysql://root:@127.0.0.1:3306/digihandover_test?db=handover_pertamina',
      'mysql://root:@127.0.0.1:3306/digihandover_test?target=handover_pertamina'
    ];

    for (const url of suspiciousQueryUrls) {
      expect(() => assertTestDatabaseUrl(url)).toThrow(/DATABASE_GUARD_ERROR/);
    }
  });

  test('Menolak format URL invalid dan protokol non-MySQL Prisma', () => {
    const invalidUrls = [
      'not-a-valid-url',
      'http://localhost:3306/digihandover_test',
      'postgres://root:pass@localhost:3306/digihandover_test',
      'mysqls://root:pass@localhost:3306/digihandover_test',
      'mysql://root:@localhost:3306/digihandover_test/extra'
    ];

    for (const url of invalidUrls) {
      expect(() => assertTestDatabaseUrl(url)).toThrow(/DATABASE_GUARD_ERROR/);
    }
  });

  test('Menolak DATABASE_URL kosong, null, atau undefined', () => {
    for (const emptyVal of ['', '   ', null, undefined]) {
      expect(() => assertTestDatabaseUrl(emptyVal)).toThrow(/DATABASE_GUARD_ERROR/);
    }
  });
});
