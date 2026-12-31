import type { BlockOf } from '@lupay/contracts';
import { StyleSheet, View } from 'react-native';
import { Card } from '../ui/card';
import { Notice } from '../ui/notice';
import { Row } from '../ui/row';
import { Text } from '../ui/text';
import { space } from '../ui/theme/tokens';
import { Avatar } from './avatar';
import { useBlockEnvironment } from './environment';
import { identifierFact } from './identifier-fact';

type Candidate = BlockOf<'recipient_picker'>['data']['candidates'][number];

function detailOf({ entityName, hasRecentAlias }: Candidate, address: string): string {
  return `${address}, ${entityName}${hasRecentAlias ? '. Cambió su alias hace poco' : ''}`;
}

export function RecipientPicker({ block }: { readonly block: BlockOf<'recipient_picker'> }) {
  const { onAction } = useBlockEnvironment();
  const { query, candidates } = block.data;
  if (candidates.length === 0) {
    return (
      <Notice icon="empty" title={`No encontramos a «${query}»`}>
        Probá con su alias o con el CVU completo.
      </Notice>
    );
  }
  return (
    <Card isPadded={false}>
      <View style={styles.title}>
        <Text variant="title" role="heading">{`¿A quién de «${query}»?`}</Text>
      </View>
      {candidates.map((candidate) => {
        const { accountId, holderName, picture, hasRecentAlias, alias, identifier } = candidate;
        const address = alias ?? identifier?.value ?? '';
        const spoken = alias ?? identifierFact('', address).spoken;
        return (
          <Row
            key={accountId}
            avatar={<Avatar picture={picture} direction="sent" />}
            title={holderName}
            detail={detailOf(candidate, address)}
            isWarning={hasRecentAlias}
            label={`Elegir a ${holderName}. ${detailOf(candidate, spoken)}`}
            onPress={() => {
              const message = `A ${holderName}, ${address || holderName}`;
              onAction({ type: 'suggest_message', message });
            }}
          />
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xs },
});
