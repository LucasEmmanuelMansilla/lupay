import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, StatusBar, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '../api/api';
import { useApi } from '../api/api-context';
import { createQueries } from '../api/queries';
import { describeError } from '../blocks/copy';
import { NewPinSheet } from '../features/step-up/pin-sheets';
import { Card } from '../ui/card';
import { Button, TextCommand } from '../ui/command';
import { Notice } from '../ui/notice';
import { Row } from '../ui/row';
import { Sheet } from '../ui/sheet';
import { useTheme } from '../ui/theme/theme';
import { space } from '../ui/theme/tokens';
import { Conversation } from './conversation';

/** The conversation is the whole app: this only opens it. */
export function HomeScreen({
  hidesAmounts,
  onToggleAmounts,
  onOpenGallery,
}: {
  readonly hidesAmounts: boolean;
  readonly onToggleAmounts: () => void;
  /** Null outside development. */
  readonly onOpenGallery: (() => void) | null;
}) {
  const api = useApi();
  const queries = createQueries(api);
  const queryClient = useQueryClient();
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isChoosingPin, setIsChoosingPin] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const me = useQuery(queries.me);
  const isPerson = me.data?.role === 'user';
  const pinTitle = me.data?.hasPin ? 'Cambiar mi PIN' : 'Elegir mi PIN';
  const conversation = useQuery({ ...queries.conversation, enabled: isPerson });
  const error = me.error ?? conversation.error;

  const signOut = () => {
    void api.session.signOut();
  };
  async function startAgain() {
    setIsMenuOpen(false);
    setStartError(null);
    try {
      queryClient.setQueryData(queries.conversation.queryKey, await queries.startConversation());
    } catch (cause) {
      setStartError(cause instanceof ApiError ? cause.code : 'INTERNAL_ERROR');
    }
  }
  const onStartAgain = () => {
    void startAgain();
  };

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: colors.surface,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <View style={[styles.screen, { backgroundColor: colors.ground }]}>
        {startError ? (
          <View style={styles.notice}>
            <Notice icon="alert" tone="warning" title="No pudimos empezar otra conversación">
              {describeError(startError, null).help}
            </Notice>
          </View>
        ) : null}
        {conversation.data && isPerson ? (
          <Conversation
            // Another conversation, or the same one read again, starts from what the server has.
            key={`${conversation.data.conversationId}-${String(conversation.dataUpdatedAt)}`}
            conversation={conversation.data}
            hidesAmounts={hidesAmounts}
            onToggleAmounts={onToggleAmounts}
            onOpenMenu={() => {
              setIsMenuOpen(true);
            }}
            onStartAgain={onStartAgain}
            onReload={() => {
              void conversation.refetch();
            }}
          />
        ) : me.data?.role === 'superuser' ? (
          <View style={styles.alone}>
            <Notice
              icon="lock"
              title="Esta cuenta es de superusuario"
              command={<TextCommand title="Salir de LuPay" onPress={signOut} />}
            >
              Todavía no hay nada para administrar desde la app.
            </Notice>
          </View>
        ) : error ? (
          <View style={styles.alone}>
            <Notice
              icon="alert"
              tone="warning"
              title={describeError(error instanceof ApiError ? error.code : '', null).title}
              command={
                <Button
                  title="Reintentar"
                  onPress={() => {
                    void (me.isError ? me.refetch() : conversation.refetch());
                  }}
                />
              }
            >
              Tu dinero está bien.
            </Notice>
            <TextCommand title="Salir de LuPay" onPress={signOut} />
          </View>
        ) : (
          <View role="status" aria-label="Abriendo tu cuenta" style={styles.alone}>
            <ActivityIndicator color={colors.primary} />
          </View>
        )}
      </View>
      {isMenuOpen ? (
        <Sheet
          title="Opciones"
          onClose={() => {
            setIsMenuOpen(false);
          }}
        >
          <Card isPadded={false}>
            <Row
              title="Empezar otra conversación"
              detail="Esta queda guardada"
              label="Empezar otra conversación"
              onPress={onStartAgain}
            />
            {isPerson ? (
              <Row
                title={pinTitle}
                detail="Para confirmar cada operación"
                label={pinTitle}
                onPress={() => {
                  setIsMenuOpen(false);
                  setIsChoosingPin(true);
                }}
              />
            ) : null}
            {onOpenGallery ? (
              <Row
                title="Ver todas las pantallas"
                detail="Solo en desarrollo"
                label="Ver todas las pantallas"
                onPress={() => {
                  setIsMenuOpen(false);
                  onOpenGallery();
                }}
              />
            ) : null}
            <Row
              title="Salir de LuPay"
              detail="Vas a tener que ingresar de nuevo"
              label="Salir de LuPay"
              onPress={signOut}
            />
          </Card>
        </Sheet>
      ) : null}
      {isChoosingPin ? (
        <NewPinSheet
          command="Guardar PIN"
          onCreated={() => {
            setIsChoosingPin(false);
          }}
          onClose={() => {
            setIsChoosingPin(false);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  alone: { flex: 1, justifyContent: 'center', gap: space.md },
  notice: { paddingTop: space.md },
});
