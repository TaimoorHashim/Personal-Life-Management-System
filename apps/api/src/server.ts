import { PrismaClient } from '@lifeos/db';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';

async function main() {
  const config = readConfig(process.env);
  const db = new PrismaClient({ datasourceUrl: config.DATABASE_URL });
  try {
    await db.$connect();
  } catch {
    await db.$disconnect();
    throw new Error('Database connection failed');
  }

  const server = createApp(db, config).listen(config.PORT, () => {
    console.info(JSON.stringify({ event: 'api.started', port: config.PORT }));
  });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => server.close(() => void db.$disconnect()));
  }
}

main().catch((error: Error) => {
  console.error(JSON.stringify({ event: 'api.start_failed', message: error.message }));
  process.exitCode = 1;
});
