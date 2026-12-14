// Bar above the tabs showing the current song; tap opens the full player.
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { engine } from '../audio/engine';
import { currentTrack, togglePlay, usePlayer } from '../audio/player';
import { toggleLike, useLibrary } from '../lib/library';
import { TrackCover } from './Cover';
import { C } from './theme';
import { useTicker } from './useTicker';

export function MiniPlayer() {
  usePlayer();
  useTicker(engine.playing);
  const lib = useLibrary();
  const t = currentTrack();
  if (!t) return null;
  const liked = lib.liked.includes(t.id);
  const progress = engine.duration ? engine.position / engine.duration : 0;
  const fxOn = engine.fx.speed !== 1 || engine.fx.mix > 0 || engine.fx.pitch !== 0;
  return (
    <Pressable style={s.wrap} onPress={() => router.push('/player')}>
      <View style={s.inner}>
        <TrackCover track={t} size={40} radius={4} />
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={1}>
            {t.title}
          </Text>
          <Text style={s.sub} numberOfLines={1}>
            {fxOn ? '✦ SlowVerb · ' : ''}
            {t.artist}
          </Text>
        </View>
        <Pressable hitSlop={10} onPress={() => toggleLike(t.id)}>
          <Ionicons name={liked ? 'heart' : 'heart-outline'} size={24} color={liked ? C.accent : C.text} />
        </Pressable>
        <Pressable hitSlop={10} onPress={togglePlay} style={{ marginLeft: 14, marginRight: 4 }}>
          <Ionicons name={engine.loading ? 'hourglass-outline' : engine.playing ? 'pause' : 'play'} size={28} color={C.text} />
        </Pressable>
      </View>
      <View style={s.track}>
        <View style={[s.bar, { width: `${Math.min(100, progress * 100)}%` }]} />
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  wrap: { marginHorizontal: 8, marginBottom: 6, backgroundColor: '#2a2340', borderRadius: 8, overflow: 'hidden' },
  inner: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8 },
  title: { color: C.text, fontSize: 14, fontWeight: '600' },
  sub: { color: C.sub, fontSize: 12, marginTop: 1 },
  track: { height: 2, backgroundColor: 'rgba(255,255,255,0.15)', marginHorizontal: 8 },
  bar: { height: 2, backgroundColor: C.text },
});
