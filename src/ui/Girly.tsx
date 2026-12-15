// The "girly" effects, each with its own switch in Personnaliser:
// hearts flying up on a like, sparkles, falling petals, a breathing halo around the cover,
// a little dancing wave, and a softly moving cover-colored background in the player.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { getLibrary, useLibrary } from '../lib/library';
import { C, withAlpha } from './theme';

export type GirlyFx = {
  hearts?: boolean;
  sparkles?: boolean;
  petals?: boolean;
  halo?: boolean;
  wave?: boolean;
  aurora?: boolean;
  font?: 'classic' | 'cute' | 'chalk' | 'script';
};

export const DEFAULT_GIRLY: Required<GirlyFx> = { hearts: true, sparkles: false, petals: false, halo: true, wave: false, aurora: true, font: 'classic' };

export const FX_LIST: { key: keyof Omit<GirlyFx, 'font'>; label: string; sub: string; emoji: string }[] = [
  { key: 'hearts', label: 'Cœurs qui s’envolent', sub: 'quand tu likes un son', emoji: '💗' },
  { key: 'halo', label: 'Halo qui respire', sub: 'autour de la pochette pendant la lecture', emoji: '🌸' },
  { key: 'aurora', label: 'Fond animé', sub: 'la couleur de la pochette ondule derrière le lecteur', emoji: '🌈' },
  { key: 'sparkles', label: 'Paillettes', sub: 'des petites étoiles qui scintillent dans le lecteur', emoji: '✨' },
  { key: 'petals', label: 'Pétales qui tombent', sub: 'dans le lecteur', emoji: '🌷' },
  { key: 'wave', label: 'Onde qui danse', sub: 'sous la pochette, au rythme de la lecture', emoji: '〰️' },
];

export const FONTS: { key: NonNullable<GirlyFx['font']>; label: string; family?: string }[] = [
  { key: 'classic', label: 'Classique' },
  { key: 'cute', label: 'Mignonne', family: 'Noteworthy-Bold' },
  { key: 'chalk', label: 'Craie', family: 'ChalkboardSE-Bold' },
  { key: 'script', label: 'Attachée', family: 'SnellRoundhand-Bold' },
];

export const girly = (): Required<GirlyFx> => ({ ...DEFAULT_GIRLY, ...(getLibrary().theme?.fx ?? {}) });
export function useGirly(): Required<GirlyFx> {
  const lib = useLibrary();
  return { ...DEFAULT_GIRLY, ...(lib.theme?.fx ?? {}) };
}
/** Font for big titles (player, screen headers). */
export const titleFont = (fx: GirlyFx = girly()) => FONTS.find((f) => f.key === fx.font)?.family;

// ---------- hearts burst (global) ----------
let bursts: { id: number; x: number; y: number }[] = [];
const burstListeners = new Set<() => void>();
let burstId = 0;

/** Hearts fly up from (x, y) (screen coordinates; defaults to the middle of the screen). */
export function burstHearts(x?: number, y?: number) {
  if (!girly().hearts) return;
  const id = ++burstId;
  bursts = [...bursts, { id, x: x ?? -1, y: y ?? -1 }];
  burstListeners.forEach((l) => l());
  setTimeout(() => {
    bursts = bursts.filter((b) => b.id !== id);
    burstListeners.forEach((l) => l());
  }, 1800);
}

export function HeartsLayer() {
  const list = useSyncExternalStore(
    (cb) => (burstListeners.add(cb), () => void burstListeners.delete(cb)),
    () => bursts
  );
  const { width, height } = useWindowDimensions();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {list.map((b) => (
        <Burst key={b.id} x={b.x < 0 ? width / 2 : b.x} y={b.y < 0 ? height * 0.6 : b.y} />
      ))}
    </View>
  );
}

const HEARTS = ['💗', '💖', '💕', '🩷', '💘', '❤️'];
function Burst({ x, y }: { x: number; y: number }) {
  const [items] = useState(() =>
    Array.from({ length: 9 }, (_, i) => ({
      v: new Animated.Value(0),
      dx: (Math.random() - 0.5) * 160,
      up: 120 + Math.random() * 160,
      size: 16 + Math.random() * 16,
      rot: (Math.random() - 0.5) * 50,
      delay: i * 40,
      e: HEARTS[i % HEARTS.length],
    }))
  );
  useEffect(() => {
    items.forEach((h) =>
      Animated.timing(h.v, { toValue: 1, duration: 1300, delay: h.delay, easing: Easing.out(Easing.quad), useNativeDriver: true }).start()
    );
  }, [items]);
  return (
    <>
      {items.map((h, i) => (
        <Animated.Text
          key={i}
          style={{
            position: 'absolute',
            left: x - h.size / 2,
            top: y - h.size / 2,
            fontSize: h.size,
            opacity: h.v.interpolate({ inputRange: [0, 0.15, 0.7, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateX: h.v.interpolate({ inputRange: [0, 1], outputRange: [0, h.dx] }) },
              { translateY: h.v.interpolate({ inputRange: [0, 1], outputRange: [0, -h.up] }) },
              { scale: h.v.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.3, 1.15, 0.8] }) },
              { rotate: h.v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${h.rot}deg`] }) },
            ],
          }}
        >
          {h.e}
        </Animated.Text>
      ))}
    </>
  );
}

// ---------- ambient layers (player) ----------
function useLoop(duration: number, delay = 0) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration, delay, easing: Easing.linear, useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [v, duration, delay]);
  return v;
}

function Petal({ w, h, i }: { w: number; h: number; i: number }) {
  const [p] = useState(() => ({ x: Math.random() * w, dur: 7000 + Math.random() * 6000, delay: i * 900, size: 12 + Math.random() * 10, sway: 20 + Math.random() * 40 }));
  const v = useLoop(p.dur, p.delay);
  return (
    <Animated.Text
      style={{
        position: 'absolute',
        left: p.x,
        top: -30,
        fontSize: p.size,
        opacity: 0.85,
        transform: [
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, h + 60] }) },
          { translateX: v.interpolate({ inputRange: [0, 0.25, 0.5, 0.75, 1], outputRange: [0, p.sway, 0, -p.sway, 0] }) },
          { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) },
        ],
      }}
    >
      🌸
    </Animated.Text>
  );
}

function Sparkle({ w, h, i }: { w: number; h: number; i: number }) {
  const [p] = useState(() => ({ x: Math.random() * w, y: Math.random() * h * 0.8, dur: 1800 + Math.random() * 2200, delay: i * 260, size: 8 + Math.random() * 10 }));
  const v = useLoop(p.dur, p.delay);
  return (
    <Animated.Text
      style={{
        position: 'absolute',
        left: p.x,
        top: p.y,
        fontSize: p.size,
        color: '#fff',
        opacity: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.4, 1.1, 0.4] }) }],
      }}
    >
      ✦
    </Animated.Text>
  );
}

/** Petals + sparkles over the player (the ones she switched on). */
export function AmbientLayer({ fx }: { fx: Required<GirlyFx> }) {
  const { width, height } = useWindowDimensions();
  if (!fx.petals && !fx.sparkles) return null;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {fx.sparkles && Array.from({ length: 14 }, (_, i) => <Sparkle key={`s${i}`} w={width} h={height} i={i} />)}
      {fx.petals && Array.from({ length: 9 }, (_, i) => <Petal key={`p${i}`} w={width} h={height} i={i} />)}
    </View>
  );
}

/** Soft glow that breathes behind the cover while the music plays. */
export function Halo({ size, color, playing }: { size: number; color: string; playing: boolean }) {
  const v = useLoop(3200);
  const big = size * 1.12;
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: big,
        height: big,
        borderRadius: size * 0.2,
        backgroundColor: withAlpha(color, 0.45),
        shadowColor: color,
        shadowOpacity: 0.9,
        shadowRadius: 40,
        shadowOffset: { width: 0, height: 0 },
        opacity: playing ? v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.35, 0.8, 0.35] }) : 0.2,
        transform: [{ scale: playing ? v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.97, 1.05, 0.97] }) : 0.95 }],
      }}
    />
  );
}

/** Little bars dancing under the cover. */
export function Wave({ playing, color = C.accent, width = 120 }: { playing: boolean; color?: string; width?: number }) {
  const n = 13;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 4, height: 26, width, alignSelf: 'center' }}>
      {Array.from({ length: n }, (_, i) => (
        <Bar key={i} i={i} playing={playing} color={color} />
      ))}
    </View>
  );
}
function Bar({ i, playing, color }: { i: number; playing: boolean; color: string }) {
  const v = useLoop(500 + ((i * 137) % 400));
  return (
    <Animated.View
      style={{
        width: 4,
        height: 26,
        borderRadius: 2,
        backgroundColor: color,
        opacity: 0.85,
        transform: [{ scaleY: playing ? v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.2, 1, 0.2] }) : 0.15 }],
      }}
    />
  );
}

/** Two big blobs of the cover color drifting slowly behind the player. */
export function Aurora({ color }: { color: string }) {
  const { width, height } = useWindowDimensions();
  const a = useLoop(14000);
  const b = useLoop(19000, 1500);
  // Nested circles, more and more opaque towards the middle: a soft glow without a blur library.
  const blob = (v: Animated.Value, size: number, x: number, y: number, dx: number, dy: number, alpha: number) => (
    <Animated.View
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: size,
        height: size,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [
          { translateX: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, dx, 0] }) },
          { translateY: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, dy, 0] }) },
          { scale: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.25, 1] }) },
        ],
      }}
    >
      {[1, 0.82, 0.64, 0.46, 0.3].map((k) => (
        <View key={k} style={{ position: 'absolute', width: size * k, height: size * k, borderRadius: (size * k) / 2, backgroundColor: withAlpha(color, alpha * 0.32) }} />
      ))}
    </Animated.View>
  );
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
      {blob(a, width * 1.1, -width * 0.4, -height * 0.1, width * 0.35, height * 0.12, 0.35)}
      {blob(b, width * 0.9, width * 0.35, height * 0.3, -width * 0.3, -height * 0.15, 0.25)}
    </View>
  );
}

export function FxEmoji({ e }: { e: string }) {
  return <Text style={{ fontSize: 20, width: 28, textAlign: 'center' }}>{e}</Text>;
}
