// Full-screen player with the SlowVerb panel.
import { useState } from 'react';
import { Animated, LayoutAnimation, ScrollView, Switch, Text, useWindowDimensions, View } from 'react-native';
import { FadeIn, Pop, PressableScale, useSmooth } from '../ui/motion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import Slider from '@react-native-community/slider';
import { router } from 'expo-router';
import { engine } from '../audio/engine';
import { DEFAULT_FX, FxParams, PRESETS } from '../audio/presets';
import { currentTrack, cycleRepeat, next, previous, toggleShuffle, togglePlay, usePlayer } from '../audio/player';
import { resolveCollection, toggleLike, useLibrary } from '../lib/library';
import { coverSeed, TrackCover } from '../ui/Cover';
import { openTrackMenu } from '../ui/Sheets';
import { IconButton } from '../ui/common';
import { C, themed, colorsFor, fmtTime, mix } from '../ui/theme';
import { useCoverColor } from '../ui/coverColor';
import { LyricsCard } from '../ui/Lyrics';
import { useTicker } from '../ui/useTicker';

const SLIDERS: { key: keyof FxParams; label: string; min: number; max: number; step: number; show: (v: number) => string }[] = [
  { key: 'speed', label: 'Vitesse', min: 0.5, max: 1.5, step: 0.01, show: (v) => `${Math.round(v * 100)} %` },
  { key: 'pitch', label: 'Tonalité', min: -12, max: 12, step: 1, show: (v) => (v > 0 ? `+${v}` : `${v}`) },
  { key: 'mix', label: 'Reverb', min: 0, max: 1, step: 0.01, show: (v) => `${Math.round(v * 100)} %` },
  { key: 'room', label: 'Taille de la salle', min: 0.5, max: 8, step: 0.1, show: (v) => `${v.toFixed(1)} s` },
  { key: 'bass', label: 'Basses', min: 0, max: 12, step: 0.5, show: (v) => `+${v} dB` },
  { key: 'tone', label: 'Douceur', min: 0, max: 1, step: 0.01, show: (v) => `${Math.round(v * 100)} %` },
];

function activePreset(fx: FxParams) {
  return PRESETS.find((p) => Object.entries(p.fx).every(([k, v]) => Math.abs((fx[k as keyof FxParams] as number) - (v as number)) < 0.001))?.name;
}

export default function Player() {
  const player = usePlayer();
  const lib = useLibrary();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [fxOpen, setFxOpen] = useState(false);
  const [seeking, setSeeking] = useState<number | null>(null);
  useTicker(engine.playing && seeking === null, 300);
  // The cover breathes: full size while playing, a bit smaller on pause (like streaming apps).
  const coverScale = useSmooth(engine.playing || engine.loading ? 1 : 0.86, 420);
  const toggleFx = () => {
    LayoutAnimation.configureNext(LayoutAnimation.create(280, 'easeInEaseOut', 'opacity'));
    setFxOpen(!fxOpen);
  };

  const t = currentTrack();
  const coverColor = useCoverColor(t);
  if (!t) {
    return (
      <View style={[s.root, { paddingTop: insets.top + 12, paddingHorizontal: 20 }]}>
        <IconButton icon="chevron-down" size={30} onPress={() => router.back()} />
      </View>
    );
  }
  const liked = lib.liked.includes(t.id);
  const top = coverColor ?? colorsFor(coverSeed(t))[0];
  const art = Math.min(width - 48, 360);
  const pos = seeking ?? engine.position;
  const source = player.sourceId ? resolveCollection(lib, player.sourceId) : null;
  const preset = activePreset(engine.fx);

  return (
    <LinearGradient colors={[top, mix(top, '#000000', 0.72), C.bg]} locations={[0, 0.55, 1]} style={s.root}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 6, paddingHorizontal: 24, paddingBottom: insets.bottom + 30 }}>
        <View style={s.top}>
          <IconButton icon="chevron-down" size={30} onPress={() => router.back()} />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={s.topSmall}>EN LECTURE DEPUIS</Text>
            <Text style={s.topBig} numberOfLines={1}>
              {source?.title ?? 'Ta bibliothèque'}
            </Text>
          </View>
          <IconButton icon="ellipsis-horizontal" size={24} onPress={() => openTrackMenu(t.id)} />
        </View>

        <View style={[s.artWrap, { marginTop: fxOpen ? 16 : 36 }]}>
          <Animated.View style={{ transform: [{ scale: coverScale }] }}>
            <FadeIn key={t.id} from={0}>
              <TrackCover track={t} size={fxOpen ? art * 0.55 : art} radius={8} />
            </FadeIn>
          </Animated.View>
        </View>

        <View style={s.titleRow}>
          <FadeIn key={t.id} from={6} style={{ flex: 1 }}>
            <Text style={s.title} numberOfLines={1}>
              {t.title}
            </Text>
            <Text style={s.artist} numberOfLines={1}>
              {t.artist}
            </Text>
          </FadeIn>
          <Pop trigger={liked}>
            <IconButton icon={liked ? 'heart' : 'heart-outline'} size={28} color={liked ? C.accent : C.text} onPress={() => toggleLike(t.id)} />
          </Pop>
        </View>

        <Slider
          style={{ marginTop: 14, marginHorizontal: -8 }}
          minimumValue={0}
          maximumValue={Math.max(engine.duration, 0.01)}
          value={pos}
          disabled={!engine.duration}
          minimumTrackTintColor={C.text}
          maximumTrackTintColor="rgba(255,255,255,0.25)"
          thumbTintColor={C.text}
          onValueChange={setSeeking}
          onSlidingComplete={(v) => {
            engine.seek(v);
            setSeeking(null);
          }}
        />
        <View style={s.times}>
          <Text style={s.time}>{fmtTime(pos)}</Text>
          <Text style={s.time}>{engine.loading ? 'chargement…' : `-${fmtTime(engine.duration - pos)}`}</Text>
        </View>
        {player.error && <Text style={s.error}>{player.error}</Text>}

        <View style={s.controls}>
          <IconButton icon="shuffle" size={26} color={player.shuffle ? C.accent : C.text} onPress={toggleShuffle} />
          <IconButton icon="play-skip-back" size={34} onPress={previous} />
          <PressableScale style={s.play} scaleTo={0.88} onPress={togglePlay}>
            <Ionicons name={engine.playing ? 'pause' : 'play'} size={36} color={C.onAccent} style={{ marginLeft: engine.playing ? 0 : 4 }} />
          </PressableScale>
          <IconButton icon="play-skip-forward" size={34} onPress={() => next()} />
          <View>
            <IconButton icon="repeat" size={26} color={player.repeat !== 'off' ? C.accent : C.text} onPress={cycleRepeat} />
            {player.repeat === 'one' && <Text style={s.one}>1</Text>}
          </View>
        </View>

        <PressableScale style={[s.fxToggle, fxOpen && { backgroundColor: C.accent }]} onPress={toggleFx}>
          <Ionicons name="sparkles" size={16} color={fxOpen ? C.onAccent : C.accent} />
          <Text style={[s.fxToggleText, fxOpen && { color: C.onAccent }]}>SlowVerb{preset && preset !== 'Original' ? ` · ${preset}` : ''}</Text>
          <Ionicons name={fxOpen ? 'chevron-down' : 'chevron-up'} size={16} color={fxOpen ? C.onAccent : C.accent} />
        </PressableScale>

        {!fxOpen && <LyricsCard track={t} color={top} />}

        {fxOpen && (
          <FadeIn style={s.panel}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 6 }}>
              {PRESETS.map((p) => {
                const on = preset === p.name;
                return (
                  <PressableScale key={p.name} style={[s.preset, on && { backgroundColor: C.accent, borderColor: C.accent }]} onPress={() => engine.setFx(p.fx)}>
                    <Text style={[s.presetName, on && { color: C.onAccent }]}>{p.name}</Text>
                    <Text style={[s.presetSub, on && { color: '#2a1f4a' }]}>{p.sub}</Text>
                  </PressableScale>
                );
              })}
            </ScrollView>
            {SLIDERS.map((sl) => (
              <View key={sl.key} style={{ marginTop: 10 }}>
                <View style={s.sliderHead}>
                  <Text style={s.sliderLabel}>{sl.label}</Text>
                  {/* Tap the value to put this setting back to normal. */}
                  <PressableScale hitSlop={10} scaleTo={0.85} onPress={() => engine.setFx({ [sl.key]: DEFAULT_FX[sl.key] })}>
                    <Text style={s.sliderValue}>{sl.show(engine.fx[sl.key] as number)}</Text>
                  </PressableScale>
                </View>
                <Slider
                  style={{ marginHorizontal: -8 }}
                  minimumValue={0}
                  maximumValue={sl.max - sl.min}
                  step={sl.step}
                  value={(engine.fx[sl.key] as number) - sl.min}
                  minimumTrackTintColor={C.accent}
                  maximumTrackTintColor={C.line}
                  thumbTintColor={C.text}
                  onValueChange={(v) => engine.setFx({ [sl.key]: Math.round((v + sl.min) / sl.step) * sl.step })}
                />
              </View>
            ))}
            <View style={s.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.sliderLabel}>Garder la voix normale</Text>
                <Text style={s.presetSub}>change la vitesse sans rendre la voix grave ou aiguë</Text>
              </View>
              <Switch value={engine.fx.keepVoice} onValueChange={(v) => engine.setFx({ keepVoice: v })} trackColor={{ true: C.accent, false: C.line }} />
            </View>
          </FadeIn>
        )}
      </ScrollView>
    </LinearGradient>
  );
}

const s = themed(() => ({
  root: { flex: 1, backgroundColor: C.bg },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  topSmall: { color: C.sub, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  topBig: { color: C.text, fontSize: 13, fontWeight: '700', marginTop: 2 },
  artWrap: { alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginTop: 30, gap: 12 },
  title: { color: C.text, fontSize: 22, fontWeight: '800' },
  artist: { color: C.sub, fontSize: 16, marginTop: 4 },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -4 },
  time: { color: C.sub, fontSize: 12 },
  error: { color: C.danger, textAlign: 'center', marginTop: 8 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 },
  play: { width: 68, height: 68, borderRadius: 34, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' },
  one: { position: 'absolute', right: -6, top: -6, color: C.accent, fontSize: 10, fontWeight: '900' },
  fxToggle: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 6, marginTop: 26, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: C.accent },
  fxToggleText: { color: C.accent, fontWeight: '800', fontSize: 14 },
  panel: { marginTop: 16, backgroundColor: 'rgba(23,23,31,0.92)', borderRadius: 16, padding: 14, borderWidth: 1, borderColor: C.line },
  preset: { backgroundColor: C.cardHi, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9 },
  presetName: { color: C.text, fontWeight: '700', fontSize: 13 },
  presetSub: { color: C.mute, fontSize: 11, marginTop: 2 },
  sliderHead: { flexDirection: 'row', justifyContent: 'space-between' },
  sliderLabel: { color: C.text, fontSize: 14, fontWeight: '600' },
  sliderValue: { color: C.sub, fontSize: 13 },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 12 },
}));
