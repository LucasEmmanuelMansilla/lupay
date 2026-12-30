import type { BlockOf } from '@lupay/contracts';
import { Share, StyleSheet, View } from 'react-native';
import { Card } from '../ui/card';
import { Button } from '../ui/command';
import { Facts } from '../ui/facts';
import { Text } from '../ui/text';
import { space } from '../ui/theme/tokens';
import { Avatar } from './avatar';
import { identifierFact } from './identifier-fact';

export function AccountData({ block }: { readonly block: BlockOf<'account_data'> }) {
  const { holderName, alias, identifier, picture, ...account } = block.data;
  const kind = identifier?.kind.toUpperCase() ?? 'CVU';
  const shared = [
    holderName,
    ...(alias ? [`Alias: ${alias}`] : []),
    ...(identifier ? [`${kind}: ${identifier.value}`] : []),
  ].join('\n');
  return (
    <Card>
      <View accessible style={styles.holder}>
        <Avatar picture={picture} direction="received" />
        <View style={styles.words}>
          <Text variant="strong">{holderName}</Text>
          <Text variant="detail" color="soft">
            Con estos datos te pueden enviar dinero
          </Text>
        </View>
      </View>
      <Facts
        facts={[
          ...(alias ? [{ name: 'Alias', value: alias }] : []),
          ...(identifier ? [identifierFact(kind, identifier.value)] : []),
          { name: 'Cuenta', value: account.accountType },
          { name: 'Número', value: account.accountNumber },
          { name: 'Entidad', value: account.entityName },
          { name: 'CUIT', value: account.maskedTaxId },
        ]}
      />
      <Button
        title={alias ? `Compartir alias y ${kind}` : `Compartir ${kind}`}
        onPress={() => {
          void Share.share({ message: shared });
        }}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  holder: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  words: { flex: 1 },
});
