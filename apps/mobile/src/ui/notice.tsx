import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Card } from './card';
import { IconBadge, type IconName, type Tone } from './icon';
import { Text } from './text';
import { useTheme } from './theme/theme';
import { radius, space } from './theme/tokens';

type Words = { readonly title: string; readonly children?: string };

/** What happened and what to do, as a block of its own. */
export function Notice({
  title,
  children,
  icon,
  tone = 'neutral',
  command,
}: Words & { readonly icon: IconName; readonly tone?: Tone; readonly command?: ReactNode }) {
  return (
    <Card>
      <View style={styles.line}>
        <IconBadge name={icon} tone={tone} />
        <View style={styles.words}>
          <Text variant="strong">{title}</Text>
          {children ? (
            <Text variant="detail" color="soft">
              {children}
            </Text>
          ) : null}
        </View>
      </View>
      {command}
    </Card>
  );
}

/** A warning about something inside a card. */
export function Hint({
  title,
  children,
  tone = 'warning',
}: Words & { readonly tone?: 'warning' | 'neutral' }) {
  const { colors } = useTheme();
  const isWarning = tone === 'warning';
  return (
    <View
      accessible
      style={[styles.hint, { backgroundColor: isWarning ? colors.warningSoft : colors.raised }]}
    >
      <Text variant="detailStrong" color={isWarning ? 'warning' : 'ink'}>
        {title}
      </Text>
      {children ? <Text variant="detail">{children}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  words: { flex: 1, gap: space.xs },
  hint: { borderRadius: radius.sm, padding: space.md, gap: space.xs },
});
