import type { BlockAction } from '@lupay/contracts';
import { TextCommand } from '../ui/command';
import { useBlockEnvironment } from './environment';

/** Asks for something without the agent. The answer stays in the conversation. */
export function ActionCommand({
  title,
  action,
}: {
  readonly title: string;
  readonly action: BlockAction;
}) {
  const { onAction } = useBlockEnvironment();
  return (
    <TextCommand
      title={title}
      onPress={() => {
        onAction(action);
      }}
    />
  );
}
