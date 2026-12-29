/** A clock that only moves when told to. */
export function createTestClock(start: number) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
    set: (instant: number) => {
      current = instant;
    },
  };
}
