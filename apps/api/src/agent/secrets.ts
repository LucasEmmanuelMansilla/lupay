const KEYWORD = String.raw`(?:pin|clave|contrase(?:ñ|n)a|password|c[oó]digo|token)`;
const NOT_A_SECRET = /clave (?:virtual|bancaria)/giu;

const PATTERNS = [
  // "mi pin es 4821", "clave: hola123"
  new RegExp(String.raw`(?<!\p{L})${KEYWORD}(?!\p{L})[^.\n]{0,20}?(?:\bes\b|:|=)\s*\S+`, 'iu'),
  // "pin 4821", "el código que me llegó 123456"
  new RegExp(String.raw`(?<!\p{L})${KEYWORD}(?!\p{L})[^.\n\d]{0,30}\d{4,8}(?!\d)`, 'iu'),
];

/**
 * Whether someone wrote a PIN, a password or a code in the chat. That message is never saved nor
 * sent to the model. It looks for the words people use, so it does not replace telling them.
 */
export function mentionsSecret(text: string): boolean {
  const clean = text.replaceAll(NOT_A_SECRET, '');
  return PATTERNS.some((pattern) => pattern.test(clean));
}
