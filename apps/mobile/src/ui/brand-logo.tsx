import type { ReactNode } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

// Invented logos of invented companies. Their colors belong to each brand, not to the theme, so
// they are the same in light and dark. Drawn on a square of 64.

type Brand = { readonly ground: string; readonly drawing: ReactNode };

const wave = (y: number) => `M5 ${String(y)}q6.75-6 13.5 0t13.5 0t13.5 0t13.5 0`;

const brands: ReadonlyMap<string, Brand> = new Map<string, Brand>([
  [
    'lupay', // A wallet with its clasp.
    {
      ground: '#1D4ED8',
      drawing: (
        <>
          <Path
            d="M20 17h26a5 5 0 0 1 5 5v24a5 5 0 0 1-5 5H18a6 6 0 0 1-6-6V23a6 6 0 0 1 6-6Z"
            fill="#FFFFFF"
          />
          <Path d="M38 28h16v12H38a6 6 0 0 1 0-12Z" fill="#1D4ED8" />
          <Circle cx={41} cy={34} r={2.5} fill="#FFFFFF" />
        </>
      ),
    },
  ],
  [
    'luz-del-estuario', // The sun coming up over the river.
    {
      ground: '#F6C445',
      drawing: (
        <>
          <Path d="M17 37a15 15 0 0 1 30 0Z" fill="#14305C" />
          <Path
            d="M32 8v8M11.5 16.5l5.7 5.7M52.5 16.5l-5.7 5.7M4 36h7M53 36h7"
            stroke="#14305C"
            strokeWidth={4.5}
          />
          <Path d={wave(46)} stroke="#14305C" strokeWidth={4.5} fill="none" />
          <Path d={wave(55)} stroke="#14305C" strokeWidth={4.5} fill="none" />
        </>
      ),
    },
  ],
  [
    'gas-pampero', // A flame leaning with the wind of the pampas.
    {
      ground: '#1F5F8F',
      drawing: (
        <>
          <Path
            d="M22 53C10 45 13 31 24 26C31 23 33 17 30 8C43 11 47 19 46 26C50 25 52 22 52 19C61 33 56 48 45 54C37 58 28 57 22 53Z"
            fill="#F59A23"
          />
          <Path
            d="M28 51C22 44 27 37 34 34C38 32 39 29 38 26C47 32 48 44 41 51C37 54 32 54 28 51Z"
            fill="#FFFFFF"
          />
          <Path d="M4 17h15M4 26h8M4 35h5" stroke="#FFFFFF" strokeWidth={4} />
        </>
      ),
    },
  ],
  [
    'aguas-del-litoral', // A drop, half full.
    {
      ground: '#0E6F6E',
      drawing: (
        <>
          <Path d="M32 6C32 6 13 27 13 40a19 19 0 0 0 38 0C51 27 32 6 32 6Z" fill="#FFFFFF" />
          <Path d="M17 39q7.5-6 15 0t15 0a15 15 0 0 1-30 0Z" fill="#0E6F6E" />
        </>
      ),
    },
  ],
  [
    'fibra-nandu', // A rhea whose neck and legs are cables with their connectors.
    {
      ground: '#DE4B22',
      drawing: (
        <>
          <Path d="M5 41C5 28 19 23 31 30C39 35 37 46 26 48C16 50 6 49 5 41Z" fill="#FFFFFF" />
          <Path
            d="M29 38C42 40 46 30 43 16M17 47v10M26 47v10"
            stroke="#FFFFFF"
            strokeWidth={4.5}
            fill="none"
          />
          <Circle cx={43} cy={14} r={6.5} fill="#FFFFFF" />
          <Path d="M48 10l12 5l-12 4Z" fill="#FFFFFF" />
          <Circle cx={44} cy={13} r={1.8} fill="#DE4B22" />
          <Circle cx={17} cy={57} r={3.5} fill="#FFFFFF" />
          <Circle cx={26} cy={57} r={3.5} fill="#FFFFFF" />
        </>
      ),
    },
  ],
  [
    'telefonia-calandria', // The songbird inside a speech balloon.
    {
      ground: '#0B6B4F',
      drawing: (
        <>
          <Path
            d="M13 8h38a7 7 0 0 1 7 7v26a7 7 0 0 1-7 7H29L16 59V48h-3a7 7 0 0 1-7-7V15a7 7 0 0 1 7-7Z"
            fill="#FFFFFF"
          />
          <Path
            d="M11 38C19 35 21 25 31 22C35 14 45 13 47 20L55 23L47 26C46 37 36 42 27 40C21 39 17 38 11 38Z"
            fill="#0B6B4F"
          />
          <Circle cx={41} cy={21} r={2} fill="#FFFFFF" />
        </>
      ),
    },
  ],
  [
    'villa-ejemplo', // The town hall inside a coat of arms.
    {
      ground: '#2B3A67',
      drawing: (
        <>
          <Path d="M11 8h42v25c0 13-10 20-21 25C21 53 11 46 11 33Z" fill="#F4E6B8" />
          <Path
            d="M32 14L46 25H18ZM20 28h5v12h-5ZM29.5 28h5v12h-5ZM39 28h5v12h-5ZM18 43h28l-3 4H21Z"
            fill="#2B3A67"
          />
        </>
      ),
    },
  ],
  [
    'don-hilario', // The beret and the moustache of the owner.
    {
      ground: '#39593B',
      drawing: (
        <>
          <Path
            d="M6 27C5 17 22 10 37 11C52 12 61 18 57 25C54 29 46 28 40 27L38 32H16L14 28C10 29 7 29 6 27ZM34 12l1-6h4l-1 6Z"
            fill="#F4E6B8"
          />
          <Path
            d="M32 43C28 36 17 37 7 47C16 54 28 53 32 47C36 53 48 54 57 47C47 37 36 36 32 43Z"
            fill="#F4E6B8"
          />
        </>
      ),
    },
  ],
]);

export const findBrand = (brand: string) => brands.get(brand);

export function BrandLogo({
  brand,
  dimension,
}: {
  readonly brand: Brand;
  readonly dimension: number;
}) {
  return (
    <Svg width={dimension} height={dimension} viewBox="0 0 64 64">
      {brand.drawing}
    </Svg>
  );
}
