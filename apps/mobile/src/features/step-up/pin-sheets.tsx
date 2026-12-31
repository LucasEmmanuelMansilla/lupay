import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ApiError } from '../../api/api';
import { useApi } from '../../api/api-context';
import { createQueries } from '../../api/queries';
import { describeError } from '../../blocks/copy';
import { Card } from '../../ui/card';
import { Button, TextCommand } from '../../ui/command';
import { Hint } from '../../ui/notice';
import { Sheet } from '../../ui/sheet';
import { Text } from '../../ui/text';
import { TextField } from '../../ui/text-field';
import { space } from '../../ui/theme/tokens';
import { WindowGuard } from '../phone-guard/window-guard';

const PIN_LENGTH = 6;

type Problem = { readonly title: string; readonly help: string };

function PinField({
  name,
  value,
  onChange,
  onSubmit,
  isFirst = false,
}: {
  readonly name: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit?: () => void;
  readonly isFirst?: boolean;
}) {
  return (
    <TextField
      name={name}
      value={value}
      onChangeText={(text) => {
        onChange(text.replace(/[^0-9]/g, ''));
      }}
      autoComplete="off"
      autoFocus={isFirst}
      importantForAutofill="no"
      inputMode="numeric"
      secureTextEntry
      maxLength={PIN_LENGTH}
      enterKeyHint={onSubmit ? 'done' : 'next'}
      onSubmitEditing={onSubmit}
    />
  );
}

function ProblemHint({ problem }: { readonly problem: Problem | null }) {
  return problem ? (
    <View role="alert" aria-live="polite">
      <Hint title={problem.title}>{problem.help}</Hint>
    </View>
  ) : null;
}

/** Asks for the PIN to do one thing, which the button names. */
export function PinSheet({
  command,
  offersBiometrics,
  onSubmit,
  onForgotten,
  onClose,
}: {
  readonly command: string;
  readonly offersBiometrics: boolean;
  /** Answers with the code of what went wrong, when it can be solved here. */
  readonly onSubmit: (pin: string, usesBiometrics: boolean) => Promise<string | null>;
  readonly onForgotten: () => void;
  readonly onClose: () => void;
}) {
  const [pin, setPin] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isSending, setIsSending] = useState(false);

  async function submit(usesBiometrics: boolean) {
    if (isSending) {
      return;
    }
    if (pin.length < PIN_LENGTH) {
      setProblem({ title: 'Falta tu PIN', help: 'Son 6 números.' });
      return;
    }
    setProblem(null);
    setIsSending(true);
    const code = await onSubmit(pin, usesBiometrics);
    if (code) {
      setProblem(describeError(code, null));
      setPin('');
      setIsSending(false);
    }
  }
  const submitPin = () => {
    void submit(false);
  };
  return (
    <Sheet title="Ingresá tu PIN" onClose={onClose}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Card>
          <WindowGuard />
          <PinField name="PIN" value={pin} onChange={setPin} onSubmit={submitPin} isFirst />
          <ProblemHint problem={problem} />
          <View style={styles.commands}>
            <Button
              title={isSending ? 'Confirmando' : command}
              isBusy={isSending}
              onPress={submitPin}
            />
            {offersBiometrics && !isSending ? (
              <Button
                variant="tonal"
                title="Confirmar y activar huella o rostro"
                onPress={() => {
                  void submit(true);
                }}
              />
            ) : null}
          </View>
        </Card>
        <TextCommand title="Olvidé mi PIN" onPress={onForgotten} />
      </ScrollView>
    </Sheet>
  );
}

/** Creates the PIN or replaces it. It takes the password: an open session is not enough. */
export function NewPinSheet({
  command,
  onCreated,
  onClose,
}: {
  readonly command: string;
  readonly onCreated: () => void;
  readonly onClose: () => void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [repeated, setRepeated] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isSending, setIsSending] = useState(false);

  async function create() {
    if (isSending) {
      return;
    }
    if (password === '' || pin.length < PIN_LENGTH) {
      setProblem({ title: 'Faltan datos', help: 'Escribí tu contraseña y un PIN de 6 números.' });
      return;
    }
    if (pin !== repeated) {
      setProblem({ title: 'Los PIN no coinciden', help: 'Escribí el mismo las dos veces.' });
      return;
    }
    setProblem(null);
    setIsSending(true);
    try {
      await api.tell('PUT', '/v1/pin', { password, pin });
      queryClient.setQueryData(
        createQueries(api).me.queryKey,
        (me) => me && { ...me, hasPin: true },
      );
      onCreated();
    } catch (error) {
      setProblem(describeError(error instanceof ApiError ? error.code : '', null));
      setIsSending(false);
    }
  }
  const submit = () => {
    void create();
  };
  return (
    <Sheet title="Elegí tu PIN" onClose={onClose}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Card>
          <WindowGuard />
          <Text variant="detail" color="soft">
            Lo vas a usar para confirmar cada operación. No se lo digas a nadie, tampoco en el chat.
          </Text>
          <TextField
            name="Tu contraseña de LuPay"
            value={password}
            onChangeText={setPassword}
            autoCapitalize="none"
            autoComplete="current-password"
            autoCorrect={false}
            secureTextEntry
            maxLength={128}
            submitBehavior="submit"
          />
          <PinField name="PIN nuevo, de 6 números" value={pin} onChange={setPin} />
          <PinField
            name="Repetí el PIN"
            value={repeated}
            onChange={setRepeated}
            onSubmit={submit}
          />
          <ProblemHint problem={problem} />
          <Button title={isSending ? 'Guardando' : command} isBusy={isSending} onPress={submit} />
        </Card>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  commands: { gap: space.md },
});
