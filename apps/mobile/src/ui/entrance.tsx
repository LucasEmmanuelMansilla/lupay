import { useEffect, useState, type ReactNode } from 'react';
import { Animated } from 'react-native';
import { duration, space } from './theme/tokens';
import { useReducedMotion } from './accessibility-settings';

/** Something new appears: a short fade and a minimal shift upwards, once. */
export function Entrance({
  isNew = true,
  isStill = false,
  children,
}: {
  /** False for what was already there: it is drawn in its place. */
  readonly isNew?: boolean;
  /** Only the fade, for something inside a card that is being read. */
  readonly isStill?: boolean;
  readonly children: ReactNode;
}) {
  const isReduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(isNew ? 0 : 1));
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: duration.appear,
      easing: (t) => 1 - (1 - t) ** 3, // Fast at first, and it settles without bouncing.
      useNativeDriver: true,
    });
    animation.start();
    return () => {
      animation.stop();
    };
  }, [progress]);
  const shift = progress.interpolate({ inputRange: [0, 1], outputRange: [space.sm, 0] });
  return (
    <Animated.View
      style={{
        opacity: progress,
        transform: isReduced || isStill ? [] : [{ translateY: shift }],
      }}
    >
      {children}
    </Animated.View>
  );
}
