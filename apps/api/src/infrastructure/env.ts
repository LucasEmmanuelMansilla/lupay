import { err, ok, type Result } from '@lupay/domain';
import { z } from 'zod';
import { ANTHROPIC_MODELS } from './anthropic-model.ts';

/** In dollars, kept as whole micros: 0.50 is 500000. */
const dollars = z
  .string()
  .regex(/^\d{1,4}(?:\.\d{1,2})?$/)
  .transform((text) => {
    const [units = '', cents = ''] = text.split('.');
    return BigInt(units + cents.padEnd(2, '0')) * 10_000n;
  });

const LOCAL_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

const envSchema = z
  .object({
    LUPAY_API_HOST: z.string().trim().min(1),
    LUPAY_API_PORT: z
      .string()
      .regex(/^\d{1,5}$/)
      .transform(Number)
      .pipe(z.number().min(1).max(65_535)),
    /** Without TLS only on this machine: the session and the PIN travel through it. */
    LUPAY_API_URL: z.url({ protocol: /^https?$/ }).refine((text) => {
      const { protocol, hostname } = new URL(text);
      return protocol === 'https:' || LOCAL_HOSTS.has(hostname);
    }),
    LUPAY_DATABASE_URL: z.string().regex(/^(?:pglite:(?!.*:\/\/)|postgres(?:ql)?:\/\/).+$/),
    LUPAY_AUTH_SECRET: z.string().min(32),
    LUPAY_SESSION_IDLE_MINUTES: z
      .string()
      .regex(/^\d{1,6}$/)
      .transform(Number)
      .pipe(z.number().min(1).max(525_600)),
    /** As the Android tools write it: 32 pairs separated by colons. */
    LUPAY_ANDROID_CERTIFICATE_SHA256: z
      .string()
      .regex(/^(?:[0-9a-f]{2}:?){31}[0-9a-f]{2}$/i)
      .transform((text) => text.replaceAll(':', '').toLowerCase()),
    /** `off` leaves only the shortcuts. `scripted` answers with fixed rules, to develop without a key. */
    LUPAY_AGENT_MODEL: z.enum([...ANTHROPIC_MODELS, 'scripted', 'off']),
    LUPAY_AGENT_PERSON_DAILY_USD: dollars,
    LUPAY_AGENT_TOTAL_DAILY_USD: dollars,
    LUPAY_ANTHROPIC_API_KEY: z.string().trim().optional(),
  })
  .refine(
    ({ LUPAY_AGENT_MODEL: model, LUPAY_ANTHROPIC_API_KEY: key }) =>
      model === 'off' || model === 'scripted' || Boolean(key),
    { path: ['LUPAY_ANTHROPIC_API_KEY'] },
  );

export type Env = z.infer<typeof envSchema>;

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
