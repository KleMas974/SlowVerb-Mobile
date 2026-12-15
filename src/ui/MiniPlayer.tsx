// Floating card above the tabs with the current song; tap opens the full player.
import { ComponentRef, useMemo, useRef } from 'react';
import { PanResponder, Pressable, Text, View } from 'react-native';
import { openPlayerFrom } from './hero';
import Ionicons from '@expo/vector-icons/Ionicons';
import { engine } from '../audio/engine';
import { currentTrack, next, togglePlay, usePlayer } from '../audio/player';
import { toggleLike, useLibrary } from '../lib/library';
import { burstHearts } from './Girly';
import { coverSeed, TrackCover } from './Cover';
import { C, colorsFor, mix, themed } from './theme';
import { useTicker } from './useTicker';
import { useCoverColor } from './coverColor';
import { FadeIn, Pop, PressableScale } from './motion';

export function MiniPlayer() {
  usePlayer();
  useTicker(engine.playing);
  const lib = useLibrary();
  const t = currentTrack();
  const coverColor = useCoverColor(t);
  const cover = useRef<ComponentRef<typeof View>>(null);
  // Swipe the card up to open the player too.
  const swipeUp = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => g.dy < -10 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
        onPanResponderRelease: (_, g) => {
          if (g.dy < -25) openPlayerFrom(cover.current);
        },
      }),
    []
  );
  if (!t) return null;
  const liked = lib.liked.includes(t.id);
  const progress = engine.duration ? engine.position / engine.duration : 0;
  const fxOn = engine.fx.speed !== 1 || engine.fx.mix > 0 || engine.fx.pitch !== 0;
  // Card tinted with the song's color, like streaming apps do.
  const tint = coverColor ? mix(coverColor, '#000000', 0.25) : mix(colorsFor(coverSeed(t))[1], '#000000', 0.15);
  return (
    <FadeIn from={40}>
    <View {...swipeUp.panHandlers}>
    <PressableScale scaleTo={0.98} style={[s.wrap, { backgroundColor: tint }]} onPress={() => openPlayerFrom(cover.current)}>
      <View style={s.track}>
        <View style={[s.bar, { width: `${Math.min(100, progress * 100)}%` }]} />
      </View>
      <View style={s.inner}>
        <View ref={cover} collapsable={false}>
          <TrackCover track={t} size={46} radius={6} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={1}>
            {t.title}
          </Text>
          <Text style={s.sub} numberOfLines={1}>
            {fxOn ? '✦ SlowVerb · ' : ''}
            {t.artist}
          </Text>
        </View>
        <Pressable hitSlop={10} onPress={(e) => (!liked && burstHearts(e.nativeEvent.pageX, e.nativeEvent.pageY), toggleLike(t.id))}>
          <Pop trigger={liked}>
            <Ionicons name={liked ? 'heart' : 'heart-outline'} size={25} color={liked ? C.accent : C.text} />
          </Pop>
        </Pressable>
        <PressableScale hitSlop={8} scaleTo={0.85} onPress={togglePlay} style={s.play}>
          <Ionicons
            name={engine.loading ? 'hourglass-outline' : engine.playing ? 'pause' : 'play'}
            size={22}
            color={C.onAccent}
            style={{ marginLeft: engine.playing || engine.loading ? 0 : 2 }}
          />
        </PressableScale>
        <PressableScale hitSlop={10} scaleTo={0.8} onPress={() => next()}>
          <Ionicons name="play-skip-forward" size={24} color={C.text} />
        </PressableScale>
      </View>
    </PressableScale>
    </View>
    </FadeIn>
  );
}

const s = themed(() => ({
  wrap: { marginHorizontal: 10, marginBottom: 6, borderRadius: 14, overflow: 'hidden' },
  inner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 7 },
  title: { color: C.text, fontSize: 15, fontWeight: '700' },
  sub: { color: C.sub, fontSize: 13, marginTop: 1 },
  play: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  track: { height: 3, backgroundColor: 'rgba(255,255,255,0.12)' },
  bar: { height: 3, backgroundColor: C.accent, borderRadius: 2 },
}));
