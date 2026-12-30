// Everything here is made up. The .test domain cannot receive mail, tax ids start with 00 and the
// PSP and bank codes belong to nobody.

const people = [
  {
    key: 'julieta',
    name: 'Julieta Ferreyra',
    alias: 'julieta.mate.sol',
    customer: '000000000101',
    taxId: '00-00000101-0',
    openingBalanceMinor: 850_000_00n,
  },
  {
    key: 'tomas',
    name: 'Tomás Quiroga',
    alias: 'tomas.rueda.norte',
    customer: '000000000102',
    taxId: '00-00000102-0',
    openingBalanceMinor: 320_500_50n,
  },
  {
    key: 'camila',
    name: 'Camila Sosa',
    alias: 'cami.lluvia',
    customer: '000000000103',
    taxId: '00-00000103-0',
    openingBalanceMinor: 1_475_000_00n,
  },
  {
    key: 'bruno',
    name: 'Bruno Paz',
    alias: 'bruno.sierra',
    customer: '000000000104',
    taxId: '00-00000104-0',
    openingBalanceMinor: 12_300_00n,
  },
] as const;

const externals = [
  {
    key: 'almacen',
    name: 'Almacén Don Hilario',
    alias: 'almacen.hilario',
    bankAccount: '0000000000201',
    taxId: '00-00000201-0',
    entityName: 'Banco Ficticio del Sur',
    brand: 'don-hilario',
  },
  {
    key: 'marta',
    name: 'Marta Ledesma',
    alias: 'marta.nube.trigo',
    bankAccount: '0000000000202',
    taxId: '00-00000202-0',
    entityName: 'Banco Ficticio del Sur',
    brand: null,
  },
] as const;

const billers = [
  {
    key: 'luz',
    name: 'Luz del Estuario',
    service: 'electricity',
    taxId: '00-00000301-0',
    brand: 'luz-del-estuario',
  },
  { key: 'gas', name: 'Gas Pampero', service: 'gas', taxId: '00-00000302-0', brand: 'gas-pampero' },
  {
    key: 'agua',
    name: 'Aguas del Litoral Sur',
    service: 'water',
    taxId: '00-00000303-0',
    brand: 'aguas-del-litoral',
  },
  {
    key: 'internet',
    name: 'Fibra Ñandú',
    service: 'internet',
    taxId: '00-00000304-0',
    brand: 'fibra-nandu',
  },
  {
    key: 'telefono',
    name: 'Telefonía Calandria',
    service: 'phone',
    taxId: '00-00000305-0',
    brand: 'telefonia-calandria',
  },
  {
    key: 'tasas',
    name: 'Tasas de Villa Ejemplo',
    service: 'taxes',
    taxId: '00-00000306-0',
    brand: 'villa-ejemplo',
  },
] as const;

/** Days are relative to the day the data is created, so there are always bills about to expire. */
const bills = [
  { payer: 'julieta', biller: 'luz', amountMinor: 48_320_75n, lateMinor: 50_736_79n, dueInDays: 3 },
  {
    payer: 'julieta',
    biller: 'gas',
    amountMinor: 21_900_00n,
    lateMinor: 22_995_00n,
    dueInDays: -4,
  },
  {
    payer: 'julieta',
    biller: 'internet',
    amountMinor: 35_499_00n,
    lateMinor: 37_273_95n,
    dueInDays: 12,
  },
  { payer: 'tomas', biller: 'luz', amountMinor: 61_204_10n, lateMinor: 64_264_31n, dueInDays: 6 },
  {
    payer: 'tomas',
    biller: 'telefono',
    amountMinor: 18_750_00n,
    lateMinor: 19_687_50n,
    dueInDays: -1,
  },
  { payer: 'camila', biller: 'agua', amountMinor: 14_610_40n, lateMinor: 15_340_92n, dueInDays: 9 },
  {
    payer: 'camila',
    biller: 'tasas',
    amountMinor: 27_880_00n,
    lateMinor: 29_274_00n,
    dueInDays: 1,
  },
  { payer: 'bruno', biller: 'gas', amountMinor: 16_340_00n, lateMinor: 17_157_00n, dueInDays: 5 },
] as const;

/** From oldest to newest. */
const transfers = [
  { from: 'julieta', to: 'marta', amountMinor: 180_000_00n, note: 'Alquiler', daysAgo: 25 },
  { from: 'camila', to: 'julieta', amountMinor: 42_000_00n, note: 'Regalo de Sofi', daysAgo: 18 },
  { from: 'tomas', to: 'almacen', amountMinor: 23_450_00n, note: '', daysAgo: 11 },
  { from: 'julieta', to: 'tomas', amountMinor: 15_500_00n, note: 'Asado del domingo', daysAgo: 6 },
  { from: 'julieta', to: 'tomas', amountMinor: 8_200_00n, note: 'Entradas', daysAgo: 2 },
  { from: 'bruno', to: 'camila', amountMinor: 3_100_00n, note: 'Café', daysAgo: 1 },
] as const;

export const demoData = { people, externals, billers, bills, transfers };
