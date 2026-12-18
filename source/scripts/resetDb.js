// Drops everything in DATABASE_URL's public schema. Development and CI only.
const { Client } = require('pg');
require('dotenv').config({ quiet: true });

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to reset a production database');
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    console.log('Database reset');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
