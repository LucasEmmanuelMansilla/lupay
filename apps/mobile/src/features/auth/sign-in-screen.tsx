import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '../../api/api';
import { useApi } from '../../api/api-context';
import { BrandLogo, findBrand } from '../../ui/brand-logo';
import { Card } from '../../ui/card';
import { Button } from '../../ui/command';
import { Hint } from '../../ui/notice';
import { Text } from '../../ui/text';
import { TextField } from '../../ui/text-field';
import { useTheme } from '../../ui/theme/theme';
import { radius, size, space } from '../../ui/theme/tokens';
import { WindowGuard } from '../phone-guard/window-guard';

type Problem = { readonly title: string; readonly help: string };

const problems: ReadonlyMap<string, Problem> = new Map([
  ['MISSING', { title: 'Faltan datos', help: 'Escribí tu correo y tu contraseña.' }],
  [
    'HTTP_401',
    { title: 'El correo o la contraseña no coinciden', help: 'Revisalos y probá de nuevo.' },
  ],
  ['INVALID_REQUEST', { title: 'Ese correo no es válido', help: 'Revisá que esté completo.' }],
  [
    'HTTP_403',
    { title: 'Por ahora no podés ingresar', help: 'Tu cuenta sigue recibiendo dinero.' },
  ],
  ['TOO_MANY_REQUESTS', { title: 'Fueron muchos intentos', help: 'Esperá unos minutos.' }],
  ['HTTP_429', { title: 'Fueron muchos intentos', help: 'Esperá unos minutos.' }],
  ['NETWORK', { title: 'No hay conexión con LuPay', help: 'Revisá tu internet y probá de nuevo.' }],
]);

const UNKNOWN: Problem = { title: 'No pudimos ingresar', help: 'Probá de nuevo en un rato.' };

export function SignInScreen() {
  const { session } = useApi();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isSending, setIsSending] = useState(false);
  const brand = findBrand('lupay');

  async function signIn() {
    if (isSending) {
      return;
    }
    if (email.trim() === '' || password === '') {
      setProblem(problems.get('MISSING') ?? UNKNOWN);
      return;
    }
    setProblem(null);
    setIsSending(true);
    try {
      await session.signIn(email.trim(), password);
    } catch (error) {
      setProblem((error instanceof ApiError ? problems.get(error.code) : undefined) ?? UNKNOWN);
      setIsSending(false);
    }
  }

  const submit = () => {
    void signIn();
  };
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.screen, { backgroundColor: colors.ground }]}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.xxl },
        ]}
      >
        <View style={styles.header}>
          {brand ? (
            <View style={[styles.logo, { backgroundColor: brand.ground }]}>
              <BrandLogo brand={brand} dimension={size.avatarLarge} />
            </View>
          ) : null}
          <Text variant="title" role="heading">
            Ingresá a LuPay
          </Text>
        </View>
        <Card>
          <WindowGuard />
          <TextField
            name="Correo"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            inputMode="email"
            maxLength={254}
            submitBehavior="submit"
          />
          <TextField
            name="Contraseña"
            value={password}
            onChangeText={setPassword}
            autoCapitalize="none"
            autoComplete="current-password"
            autoCorrect={false}
            secureTextEntry
            maxLength={128}
            enterKeyHint="done"
            onSubmitEditing={submit}
          />
          {problem ? (
            <View role="alert" aria-live="polite">
              <Hint title={problem.title}>{problem.help}</Hint>
            </View>
          ) : null}
          <Button
            title={isSending ? 'Ingresando' : 'Ingresar'}
            isBusy={isSending}
            onPress={submit}
          />
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', gap: space.xl },
  header: { alignItems: 'center', gap: space.lg },
  logo: { borderRadius: radius.sm, overflow: 'hidden' },
});
