import { useEffect, useState, type ReactNode } from 'react';
import { Animated } from 'react-native';
import { duration, space } from './theme/tokens';
import { useReducedMotion } from './accessibility-settings';

/** Something new appears: a short fade and a minimal shift upwards, once. */
export function Entrance({ children }: { readonly children: ReactNode }) {
  const isReduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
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
      style={{ opacity: progress, transform: isReduced ? [] : [{ translateY: shift }] }}
    >
      {children}
    </Animated.View>
  );
}
