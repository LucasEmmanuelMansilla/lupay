import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Button } from '../../ui/command';
import { Notice } from '../../ui/notice';
import { listUnknownServices } from './native-guard';

const MAX_NAME = 40;

/** The app chose its own name: it can be anything, also something that imitates a message of ours. */
export function cleanName(name: string): string {
  const visible = name.replace(/[\p{C}\p{Z}]+/gu, ' ').trim();
  const short = Array.from(visible).slice(0, MAX_NAME).join('');
  return short === '' ? 'Una app sin nombre' : `«${short}»`;
}

/**
 * Warns about apps that can read the screen and touch for the person, as banking trojans do. It never
 * blocks: whoever needs one of them has to be able to use LuPay.
 */
export function AccessibilityWarning() {
  const [names, setNames] = useState<readonly string[]>([]);
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const check = () => {
      setNames(listUnknownServices());
    };
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        check(); // They may come back from the settings.
      }
    });
    return () => {
      subscription.remove();
    };
  }, []);

  const pending = names.filter((name) => !accepted.has(name));
  const [first] = pending;
  if (first === undefined) {
    return null;
  }
  return (
    <Notice
      icon="alert"
      tone="warning"
      title={`${cleanName(first)} puede ver y tocar tu pantalla`}
      command={
        <Button
          variant="tonal"
          title="La activé yo"
          onPress={() => {
            setAccepted(new Set([...accepted, first]));
          }}
        />
      }
    >
      Tiene permiso de accesibilidad. Si no la conocés, sacale el permiso en los ajustes del
      teléfono antes de usar LuPay.
    </Notice>
  );
}
