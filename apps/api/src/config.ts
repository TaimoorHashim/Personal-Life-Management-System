import { z } from 'zod';

const environment = z.object({
  DATABASE_URL: z.string().startsWith('mysql://'),
  JWT_SECRET: z.string().min(32).refine((value) => !value.startsWith('REPLACE_')),
  PUBLIC_ORIGIN: z.url().transform((value) => new URL(value).origin),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
});

export function readConfig(input: NodeJS.ProcessEnv) {
  const parsed = environment.safeParse(input);
  if (!parsed.success) {
    throw new Error('Invalid configuration fields: ' + parsed.error.issues.map((issue) => issue.path.join('.')).join(', '));
  }
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.PUBLIC_ORIGIN.startsWith('https://')) {
    throw new Error('PUBLIC_ORIGIN requires HTTPS in production');
  }
  return parsed.data;
}

export type Config = ReturnType<typeof readConfig>;
