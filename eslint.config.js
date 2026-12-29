import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

const injectedMessage = 'Inyectá el reloj, la aleatoriedad y los identificadores (AGENTS.md §12).';

export default defineConfig(
  globalIgnores([
    '.claude',
    'coverage',
    '**/.expo',
    '**/.turbo',
    'apps/mobile/android',
    'apps/mobile/ios',
  ]),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['vitest.config.ts'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/ban-ts-comment': 'error',
    },
  },
  {
    files: ['packages/domain/src/**/*.ts', 'apps/api/src/application/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: injectedMessage },
        { name: 'crypto', message: injectedMessage },
        { name: 'performance', message: injectedMessage },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: injectedMessage },
      ],
    },
  },
  { files: ['apps/mobile/**/*.tsx'], extends: [reactHooks.configs.flat.recommended] },
  prettier,
);
