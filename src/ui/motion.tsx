// Small animation building blocks (React Native Animated, run on the native thread):
// - PressableScale: things shrink a little under the finger and spring back
// - FadeIn: content slides up + fades in when it appears (staggered in lists)
// - Pop: a quick bounce when something changes (like a heart being liked)
import { ReactNode, useEffect, useState } from 'react';
import { Animated, Easing, Pressable, PressableProps, StyleProp, ViewStyle } from 'react-native';

const APressable = Animated.createAnimatedComponent(Pressable);

type ScaleProps = Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle>; scaleTo?: number; children?: ReactNode };

export function PressableScale({ style, scaleTo = 0.96, onPressIn, onPressOut, children, ...rest }: ScaleProps) {
  const [scale] = useState(() => new Animated.Value(1));
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: v === 1 ? 6 : 0 }).start();
  return (
    <APressable
      {...rest}
      onPressIn={(e) => (to(scaleTo), onPressIn?.(e))}
      onPressOut={(e) => (to(1), onPressOut?.(e))}
      style={[style, { transform: [{ scale }] }]}
    >
      {children}
    </APressable>
  );
}

/** Fades + slides its content in when it mounts. `index` staggers list items (capped so long lists stay snappy). */
export function FadeIn({ children, index = 0, delay = 0, from = 14, style }: { children: ReactNode; index?: number; delay?: number; from?: number; style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(v, {
      toValue: 1,
      // Only the first screenful is staggered; rows mounted while scrolling appear at once.
      delay: delay + (index < 12 ? index * 35 : 0),
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [v, index, delay]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** Bounces its content each time `trigger` changes (not on first render). */
export function Pop({ trigger, children }: { trigger: unknown; children: ReactNode }) {
  const [v] = useState(() => new Animated.Value(1));
  const [first, setFirst] = useState(trigger);
  useEffect(() => {
    if (trigger === first) return;
    setFirst(trigger);
    v.setValue(0.6);
    Animated.spring(v, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 18 }).start();
  }, [trigger, first, v]);
  return <Animated.View style={{ transform: [{ scale: v }] }}>{children}</Animated.View>;
}

/** Animated value that smoothly follows `target` (e.g. the cover growing when music plays). */
export function useSmooth(target: number, duration = 280) {
  const [v] = useState(() => new Animated.Value(target));
  useEffect(() => {
    Animated.timing(v, { toValue: target, duration, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [target, duration, v]);
  return v;
}
