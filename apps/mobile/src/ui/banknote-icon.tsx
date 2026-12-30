import Svg, { Circle, Path } from 'react-native-svg';

export type Direction = 'sent' | 'received';

const arrows: Readonly<Record<Direction, string>> = {
  sent: 'M20 11l8-8M21.5 3H28v6.5',
  received: 'M28 3l-8 8M20 4.5V11h6.5',
};

/** A banknote. The arrow leaves it when the money was sent and enters when it was received. */
export function BanknoteIcon({
  direction,
  color,
  dimension,
}: {
  readonly direction: Direction | null;
  readonly color: string;
  readonly dimension: number;
}) {
  const line = {
    stroke: color,
    strokeWidth: 2.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    fill: 'none',
  } as const;
  return (
    <Svg width={dimension} height={dimension} viewBox={direction ? '0 0 32 32' : '0 6 32 32'}>
      <Path d="M3 15h26v14H3Z" {...line} />
      <Circle cx={16} cy={22} r={3} fill={color} />
      {direction ? <Path d={arrows[direction]} {...line} /> : null}
    </Svg>
  );
}
