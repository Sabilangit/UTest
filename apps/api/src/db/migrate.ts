import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localMigrations = path.resolve(__dirname, 'migrations');
const srcMigrations = path.resolve(__dirname, '../../src/db/migrations');
const migrationsFolder = fs.existsSync(localMigrations) ? localMigrations : srcMigrations;

async function runMigrations() {
  console.log(`Running Drizzle migrations from ${migrationsFolder}...`);
  await migrate(db, { migrationsFolder });
  console.log('Migrations completed successfully.');
}

runMigrations()
  .catch((err) => {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
