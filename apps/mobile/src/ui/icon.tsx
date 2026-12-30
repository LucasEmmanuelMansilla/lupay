import { View, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from './theme/theme';
import { radius, size, type Palette } from './theme/tokens';

// Drawn on a square of 24 with a line of 2.
const paths = {
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6Z',
  eyeOff:
    'M3 3l18 18M10 5.2A9.6 9.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.4 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5-1.4M9.9 9.9a3 3 0 0 0 4.2 4.2',
  send: 'M7 17L17 7M9 7h8v8',
  bill: 'M6 3h12v18l-3-2-3 2-3-2-3 2ZM9 8h6M9 12h6',
  account: 'M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8ZM4 21c0-4 3.5-6 8-6s8 2 8 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  alert: 'M12 7v6M12 16.9v.2',
  lock: 'M6 11h12v9H6ZM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18ZM12 7.5V12l3 2',
  close: 'M6 6l12 12M18 6L6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  stop: 'M7 7h10v10H7Z',
  up: 'M12 19V5M6 11l6-6 6 6',
  empty: 'M4 13l2.5-8h11L20 13v6H4ZM4 13h5l1 2.5h4l1-2.5h5',
} as const;

export type IconName = keyof typeof paths;

export function Icon({
  name,
  color,
  dimension = size.icon,
}: {
  readonly name: IconName;
  readonly color: keyof Palette;
  readonly dimension?: number;
}) {
  const { colors } = useTheme();
  return (
    <Svg width={dimension} height={dimension} viewBox="0 0 24 24">
      <Path
        d={paths[name]}
        stroke={colors[color]}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

const tones = {
  neutral: { ground: 'raised', icon: 'soft' },
  primary: { ground: 'primarySoft', icon: 'primary' },
  positive: { ground: 'positiveSoft', icon: 'positive' },
  warning: { ground: 'warningSoft', icon: 'warning' },
} as const;

export type Tone = keyof typeof tones;

/** An icon inside a soft circle. */
export function IconBadge({
  name,
  tone,
  dimension = size.avatar,
}: {
  readonly name: IconName;
  readonly tone: Tone;
  readonly dimension?: number;
}) {
  const { colors } = useTheme();
  const { ground, icon } = tones[tone];
  return (
    <View
      style={[
        styles.badge,
        { width: dimension, height: dimension, backgroundColor: colors[ground] },
      ]}
    >
      <Icon name={name} color={icon} dimension={dimension / 2} />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
});
