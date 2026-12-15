// Full-screen lyrics, karaoke style: the line being sung lights up word by word,
// the others fade with distance, pauses show breathing dots. Tap a line to jump there.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, ScrollViewInstance, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Overlays } from '../ui/Overlays';
import { engine } from '../audio/engine';
import { currentTrack, togglePlay, usePlayer } from '../audio/player';
import { buildRows, Dots, KaraokeLine, Row, RowState, rowAt } from '../ui/Karaoke';
import { artUri } from '../lib/importer';
import { syncedFor } from '../lib/lyrics';
import { IconButton } from '../ui/common';
import { useCoverColor } from '../ui/coverColor';
import { useLyrics } from '../ui/Lyrics';
import { PressableScale, useSmooth } from '../ui/motion';
import { titleFont, useGirly } from '../ui/Girly';
import { LinearGradient } from 'expo-linear-gradient';
import { C, colorsFor, fmtTime, mix, themed, withAlpha } from '../ui/theme';
import { coverSeed } from '../ui/Cover';
import { useTicker } from '../ui/useTicker';

export default function LyricsScreen() {
  usePlayer();
  const playing = engine.playing;
  useTicker(playing, 250); // the words animate on their own; this only follows lines
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const fx = useGirly();
  const t = currentTrack();
  const color = useCoverColor(t) ?? (t ? colorsFor(coverSeed(t))[0] : C.accent);
  const { lyrics, loading } = useLyrics(t);
  const scroll = useRef<ScrollViewInstance>(null);
  const ys = useRef<number[]>([]);
  const [manual, setManual] = useState(0); // she scrolled by hand: stop following for a moment
  const realDur = Math.round(engine.duration || t?.duration || 0);
  const synced = useMemo(() => syncedFor(lyrics, realDur), [lyrics, realDur]);
  const offSync = !!lyrics?.synced?.length && !synced; // timed on another version (clip with an intro…)
  const rows = useMemo(() => (synced ? buildRows(synced, t?.duration ?? 0) : []), [synced, t?.duration]);
  const pos = engine.position;
  const i = rowAt(rows, pos);
  const following = Date.now() >= manual;

  useEffect(() => {
    if (i < 0 || ys.current[i] === undefined || !following) return;
    scroll.current?.scrollTo({ y: Math.max(0, ys.current[i] - height * 0.28), animated: true });
  }, [i, height, following]);

  const font = titleFont(fx);
  const glow = mix(color, '#ffffff', 0.55);
  const dur = engine.duration || t?.duration || 0;

  return (
    <View style={{ flex: 1, backgroundColor: mix(color, '#000000', 0.72) }}>
      {t && <Image source={{ uri: artUri(t) }} style={[StyleSheet.absoluteFill, { opacity: 0.35 }]} blurRadius={80} contentFit="cover" />}
      <LinearGradient
        colors={[withAlpha(mix(color, '#000000', 0.35), 0.75), withAlpha(mix(color, '#000000', 0.7), 0.85), withAlpha(mix(color, '#000000', 0.85), 0.95)]}
        style={StyleSheet.absoluteFill}
      />
      <Glow color={glow} playing={playing} />

      <View style={[s.top, { paddingTop: insets.top + 6 }]}>
        <IconButton icon="chevron-down" size={30} color="#fff" onPress={() => router.back()} />
        {t && <Image source={{ uri: artUri(t) }} style={s.thumb} contentFit="cover" />}
        <View style={{ flex: 1 }}>
          <Text style={[s.song, font ? { fontFamily: font } : null]} numberOfLines={1}>
            {t?.title}
          </Text>
          <Text style={s.artist} numberOfLines={1}>
            {t?.artist}
          </Text>
        </View>
      </View>

      <ScrollView
        ref={scroll}
        contentContainerStyle={{ paddingHorizontal: 26, paddingTop: height * 0.12, paddingBottom: height * 0.55 }}
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => setManual(Date.now() + 60000)}
        onScrollEndDrag={() => setManual(Date.now() + 3500)}
        onMomentumScrollEnd={() => setManual(Date.now() + 3500)}
      >
        {rows.length ? (
          rows.map((r, k) => {
            const state = k === i ? 'now' : k < i ? 'past' : 'next';
            const sync = k === i ? Math.floor(pos * 2) : 0; // re-align with the music twice a second
            return (
              <View key={k} onLayout={(e) => (ys.current[k] = e.nativeEvent.layout.y)}>
                {r.kind === 'gap' ? (
                  <Dots t={r.t} end={r.end} state={state} playing={playing} sync={sync} glow={glow} />
                ) : (
                  <Line
                    row={r}
                    state={state}
                    distance={Math.abs(k - i)}
                    playing={playing}
                    sync={sync}
                    glow={glow}
                    font={font}
                    onPress={() => {
                      setManual(0);
                      engine.seek(r.t);
                    }}
                  />
                )}
              </View>
            );
          })
        ) : (
          <View>
            {offSync && <Text style={s.note}>Paroles non synchronisées : cette version (clip, live…) n’a pas la même durée que l’originale.</Text>}
            <Text style={[s.plain, font ? { fontFamily: font } : null]}>
              {loading ? '' : lyrics?.plain ?? (lyrics?.synced?.map((x) => x.text).join('\n') || 'Paroles introuvables pour ce son.')}
            </Text>
          </View>
        )}
        <Text style={s.credit}>Paroles : LRCLIB</Text>
      </ScrollView>

      {!following && i >= 0 && (
        <PressableScale style={[s.back, { bottom: insets.bottom + 100 }]} onPress={() => setManual(0)}>
          <Ionicons name="locate" size={16} color="#fff" />
          <Text style={s.backText}>Revenir au son</Text>
        </PressableScale>
      )}

      <View style={[s.bottom, { paddingBottom: insets.bottom + 14 }]}>
        <View style={s.bar}>
          <View style={[s.fill, { width: `${dur ? Math.min(100, (pos / dur) * 100) : 0}%`, backgroundColor: glow }]} />
        </View>
        <View style={s.controls}>
          <Text style={s.time}>{fmtTime(pos)}</Text>
          <PressableScale style={s.play} onPress={togglePlay}>
            <Ionicons name={playing ? 'pause' : 'play'} size={26} color="#111" style={{ marginLeft: playing ? 0 : 3 }} />
          </PressableScale>
          <Text style={[s.time, { textAlign: 'right' }]}>{fmtTime(dur)}</Text>
        </View>
      </View>
      <Overlays />
    </View>
  );
}

/** A soft light that slowly drifts behind the words (a gradient: no visible rings). */
function Glow({ color, playing }: { color: string; playing: boolean }) {
  const { width, height } = useWindowDimensions();
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 7000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 7000, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    if (playing) loop.start();
    return () => loop.stop();
  }, [playing, v]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: -width * 0.3,
        top: height * 0.12,
        width: width * 1.6,
        height: height * 0.5,
        opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.6] }),
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, height * 0.08] }) }],
      }}
    >
      <LinearGradient colors={['transparent', withAlpha(color, 0.28), 'transparent']} style={{ flex: 1 }} />
    </Animated.View>
  );
}

type LineProps = { row: Extract<Row, { kind: 'line' }>; state: RowState; distance: number; playing: boolean; sync: number; glow: string; font?: string; onPress: () => void };

/** One line: grows softly when sung, its words fill one by one, the others fade with distance. */
const Line = memo(function Line({ row, state, distance, playing, sync, glow, font, onPress }: LineProps) {
  const now = state === 'now';
  const grow = useSmooth(now ? 1 : 0, 500);
  const fade = useSmooth(now ? 1 : Math.max(0.25, (state === 'past' ? 0.45 : 0.7) - distance * 0.09), 500);
  return (
    <PressableScale scaleTo={0.97} onPress={onPress}>
      <Animated.View
        style={{
          opacity: fade,
          marginVertical: 10,
          transformOrigin: 'left center',
          transform: [
            { scale: grow.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
            { translateX: grow.interpolate({ inputRange: [0, 1], outputRange: [0, 4] }) },
          ],
        }}
      >
        <KaraokeLine words={row.words} t={row.t} end={row.end} state={state} playing={playing} sync={sync} glow={glow} style={font ? { ...s.line, fontFamily: font } : s.line} />
      </Animated.View>
    </PressableScale>
  );
});

const s = themed(() => ({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 8 },
  thumb: { width: 42, height: 42, borderRadius: 8 },
  song: { color: '#fff', fontWeight: '800', fontSize: 16 },
  artist: { color: 'rgba(255,255,255,0.7)', fontSize: 13, marginTop: 1 },
  line: { fontSize: 31, fontWeight: '800', lineHeight: 40, letterSpacing: -0.4 },
  note: { color: 'rgba(255,255,255,0.6)', fontSize: 13, marginBottom: 14, lineHeight: 18 },
  plain: { color: '#fff', fontSize: 22, fontWeight: '700', lineHeight: 32 },
  credit: { color: 'rgba(255,255,255,0.45)', fontSize: 12, marginTop: 34 },
  back: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20 },
  backText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  bottom: { paddingHorizontal: 22, paddingTop: 10 },
  bar: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  time: { color: 'rgba(255,255,255,0.75)', fontSize: 12, width: 50, fontVariant: ['tabular-nums'] },
  play: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
}));
