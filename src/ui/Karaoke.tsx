// Karaoke pieces shared by the lyrics screen and the player's lyrics card.
// The words fill up with a native animation (smooth, not driven by re-renders):
// each line has one 0→1 value that runs in real time while the line is sung.
import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TextStyle, View } from 'react-native';
import { engine } from '../audio/engine';
import { LyricLine } from '../lib/lyrics';

/** A line, or a pause long enough for the "● ● ●" dots. */
export type Row = { kind: 'line'; t: number; end: number; text: string; words: string[] } | { kind: 'gap'; t: number; end: number };
export type RowState = 'past' | 'now' | 'next';

const GAP = 4.5; // seconds of silence that earn dots
const SWITCH = 0.1; // a line becomes "the one" this much before its time
const LEAD = 0.08; // words light a hair early, like they're sung

/**
 * How long a line is actually sung. It always ends a bit before the next line starts,
 * so its last word is fully lit before the next line takes over.
 */
function singTime(text: string, gap: number) {
  const room = Math.max(0.4, gap - 0.3);
  return Math.min(room, Math.max(0.9, 0.45 + text.length * 0.07));
}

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
  for (let k = 0; k < rows.length && rows[k].t <= pos + SWITCH; k++) ans = k;
  return ans;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/**
 * One 0→1 value per row that follows the music: set from the song position, then animated
 * on the native thread until the row's end. Re-synced (without jumps) when `sync` changes.
 */
function useRowProgress(t: number, end: number, state: RowState, playing: boolean, sync: number) {
  const [p] = useState(() => new Animated.Value(state === 'past' ? 1 : 0));
  // Where the running animation is, computed (reading it back would mean stopping it = a hitch).
  const run = useRef<{ from: number; at: number; secs: number; anim: Animated.CompositeAnimation } | null>(null);

  const start = (from: number) => {
    run.current?.anim.stop();
    run.current = null;
    p.setValue(from);
    if (!playing || from >= 1) return;
    const secs = ((1 - from) * Math.max(0.1, end - t)) / (engine.fx.speed || 1);
    const anim = Animated.timing(p, { toValue: 1, duration: secs * 1000, easing: Easing.linear, useNativeDriver: true });
    run.current = { from, at: Date.now(), secs, anim };
    anim.start();
  };
  const target = () => clamp((engine.position + LEAD - t) / Math.max(0.1, end - t));

  // Line starts / stops being sung, or play/pause: (re)start from the music's position.
  useEffect(() => {
    if (state === 'now') {
      start(target());
      return () => {
        run.current?.anim.stop();
        run.current = null;
      };
    }
    run.current?.anim.stop();
    run.current = null;
    if (state === 'next') p.setValue(0);
    else Animated.timing(p, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [state, playing, t, end]); // eslint-disable-line react-hooks/exhaustive-deps

  // Twice a second: only touch the animation if it drifted from the music (seek, slow network…).
  useEffect(() => {
    if (state !== 'now' || !playing) return;
    const r = run.current;
    const want = target();
    const len = Math.max(0.1, end - t);
    const at = r ? Math.min(1, r.from + ((Date.now() - r.at) / 1000 / Math.max(0.001, r.secs)) * (1 - r.from)) : -1;
    if (!r ? want < 1 : Math.abs(at - want) * len > 0.25) start(want);
  }, [sync]); // eslint-disable-line react-hooks/exhaustive-deps
  return p;
}

type LineProps = {
  words: string[];
  t: number;
  end: number;
  state: RowState;
  playing: boolean;
  sync: number;
  glow: string;
  style: TextStyle;
};

/** A line whose words fill up one after another, softly, with a glow. */
export const KaraokeLine = memo(function KaraokeLine({ words, t, end, state, playing, sync, glow, style }: LineProps) {
  const p = useRowProgress(t, end, state, playing, sync);
  const total = words.reduce((a, w) => a + w.length + 1, 0) - 1 || 1;
  const size = style.fontSize ?? 28;
  let acc = 0;
  return (
    <View style={s.wrap}>
      {words.map((w, k) => {
        const a = acc / total;
        const b = Math.min(1, Math.max(a + 0.001, (acc + w.length) / total));
        acc += w.length + 1;
        const fill = p.interpolate({ inputRange: [a, b], outputRange: [0, 1], extrapolate: 'clamp' });
        return (
          <Animated.View
            key={k}
            style={{
              marginRight: k < words.length - 1 ? size * 0.27 : 0,
              transform: [{ translateY: p.interpolate({ inputRange: [a, b], outputRange: [0, -size * 0.06], extrapolate: 'clamp' }) }],
            }}
          >
            <Text style={[style, { color: 'rgba(255,255,255,0.36)' }]}>{w}</Text>
            <Animated.Text
              style={[
                style,
                s.lit,
                { opacity: fill, textShadowColor: state === 'now' ? glow : 'transparent', textShadowRadius: size * 0.45 },
              ]}
            >
              {w}
            </Animated.Text>
          </Animated.View>
        );
      })}
    </View>
  );
});

/** "● ● ●" during instrumental parts: the dots fill one by one, the group breathes. */
export const Dots = memo(function Dots({ t, end, state, playing, sync, glow, size = 14 }: { t: number; end: number; state: RowState; playing: boolean; sync: number; glow: string; size?: number }) {
  const now = state === 'now';
  const p = useRowProgress(t, end, state, playing, sync);
  const [breath] = useState(() => new Animated.Value(0));
  const show = useSmoothValue(now ? 1 : 0);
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
  return (
    <Animated.View
      style={{
        justifyContent: 'center',
        height: show.interpolate({ inputRange: [0, 1], outputRange: [size * 0.6, size * 2.8] }),
        opacity: show,
      }}
    >
    <Animated.View style={[s.dots, { gap: size * 0.7, transform: [{ scale: breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }) }] }]}>
      {[0, 1, 2].map((d) => (
        <View key={d} style={{ width: size, height: size }}>
          <View style={[s.dot, { width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.28)' }]} />
          <Animated.View
            style={[
              s.dot,
              {
                width: size,
                height: size,
                borderRadius: size / 2,
                backgroundColor: glow,
                opacity: p.interpolate({ inputRange: [d / 3, (d + 1) / 3], outputRange: [0, 1], extrapolate: 'clamp' }),
              },
            ]}
          />
        </View>
      ))}
    </Animated.View>
    </Animated.View>
  );
});

/** JS-driven smooth value (for height, which the native driver can't animate). */
function useSmoothValue(target: number) {
  const [v] = useState(() => new Animated.Value(target));
  useEffect(() => {
    Animated.timing(v, { toValue: target, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [target, v]);
  return v;
}

const s = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  lit: { position: 'absolute', left: 0, top: 0, color: '#fff', textShadowOffset: { width: 0, height: 0 } },
  dots: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', transformOrigin: 'left center' },
  dot: { position: 'absolute' },
});
