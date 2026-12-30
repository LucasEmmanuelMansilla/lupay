import { describe, expect, it } from 'vitest';
import { mentionsSecret } from './secrets.ts';

describe('mentionsSecret', () => {
  it.each([
    'mi pin es 4821',
    'PIN 4821',
    'el pin: 4821',
    'mi contraseña es hola123',
    'Mi CONTRASENA=hola123',
    'la clave es perro',
    'el código que me llegó es 123456',
    'me mandaron un codigo 123456, ¿qué hago?',
    'token: abcdef',
    'password: hunter2',
  ])('finds the secret in %j', (text) => {
    expect(mentionsSecret(text)).toBe(true);
  });

  it.each([
    '¿cuánto tengo?',
    '¿cómo cambio mi contraseña?',
    'me olvidé el pin',
    'pasame la clave virtual uniforme: 0009999000000000000420',
    'mi clave bancaria uniforme es 9990001800000000000420',
    'busco a pinamar.sol',
    '¿gasté 4821 pesos en luz?',
    'pagué 123456 de alquiler',
    'espinoza 1234',
  ])('lets %j through', (text) => {
    expect(mentionsSecret(text)).toBe(false);
  });
});
