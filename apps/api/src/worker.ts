import { setTimeout as pause } from 'node:timers/promises';
import { PrismaClient } from '@lifeos/db';
import { readConfig } from './config.ts';
import { readDeliveryConfig } from './delivery-config.ts';
import { processDeliveries, publishReminders } from './reminder-worker.ts';
import { createSender } from './reminder-transports.ts';

async function main() {
  const config = readConfig(process.env);
  const channels = readDeliveryConfig(process.env);
  const db = new PrismaClient({ datasourceUrl: config.DATABASE_URL });
  const controller = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM'] as const) process.once(name, () => controller.abort());
  const send = createSender(channels, config.PUBLIC_ORIGIN);
  await db.$connect();
  console.info(JSON.stringify({ event: 'reminder_worker.started', push: !!channels.push, email: !!channels.email }));
  try {
    while (!controller.signal.aborted) {
      try {
        await publishReminders(db, channels);
        await processDeliveries(db, channels, send);
      } catch {
        console.error(JSON.stringify({ event: 'reminder_worker.cycle_failed' }));
      }
      await pause(5000, undefined, { signal: controller.signal }).catch(() => {});
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch(() => {
  console.error(JSON.stringify({ event: 'reminder_worker.start_failed' }));
  process.exitCode = 1;
});
