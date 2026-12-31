const spell = (digits: string) => digits.split('').join(' ');

/** A CVU, a CBU or an account. A screen reader says it digit by digit, not as a huge number. */
export const identifierFact = (name: string, value: string) => ({
  name,
  value,
  spoken: spell(value),
});

/** It comes masked, with only the end of it. */
export const taxIdFact = (masked: string) => ({
  name: 'CUIT',
  value: masked,
  spoken: `terminado en ${spell(masked.replace(/\D/g, ''))}`,
});
