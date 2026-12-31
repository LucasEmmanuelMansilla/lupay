import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pressable, StyleSheet, View } from 'react-native';
import { useApi } from '../api/api-context';
import { createQueries } from '../api/queries';
import { useBlockEnvironment, usePrivateMoney } from '../blocks/environment';
import { IconButton } from '../ui/icon-button';
import { Text } from '../ui/text';
import { useTheme } from '../ui/theme/theme';
import { size, space } from '../ui/theme/tokens';

function BalanceAmount() {
  const { data, isError, refetch } = useQuery(createQueries(useApi()).balance);
  const { format, speak } = usePrivateMoney();
  if (data) {
    return (
      <Text variant="title" aria-label={`Saldo disponible, ${speak(data.balance)}`}>
        {format(data.balance)}
      </Text>
    );
  }
  if (!isError) {
    return <Text color="soft">Buscando tu saldo</Text>;
  }
  return (
    <Pressable
      role="button"
      aria-label="No pudimos ver tu saldo. Reintentar"
      onPress={() => {
        void refetch();
      }}
      style={styles.retry}
    >
      <Text variant="strong" color="primary">
        No pudimos verlo. Reintentar
      </Text>
    </Pressable>
  );
}

export const Balance = () => (
  <>
    <Text variant="detail" color="soft" aria-hidden>
      Saldo disponible
    </Text>
    <BalanceAmount />
  </>
);

/** The superuser has no money of their own. It says which powers they are using. */
export const AdminTitle = () => (
  <>
    <Text variant="detail" color="soft">
      LuPay
    </Text>
    <Text variant="title">Administración</Text>
  </>
);

/** Always there: the balance, the way to cover it, and what is not part of the conversation. */
export function Header({
  children,
  onOpenMenu,
}: {
  readonly children: ReactNode;
  readonly onOpenMenu: () => void;
}) {
  const { colors } = useTheme();
  const { hidesAmounts, onToggleAmounts } = useBlockEnvironment();
  return (
    <View
      style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.line }]}
    >
      <View style={styles.title}>{children}</View>
      <IconButton
        name={hidesAmounts ? 'Mostrar montos' : 'Ocultar montos'}
        icon={hidesAmounts ? 'eyeOff' : 'eye'}
        onPress={onToggleAmounts}
      />
      <IconButton name="Más opciones" icon="menu" onPress={onOpenMenu} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space.lg + space.xl,
    paddingRight: space.sm,
    paddingVertical: space.sm,
    borderBottomWidth: size.hairline,
  },
  title: { flex: 1 },
  retry: { minHeight: size.touch, justifyContent: 'center' },
});
