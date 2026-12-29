import { expect, it } from 'vitest';
import { createLogger } from './logger.ts';

function logged(entry: object): string {
  let text = '';
  createLogger({ write: (line) => (text += line) }).error(entry, 'message');
  return text;
}

it.each([
  'password',
  'token',
  'secret',
  'pin',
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
  'set-cookie',
])('hides %s, also inside another object', (field) => {
  const text = logged({ [field]: 'private-1', user: { [field]: 'private-2' } });
  expect(text).not.toContain('private');
  expect(text).toContain('[oculto]');
});

it('keeps what identifies a failure, without its message or values', () => {
  const cause = Object.assign(new Error('Key (email)=(ana@lupay.test)'), { code: '23505' });
  const text = logged({ error: new Error('params: 0009999000000000000420', { cause }) });
  expect(text).toContain('23505');
  expect(text).toContain('logger.test.ts');
  expect(text).not.toContain('ana@lupay.test');
  expect(text).not.toContain('0009999000000000000420');
});
