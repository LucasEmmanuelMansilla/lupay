import { err, ok, type Result } from '@lupay/domain';
import { z } from 'zod';

const envSchema = z.object({
  LUPAY_API_HOST: z.string().trim().min(1),
  LUPAY_API_PORT: z
    .string()
    .regex(/^\d{1,5}$/)
    .transform(Number)
    .pipe(z.number().min(1).max(65_535)),
  LUPAY_API_URL: z.url({ protocol: /^https?$/ }),
  LUPAY_DATABASE_URL: z.string().regex(/^(?:pglite:|postgres(?:ql)?:\/\/).+$/),
  LUPAY_AUTH_SECRET: z.string().min(32),
  LUPAY_SESSION_IDLE_MINUTES: z
    .string()
    .regex(/^\d{1,6}$/)
    .transform(Number)
    .pipe(z.number().min(1).max(525_600)),
});

type Env = z.infer<typeof envSchema>;

/** On failure returns only variable names: values may be secrets and must not reach the logs. */
export function parseEnv(
  source: Readonly<Record<string, string | undefined>>,
): Result<Env, readonly string[]> {
  const parsed = envSchema.safeParse(source);
  if (parsed.success) {
    return ok(parsed.data);
  }
  return err([...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))]);
}
