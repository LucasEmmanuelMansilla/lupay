/** Fixed window kept in memory: enough for one server. Returns whether the call is allowed. */
export function createRateLimit(options: {
  readonly max: number;
  readonly windowMs: number;
  readonly now: () => number;
}): (key: string) => boolean {
  let windowStart = options.now();
  let counts = new Map<string, number>();
  return (key) => {
    if (options.now() - windowStart >= options.windowMs) {
      windowStart = options.now();
      counts = new Map();
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= options.max;
  };
}
