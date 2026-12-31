import { tool } from 'ai';
import type { z } from 'zod';
import type { Finding } from './find.ts';

/** The app gets the block and the model, only its part. */
export const define = <Schema extends z.ZodType>(
  description: string,
  inputSchema: Schema,
  execute: (input: z.infer<Schema>) => Promise<Finding>,
) =>
  tool({
    description,
    inputSchema,
    strict: true,
    execute: (input: z.infer<Schema>) => execute(input),
    toModelOutput: ({ output }) => ({ type: 'json', value: output.forModel }),
  });
