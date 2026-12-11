import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const target = process.argv[2];
if (target !== 'local' && target !== 'test') throw new Error('Choose local or test.');
const isTest = target === 'test';
const file = isTest ? '.env.test' : '.env.migration';
const { DATABASE_URL } = parseEnv(readFileSync(file, 'utf8'));
const expected = isTest ? '/lifeos_test' : '/lifeos';
const url = new URL(DATABASE_URL);
if (url.protocol !== 'mysql:' || url.pathname !== expected) {
  throw new Error('Migration database must be ' + expected.slice(1));
}

const result = spawnSync(process.execPath, [
  'node_modules/prisma/build/index.js', 'migrate', 'deploy',
  '--schema', 'packages/db/prisma/schema.prisma',
], {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
