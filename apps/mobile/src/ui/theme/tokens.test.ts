import { palettes, size, type Palette } from './tokens';

function luminance(hex: string): number {
  const channel = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(one: string, other: string): number {
  const [light = 0, dark = 0] = [luminance(one), luminance(other)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

const edges: readonly (readonly [keyof Palette, keyof Palette])[] = [
  ['outline', 'surface'],
  ['outline', 'raised'],
  ['primary', 'surface'],
  ['primary', 'raised'],
];

const pairs: readonly (readonly [keyof Palette, keyof Palette])[] = [
  ['ink', 'ground'],
  ['ink', 'surface'],
  ['ink', 'raised'],
  ['ink', 'warningSoft'],
  ['soft', 'ground'],
  ['soft', 'surface'],
  ['soft', 'raised'],
  ['primary', 'surface'],
  ['primary', 'ground'],
  ['primary', 'primarySoft'],
  ['onPrimary', 'primary'],
  ['positive', 'surface'],
  ['positive', 'positiveSoft'],
  ['warning', 'surface'],
  ['warning', 'warningSoft'],
];

describe.each(['light', 'dark'] as const)('%s palette', (scheme) => {
  test.each(pairs)('%s on %s is readable (4.5:1)', (text, ground) => {
    const palette = palettes[scheme];
    expect(contrast(palette[text], palette[ground])).toBeGreaterThanOrEqual(4.5);
  });

  test.each(edges)('%s against %s shows where a field is (3:1)', (edge, ground) => {
    const palette = palettes[scheme];
    expect(contrast(palette[edge], palette[ground])).toBeGreaterThanOrEqual(3);
  });
});

test('touch targets are at least 48 dp', () => {
  expect(Math.min(size.touch, size.row, size.button)).toBeGreaterThanOrEqual(48);
});
