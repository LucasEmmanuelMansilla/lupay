import type { BlockOf, Money } from '@lupay/contracts';
import { StyleSheet, View } from 'react-native';
import { Amount } from '../ui/amount';
import { Card } from '../ui/card';
import { Facts } from '../ui/facts';
import { formatMoney, speakMoney } from '../ui/format';
import { Text } from '../ui/text';
import { useTheme } from '../ui/theme/theme';
import { radius, size, space } from '../ui/theme/tokens';

/** A whole percentage, only to draw the bar. */
function percentOf(part: Money, total: Money): number {
  const whole = BigInt(total.amountMinor);
  return whole === 0n ? 0 : Number((BigInt(part.amountMinor) * 100n) / whole);
}

export function Limits({ block }: { readonly block: BlockOf<'limits'> }) {
  const { colors } = useTheme();
  const { perTransfer, daily, remainingToday } = block.data;
  const percent = percentOf(remainingToday, daily);
  return (
    <Card>
      <View style={styles.today}>
        <Text color="soft">Hoy todavía podés enviar</Text>
        <Amount spoken={speakMoney(remainingToday)}>{formatMoney(remainingToday)}</Amount>
        <View
          accessible
          role="progressbar"
          aria-label="Límite de hoy sin usar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          style={[styles.meter, { backgroundColor: colors.line }]}
        >
          <View style={[styles.left, { flex: percent, backgroundColor: colors.primary }]} />
          <View style={{ flex: 100 - percent }} />
        </View>
      </View>
      <Facts
        facts={[
          { name: 'Por envío', value: formatMoney(perTransfer), spoken: speakMoney(perTransfer) },
          { name: 'Por día', value: formatMoney(daily), spoken: speakMoney(daily) },
          { name: 'Servicios', value: 'Pagarlos no usa este límite' },
        ]}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  today: { gap: space.xs },
  meter: {
    flexDirection: 'row',
    height: size.meter,
    borderRadius: radius.full,
    overflow: 'hidden',
    marginTop: space.sm,
  },
  left: { borderRadius: radius.full },
});
