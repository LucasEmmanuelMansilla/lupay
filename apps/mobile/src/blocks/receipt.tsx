import type { BlockOf, Operation } from '@lupay/contracts';
import { StyleSheet, View } from 'react-native';
import { Card } from '../ui/card';
import { capitalize, formatMoment } from '../ui/format';
import { Icon } from '../ui/icon';
import { Text } from '../ui/text';
import { space } from '../ui/theme/tokens';
import { adminReceiptTitle } from './admin-operation';
import { useBlockEnvironment } from './environment';
import { OperationDetails, OperationSummary } from './operation';

const titles = {
  transfer: 'Envío realizado',
  bill_payment: 'Pago realizado',
  alias_change: 'Alias actualizado',
} as const;

const titleOf = (operation: Operation) =>
  'target' in operation ? adminReceiptTitle(operation) : titles[operation.kind];

export function Receipt({ block }: { readonly block: BlockOf<'receipt'> }) {
  const now = useBlockEnvironment().now();
  const { transactionId, occurredAt, operation } = block.data;
  return (
    <Card>
      <View style={styles.title}>
        <Icon name="check" color="positive" />
        <Text variant="strong" color="positive">
          {titleOf(operation)}
        </Text>
      </View>
      <OperationSummary operation={operation} stage="after" />
      <OperationDetails
        operation={operation}
        now={now}
        isPending={false}
        firstFacts={[
          { name: 'Fecha', value: capitalize(formatMoment(occurredAt, now)) },
          { name: 'Operación', value: transactionId },
        ]}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  title: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
});
