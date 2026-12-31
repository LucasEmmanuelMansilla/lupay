import { pino, type DestinationStream, type Logger } from 'pino';

/** Sensitive fields, also one level down. Logs must carry route patterns, never bodies. */
const SENSITIVE = [
  'password',
  'token',
  'secret',
  'pin',
  'signature',
  'nonce',
  'email',
  'alias',
  'identifier',
  'cvu',
  'cbu',
  'taxId',
  'note',
  'content',
  'authorization',
  'cookie',
  '["set-cookie"]',
];

export function createLogger(destination?: DestinationStream): Logger {
  const paths = SENSITIVE.flatMap((field) => [
    field,
    field.startsWith('[') ? `*${field}` : `*.${field}`,
  ]);
  return pino(
    {
      base: null,
      redact: { paths, censor: '[oculto]' },
      serializers: { error: describeError },
    },
    ...(destination ? [destination] : []),
  );
}

/** Database errors carry the query with its values: only what identifies the failure is kept. */
function describeError(error: unknown): unknown {
  if (!(error instanceof Error)) {
    return { type: typeof error };
  }
  const { cause } = error;
  return {
    type: error.name,
    code: 'code' in error ? error.code : undefined,
    status: 'statusCode' in error ? error.statusCode : undefined, // Of the AI provider.
    frames: error.stack?.split('\n').filter((line) => line.trimStart().startsWith('at ')),
    ...(cause === undefined ? {} : { cause: describeError(cause) }),
  };
}
