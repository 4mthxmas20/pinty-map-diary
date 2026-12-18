// Which database the tests use. Under Stryker each worker process gets its own
// copy (pinty_test_stryker0, …) so mutants can be tested in parallel.
function testDatabaseUrl() {
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error('TEST_DATABASE_URL is not set (see .env.example)');
  const worker = process.env.STRYKER_MUTATOR_WORKER;
  if (worker === undefined) return base;
  const url = new URL(base);
  url.pathname = `${url.pathname}_stryker${worker}`;
  return url.toString();
}

module.exports = { testDatabaseUrl };
