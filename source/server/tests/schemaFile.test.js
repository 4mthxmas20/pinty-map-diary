// database/schema.sql is generated from the migrations; it must not drift
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

test('database/schema.sql matches the migrations (run npm run db:schema)', () => {
  const file = path.join(__dirname, '..', '..', 'database', 'schema.sql');
  const before = fs.readFileSync(file, 'utf8');
  execFileSync(process.execPath, [path.join(__dirname, '..', '..', 'scripts', 'buildSchema.js')], { stdio: 'pipe' });
  expect(fs.readFileSync(file, 'utf8')).toBe(before);
});
