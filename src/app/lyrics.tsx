// Full-screen lyrics: follow the song, tap a line to jump there.
import { useEffect, useRef } from 'react';
import { Overlays } from '../ui/Overlays';
import { ScrollView, ScrollViewInstance, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { engine } from '../audio/engine';
import { currentTrack, usePlayer } from '../audio/player';
import { currentLine } from '../lib/lyrics';
import { IconButton } from '../ui/common';
import { useCoverColor } from '../ui/coverColor';
import { useLyrics } from '../ui/Lyrics';
import { PressableScale } from '../ui/motion';
import { C, colorsFor, mix, themed } from '../ui/theme';
import { coverSeed } from '../ui/Cover';
import { useTicker } from '../ui/useTicker';

export default function LyricsScreen() {
  usePlayer();
  useTicker(engine.playing, 250);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const t = currentTrack();
  const color = useCoverColor(t);
  const { lyrics } = useLyrics(t);
  const scroll = useRef<ScrollViewInstance>(null);
  const ys = useRef<number[]>([]);
  const lines = lyrics?.synced;
  const i = lines ? currentLine(lines, engine.position) : -1;

  useEffect(() => {
    if (i < 0 || ys.current[i] === undefined) return;
    scroll.current?.scrollTo({ y: Math.max(0, ys.current[i] - height * 0.3), animated: true });
  }, [i, height]);

  const bg = mix(color ?? (t ? colorsFor(coverSeed(t))[0] : C.bg), '#000000', 0.3);
  return (
    <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top + 6 }}>
      <View style={s.top}>
        <IconButton icon="chevron-down" size={30} onPress={() => router.back()} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={s.song} numberOfLines={1}>
            {t?.title}
          </Text>
          <Text style={s.artist} numberOfLines={1}>
            {t?.artist}
          </Text>
        </View>
        <View style={{ width: 30 }} />
      </View>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 24, paddingBottom: height * 0.5 }}>
        {lines?.length
          ? lines.map((l, k) => (
              <PressableScale
                key={k}
                scaleTo={0.97}
                onLayout={(e) => (ys.current[k] = e.nativeEvent.layout.y)}
                onPress={() => engine.seek(l.t)}
              >
                <Text style={[s.line, { opacity: k === i ? 1 : k < i ? 0.45 : 0.6 }]}>{l.text || '♪'}</Text>
              </PressableScale>
            ))
          : <Text style={s.line}>{lyrics?.plain ?? ''}</Text>}
        <Text style={s.credit}>Paroles : LRCLIB</Text>
      </ScrollView>
      <Overlays />
    </View>
  );
}

const s = themed(() => ({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 6 },
  song: { color: C.text, fontWeight: '800', fontSize: 15 },
  artist: { color: C.text, opacity: 0.7, fontSize: 13 },
  line: { color: C.text, fontSize: 27, fontWeight: '800', lineHeight: 36, marginBottom: 14 },
  credit: { color: C.text, opacity: 0.5, fontSize: 12, marginTop: 30 },
}));
