// Karaoke pieces shared by the lyrics screen and the player's lyrics card.
import { memo, useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { LyricLine } from '../lib/lyrics';

/** A line, or a pause long enough for the "● ● ●" dots. */
export type Row = { kind: 'line'; t: number; end: number; text: string; words: string[] } | { kind: 'gap'; t: number; end: number };

const GAP = 4.5; // seconds of silence that earn dots

/** How long a line is actually sung: until the next one, but not longer than its words need. */
const singTime = (text: string, until: number) => Math.max(0.8, Math.min(until, 0.6 + text.length * 0.075));

export function buildRows(lines: LyricLine[], duration: number): Row[] {
  const rows: Row[] = [];
  if (lines.length && lines[0].t >= GAP) rows.push({ kind: 'gap', t: 0, end: lines[0].t });
  lines.forEach((l, k) => {
    const next = lines[k + 1]?.t ?? Math.max(l.t + 6, duration || 0);
    const text = l.text.trim();
    if (!text) {
      rows.push({ kind: 'gap', t: l.t, end: next }); // "♪" lines in the file
      return;
    }
    const end = l.t + singTime(text, next - l.t);
    rows.push({ kind: 'line', t: l.t, end, text, words: text.split(/\s+/) });
    if (next - end >= GAP && k < lines.length - 1) rows.push({ kind: 'gap', t: end + 0.4, end: next });
  });
  return rows;
}

/** The row being sung at `pos` (-1 before anything). */
export function rowAt(rows: Row[], pos: number) {
  let ans = -1;
  for (let k = 0; k < rows.length && rows[k].t <= pos + 0.2; k++) ans = k;
  return ans;
}

/** 0→1 through a row (how far the singing got). */
export const rowProgress = (r: Row, pos: number) => Math.min(1, Math.max(0, (pos - r.t) / Math.max(0.1, r.end - r.t)));

/** Words lit up to `progress` (0→1, by letters), the rest dimmed. Used in the player's card too. */
export function KaraokeText({ words, progress, glow, style, numberOfLines }: { words: string[]; progress: number; glow?: string; style?: object; numberOfLines?: number }) {
  const total = words.reduce((a, w) => a + w.length + 1, 0) || 1;
  let acc = 0;
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {words.map((w, k) => {
        const on = progress >= 1 || progress > acc / total;
        acc += w.length + 1;
        return (
          <Text
            key={k}
            style={
              on
                ? { color: '#fff', textShadowColor: glow ?? 'transparent', textShadowRadius: glow ? 14 : 0, textShadowOffset: { width: 0, height: 0 } }
                : { color: 'rgba(255,255,255,0.42)' }
            }
          >
            {w}
            {k < words.length - 1 ? ' ' : ''}
          </Text>
        );
      })}
    </Text>
  );
}

/** "● ● ●" during instrumental parts: each dot fills as the pause goes on, the group breathes. */
export const Dots = memo(function Dots({ state, progress, glow }: { state: 'past' | 'now' | 'next'; progress: number; glow: string }) {
  const now = state === 'now';
  const [breath] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!now) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breath, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [now, breath]);
  if (!now) return <View style={{ height: 14 }} />; // a small space unless it's playing
  return (
    <Animated.View style={[s.dots, { transform: [{ scale: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) }] }]}>
      {[0, 1, 2].map((d) => {
        const fill = Math.min(1, Math.max(0, progress * 3 - d));
        return <View key={d} style={[s.dot, { backgroundColor: fill > 0 ? glow : 'rgba(255,255,255,0.3)', opacity: 0.35 + fill * 0.65 }]} />;
      })}
    </Animated.View>
  );
});

const s = StyleSheet.create({
  dots: { flexDirection: 'row', gap: 10, marginVertical: 18, alignSelf: 'flex-start', transformOrigin: 'left center' },
  dot: { width: 14, height: 14, borderRadius: 7 },
});
