// Pinned playlists: big cards on top of the Bibliothèque, each with its own animated frame.
import { useEffect, useState } from 'react';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Collection, LibraryState, resolveCollection } from '../lib/library';
import { CollectionCover } from './Cover';
import { PressableScale } from './motion';
import { openPlaylistMenu } from './Sheets';
import { C, hexToHsl, hsl, withAlpha } from './theme';

export type FrameEffect = 'none' | 'glow' | 'sparkles' | 'hearts' | 'rainbow';
export const FRAME_EFFECTS: { key: FrameEffect; label: string; emoji: string }[] = [
  { key: 'glow', label: 'Lueur', emoji: '🌟' },
  { key: 'sparkles', label: 'Paillettes', emoji: '✨' },
  { key: 'hearts', label: 'Cœurs', emoji: '💗' },
  { key: 'rainbow', label: 'Arc-en-ciel', emoji: '🌈' },
  { key: 'none', label: 'Aucun', emoji: '◻️' },
];
export const FRAME_COLORS = ['#ff4fb8', '#f9a8d4', '#c4b5fd', '#a78bfa', '#60a5fa', '#6ee7b7', '#facc15', '#ffb38a', '#ff5470', '#ffffff'];

const SIZE = 132;

export function PinnedRow({ lib }: { lib: LibraryState }) {
  const pinned = lib.playlists.filter((p) => p.pin).sort((a, b) => (a.pin!.at ?? 0) - (b.pin!.at ?? 0));
  if (!pinned.length) return null;
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={st.head}>📌 Épinglées</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 16, paddingHorizontal: 4, paddingVertical: 10 }}>
        {pinned.map((p) => {
          const col = resolveCollection(lib, 'pl:' + p.id)!;
          return <PinnedCard key={p.id} col={col} lib={lib} effect={p.pin!.effect ?? 'glow'} color={p.pin!.color ?? C.accent} />;
        })}
      </ScrollView>
    </View>
  );
}

function useLoop(duration: number, native = true) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: native }));
    a.start();
    return () => a.stop();
  }, [v, duration, native]);
  return v;
}

function PinnedCard({ col, lib, effect, color }: { col: Collection; lib: LibraryState; effect: FrameEffect; color: string }) {
  return (
    <PressableScale style={{ width: SIZE }} onPress={() => router.push(`/collection/${encodeURIComponent(col.id)}`)} onLongPress={() => openPlaylistMenu(col.id.slice(3))}>
      <Frame effect={effect} color={color}>
        <CollectionCover col={col} lib={lib} size={SIZE} radius={14} />
      </Frame>
      <Text style={st.title} numberOfLines={1}>
        {col.title}
      </Text>
      <Text style={st.sub}>{col.trackIds.length} titres</Text>
    </PressableScale>
  );
}

/** The animated frame around a pinned cover (also used as a preview in the playlist menu). */
export function Frame({ effect, color, children, size = SIZE }: { effect: FrameEffect; color: string; children: React.ReactNode; size?: number }) {
  const pulse = useLoop(2400);
  const hue = useLoop(6000, false);
  const glowOpacity = pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.35, 0.95, 0.35] });
  const h0 = hexToHsl(color)[0];
  const rainbow = hue.interpolate({
    inputRange: [0, 0.25, 0.5, 0.75, 1],
    outputRange: [0, 90, 180, 270, 360].map((d) => hsl((h0 + d) % 360, 0.9, 0.7)),
  });
  return (
    <View style={{ width: size, height: size }}>
      {effect !== 'none' && (
        <Animated.View
          pointerEvents="none"
          style={[
            st.ring,
            {
              borderColor: effect === 'rainbow' ? (rainbow as unknown as string) : color,
              shadowColor: color,
              opacity: effect === 'rainbow' ? 1 : glowOpacity,
            },
          ]}
        />
      )}
      {effect === 'glow' && <Animated.View pointerEvents="none" style={[st.glow, { backgroundColor: withAlpha(color, 0.35), opacity: glowOpacity }]} />}
      {children}
      {effect === 'sparkles' && <Floaters chars={['✦', '✧', '✦', '✧']} color="#fff" size={size} />}
      {effect === 'hearts' && <Floaters chars={['💗', '💕', '💖']} size={size} />}
    </View>
  );
}

function Floaters({ chars, color, size }: { chars: string[]; color?: string; size: number }) {
  const spots = [
    [-6, -8],
    [size - 14, -10],
    [size - 10, size - 22],
    [-8, size - 26],
  ];
  return (
    <>
      {chars.map((c, i) => (
        <Floater key={i} char={c} color={color} x={spots[i % 4][0]} y={spots[i % 4][1]} delay={i * 500} />
      ))}
    </>
  );
}
function Floater({ char, color, x, y, delay }: { char: string; color?: string; x: number; y: number; delay: number }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const a = Animated.loop(Animated.sequence([Animated.delay(delay), Animated.timing(v, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }), Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true })]));
    a.start();
    return () => a.stop();
  }, [v, delay]);
  return (
    <Animated.Text
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x,
        top: y,
        fontSize: 16,
        color,
        opacity: v.interpolate({ inputRange: [0, 0.3, 0.7, 1], outputRange: [0, 1, 1, 0] }),
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [4, -10] }) }, { scale: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.6, 1.15, 0.8] }) }],
      }}
    >
      {char}
    </Animated.Text>
  );
}

const st = StyleSheet.create({
  head: { color: '#fff', fontSize: 17, fontWeight: '800', marginTop: 4 },
  title: { color: '#f5f6f8', fontSize: 14, fontWeight: '700', marginTop: 8 },
  sub: { color: '#a7abb6', fontSize: 12, marginTop: 1 },
  ring: { position: 'absolute', left: -5, top: -5, right: -5, bottom: -5, borderRadius: 18, borderWidth: 2.5, shadowOpacity: 0.9, shadowRadius: 12, shadowOffset: { width: 0, height: 0 } },
  glow: { position: 'absolute', left: -10, top: -10, right: -10, bottom: -10, borderRadius: 22 },
});
