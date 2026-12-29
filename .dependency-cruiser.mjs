const TEST = '\\.test\\.tsx?$';

/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: [
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
    { name: 'not-to-unresolvable', severity: 'error', from: {}, to: { couldNotResolve: true } },
    {
      name: 'domain-is-pure',
      comment: 'domain no importa nada externo: ni npm, ni Node, ni otros paquetes.',
      severity: 'error',
      from: { path: '^packages/domain/src', pathNot: TEST },
      to: { pathNot: '^packages/domain/src' },
    },
    {
      name: 'contracts-only-zod',
      severity: 'error',
      from: { path: '^packages/contracts/src', pathNot: TEST },
      to: { pathNot: '^packages/contracts/src|node_modules/zod/' },
    },
    {
      name: 'application-only-domain',
      comment: 'Los casos de uso dependen de puertos, nunca de adaptadores ni librerías.',
      severity: 'error',
      from: { path: '^apps/api/src/application', pathNot: TEST },
      to: { pathNot: '^apps/api/src/application|^packages/domain/src' },
    },
    {
      name: 'adapters-are-independent',
      comment: 'http, agent e infrastructure solo se conectan en composition.ts.',
      severity: 'error',
      from: { path: '^apps/api/src/(http|agent|infrastructure)/', pathNot: TEST },
      to: {
        path: '^apps/api/src/(http|agent|infrastructure)/',
        pathNot: '^apps/api/src/$1/',
      },
    },
    {
      name: 'mobile-only-contracts',
      severity: 'error',
      from: { path: '^apps/mobile' },
      to: { path: '^(apps/api|packages/(?!contracts/))|^@lupay/(?!contracts)' },
    },
    {
      name: 'packages-not-to-apps',
      severity: 'error',
      from: { path: '^packages' },
      to: { path: '^apps' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(\\.expo|\\.turbo)/|^apps/mobile/(android|ios)/' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'types', 'default'],
    },
  },
};
