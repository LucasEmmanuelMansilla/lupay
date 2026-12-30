/** A CVU or CBU. A screen reader says it digit by digit, not as a huge number. */
export const identifierFact = (name: string, value: string) => ({
  name,
  value,
  spoken: value.split('').join(' '),
});
