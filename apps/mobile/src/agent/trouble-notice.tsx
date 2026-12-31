import { describeError } from '../blocks/copy';
import { Button } from '../ui/command';
import { Notice } from '../ui/notice';
import { useAnnouncement } from '../ui/use-announcement';
import type { Trouble } from './use-agent';

const DISCONNECTED = { title: 'Se cortó la respuesta', help: 'Lo que llegó quedó guardado.' };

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
  const { title, help } = code === 'DISCONNECTED' ? DISCONNECTED : describeError(code, null);
  useAnnouncement(`${title}. ${help}`);
  const command =
    code === 'DISCONNECTED' ? (
      <Button variant="tonal" title="Ver la conversación" onPress={onReload} />
    ) : code === 'CONVERSATION_FULL' ? (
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
