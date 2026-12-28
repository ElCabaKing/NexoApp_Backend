// The e2e suite WIPES this database. Only ever point it at a disposable one.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://nexoapp:nexoapp@localhost:55432/nexoapp_test';
