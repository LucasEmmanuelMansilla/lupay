import { describeError } from '../blocks/copy';
import { Button } from '../ui/command';
import { Notice } from '../ui/notice';
import type { Trouble } from './use-agent';

/** What went wrong with the last request, and the way out. */
export function TroubleNotice({
  trouble,
  onRetryShortcut,
  onReload,
  onStartAgain,
}: {
  readonly trouble: Trouble;
  readonly onRetryShortcut: () => void;
  readonly onReload: () => void;
  readonly onStartAgain: () => void;
}) {
  const { code, shortcut } = trouble;
  if (code === 'DISCONNECTED') {
    return (
      <Notice
        icon="alert"
        tone="warning"
        title="Se cortó la respuesta"
        command={<Button variant="tonal" title="Ver la conversación" onPress={onReload} />}
      >
        Lo que llegó quedó guardado.
      </Notice>
    );
  }
  const { title, help } = describeError(code, null);
  const command =
    code === 'CONVERSATION_FULL' ? (
      <Button title="Empezar una nueva" onPress={onStartAgain} />
    ) : shortcut ? (
      <Button variant="tonal" title="Pedir de nuevo" onPress={onRetryShortcut} />
    ) : null;
  return (
    <Notice icon="alert" tone="warning" title={title} command={command}>
      {help}
    </Notice>
  );
}
