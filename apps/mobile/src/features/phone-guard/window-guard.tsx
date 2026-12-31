import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Hint } from '../../ui/notice';
import { NativeWindowGuard } from './native-guard';

/**
 * Goes inside what must not be seen nor touched by another app. While it is there, its window does not
 * appear in captures and ignores the touches that arrive through something drawn on top.
 */
export function WindowGuard() {
  const [isCovered, setIsCovered] = useState(false);
  if (!NativeWindowGuard) {
    return null;
  }
  return (
    <>
      <NativeWindowGuard
        style={styles.guard}
        onCoveredChange={({ nativeEvent }) => {
          setIsCovered(nativeEvent.isCovered);
        }}
      />
      {isCovered ? (
        <View role="alert" aria-live="polite">
          <Hint title="Otra app está tapando LuPay">
            Por seguridad no tomamos tus toques. Cerrá esa app o su burbuja y probá de nuevo.
          </Hint>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // Out of the flow, so that it does not add the space between two elements.
  guard: { position: 'absolute', width: 1, height: 1 },
});
