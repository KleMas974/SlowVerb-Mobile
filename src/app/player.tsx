// Full-screen player with the SlowVerb panel.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Overlays } from '../ui/Overlays';
import { Animated, Easing, LayoutAnimation, PanResponder, ScrollView, Switch, Text, useWindowDimensions, View } from 'react-native';
import { useNavigation } from 'expo-router';
import { heroFrom } from '../ui/hero';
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
import { openSleep, openTrackMenu } from '../ui/Sheets';
import { sleepLeft, useSleep } from '../audio/sleep';
import { IconButton } from '../ui/common';
import { C, themed, colorsFor, fmtTime, mix } from '../ui/theme';
import { useCoverColor } from '../ui/coverColor';
import { LyricsCard } from '../ui/Lyrics';
import { useTicker } from '../ui/useTicker';
import { AmbientLayer, Aurora, burstHearts, Halo, titleFont, useGirly, Wave } from '../ui/Girly';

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

/** Drag the player down (when scrolled to the top) to close it, like Apple Music. */
function useSwipeDown(onClose: (dy: number) => void) {
  const dy = useRef(new Animated.Value(0)).current;
  const scrollY = useRef(0);
  const pan = useMemo(
    () =>
      PanResponder.create({
        // Only clearly-downward drags while the page is at the top: sliders (sideways) and scrolling keep working.
        onMoveShouldSetPanResponderCapture: (_, g) => scrollY.current <= 2 && g.dy > 12 && g.dy > Math.abs(g.dx) * 1.6,
        onPanResponderMove: (_, g) => dy.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > 130 || (g.dy > 50 && g.vy > 0.8)) onClose(g.dy);
          else Animated.spring(dy, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
        },
        onPanResponderTerminate: () => Animated.spring(dy, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [dy, onClose]
  );
  const onScroll = (e: { nativeEvent: { contentOffset: { y: number } } }) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
  };
  return { dy, handlers: pan.panHandlers, onScroll, scrollY };
}

/** Swipe the cover sideways to change song: it follows the finger, flies out, the new one slides in. */
function useCoverSwipe(width: number) {
  const dx = useRef(new Animated.Value(0)).current;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => dx.setValue(g.dx),
        onPanResponderRelease: (_, g) => {
          const go = Math.abs(g.dx) > 90 || (Math.abs(g.dx) > 40 && Math.abs(g.vx) > 0.6);
          if (!go) return Animated.spring(dx, { toValue: 0, useNativeDriver: true, bounciness: 8 }).start();
          const dir = g.dx < 0 ? -1 : 1;
          Animated.timing(dx, { toValue: dir * width, duration: 160, useNativeDriver: true }).start(() => {
            if (dir < 0) next();
            else previous();
            dx.setValue(-dir * width * 0.6);
            Animated.spring(dx, { toValue: 0, useNativeDriver: true, speed: 14, bounciness: 6 }).start();
          });
        },
        onPanResponderTerminate: () => Animated.spring(dx, { toValue: 0, useNativeDriver: true }).start(),
      }),
    [dx, width]
  );
  return { dx, handlers: pan.panHandlers };
}

/**
 * Opening / closing like Apple Music: the sheet slides up over the app while the cover grows
 * out of the mini-player into its place; closing (chevron, swipe down, back) does the reverse.
 */
type BeforeRemove = { addListener: (ev: 'beforeRemove', cb: (e: { preventDefault(): void; data: { action: object } }) => void) => () => void; dispatch: (a: object) => void };

function usePresentation(getScroll: () => number) {
  const open = useRef(new Animated.Value(0)).current; // sheet: 0 = below the screen, 1 = in place
  const fly = useRef(new Animated.Value(0)).current; // cover: 0 = on the mini-player, 1 = in place
  const lift = useRef(new Animated.Value(0)).current; // where the sheet was dragged / scrolled to when closing
  const [from] = useState(heroFrom);
  const [flying, setFlying] = useState(!!from);
  const started = useRef(false);
  const leaving = useRef(false);
  const allow = useRef(false);
  const nav = useNavigation();

  const start = () => {
    if (started.current) return;
    started.current = true;
    Animated.parallel([
      Animated.timing(open, { toValue: 1, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(fly, { toValue: 1, duration: 460, easing: Easing.bezier(0.2, 0.9, 0.25, 1), useNativeDriver: true }),
    ]).start(() => !leaving.current && setFlying(false));
  };
  // Normally started once the top bar is laid out; this is just a safety net.
  useEffect(() => {
    const t = setTimeout(start, 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Plays the closing animation, then really leaves. `dy` = how far the sheet was dragged down. */
  const leave = (dy: number, then: () => void) => {
    if (leaving.current) return;
    leaving.current = true;
    open.stopAnimation();
    fly.stopAnimation();
    lift.setValue(dy - getScroll());
    setFlying(!!from);
    Animated.parallel([
      Animated.timing(open, { toValue: 0, duration: 300, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(fly, { toValue: 0, duration: 340, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
    ]).start(() => {
      allow.current = true;
      then();
    });
  };

  // Any other way out (system back…) also gets the animation.
  useEffect(
    () =>
      (nav as unknown as BeforeRemove).addListener('beforeRemove', (e) => {
        if (allow.current) return;
        e.preventDefault();
        leave(0, () => (nav as unknown as BeforeRemove).dispatch(e.data.action));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nav]
  );

  const close = (dy = 0) => leave(dy, () => router.back());
  return { open, fly, lift, from, flying, start, close };
}

export default function Player() {
  const player = usePlayer();
  const lib = useLibrary();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const land = width > height;
  const show = usePresentation(() => swipe.scrollY.current);
  const close = show.close;
  const swipe = useSwipeDown(close);
  const [topH, setTopH] = useState(44);
  const coverSwipe = useCoverSwipe(width);
  const fx = useGirly();
  const sleep = useSleep();
  const sleepOn = !!sleep.at || sleep.endOfSong;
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
  // Landscape: cover on the left, everything else on the right.
  const art = land
    ? Math.max(120, Math.min(height - insets.top - insets.bottom - 100, width * 0.4 - 40, 360))
    : Math.min(width - 48, 360);
  const pos = seeking ?? engine.position;
  const source = player.sourceId ? resolveCollection(lib, player.sourceId) : null;
  const preset = activePreset(engine.fx);

  // Where the big cover sits (portrait), so the flying copy can land exactly on it.
  const hero = show.from && show.flying && !land ? show.from : null;
  const destX = 24 + insets.left + (width - 48 - insets.left - insets.right - art) / 2;
  const destY = insets.top + 6 + topH + 36;
  const endScale = engine.playing || engine.loading ? 1 : 0.86;
  const sheetY = Animated.add(show.open.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }), swipe.dy);

  return (
    <View style={{ flex: 1 }}>
    <Animated.View pointerEvents="none" style={[s.dim, { opacity: show.open.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6] }) }]} />
    <Animated.View style={[s.root, { transform: [{ translateY: sheetY }] }]} {...swipe.handlers}>
    <LinearGradient colors={[top, mix(top, '#000000', 0.72), C.bg]} locations={[0, 0.55, 1]} style={s.root}>
      {fx.aurora && <Aurora color={top} />}
      <ScrollView
        onScroll={swipe.onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingTop: insets.top + 6,
          paddingLeft: 24 + insets.left,
          paddingRight: 24 + insets.right,
          paddingBottom: insets.bottom + 30,
        }}
      >
        <View
          style={s.top}
          onLayout={(e) => {
            setTopH(e.nativeEvent.layout.height);
            requestAnimationFrame(show.start);
          }}
        >
          <IconButton icon="chevron-down" size={30} onPress={() => close()} />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={s.topSmall}>EN LECTURE DEPUIS</Text>
            <Text style={s.topBig} numberOfLines={1}>
              {source?.title ?? 'Ta bibliothèque'}
            </Text>
          </View>
          <PressableScale hitSlop={8} scaleTo={0.85} onPress={openSleep} style={s.moon}>
            <Ionicons name={sleepOn ? 'moon' : 'moon-outline'} size={21} color={sleepOn ? C.accent : C.text} />
            {sleepOn && <Text style={s.moonText}>{sleep.endOfSong ? 'fin' : fmtTime(sleepLeft())}</Text>}
          </PressableScale>
          <IconButton icon="ellipsis-horizontal" size={24} onPress={() => openTrackMenu(t.id)} />
        </View>

        <View style={land ? s.landRow : undefined}>
        <View style={land ? { width: art + 24 } : undefined}>
        <View style={[s.artWrap, { marginTop: land ? 14 : fxOpen ? 16 : 36 }]}>
          <Animated.View
            {...coverSwipe.handlers}
            style={{
              transform: [
                { translateX: coverSwipe.dx },
                { scale: coverScale },
                { rotate: coverSwipe.dx.interpolate({ inputRange: [-width, 0, width], outputRange: ['-8deg', '0deg', '8deg'] }) },
              ],
              opacity: coverSwipe.dx.interpolate({ inputRange: [-width, 0, width], outputRange: [0.3, 1, 0.3] }),
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {fx.halo && <Halo size={fxOpen && !land ? art * 0.55 : art} color={top} playing={engine.playing} />}
            <FadeIn key={t.id} from={0} style={hero ? { opacity: 0 } : undefined}>
              <TrackCover track={t} size={fxOpen && !land ? art * 0.55 : art} radius={8} />
            </FadeIn>
          </Animated.View>
        </View>
        {fx.wave && (
          <View style={{ marginTop: 18 }}>
            <Wave playing={engine.playing} color={C.text} width={Math.min(art, 200)} />
          </View>
        )}
        </View>
        <View style={land ? { flex: 1 } : undefined}>

        <View style={[s.titleRow, land && { marginTop: 14 }]}>
          <FadeIn key={t.id} from={6} style={{ flex: 1 }}>
            <Text style={[s.title, { fontFamily: titleFont(fx) }]} numberOfLines={1}>
              {t.title}
            </Text>
            <Text style={s.artist} numberOfLines={1}>
              {t.artist}
            </Text>
          </FadeIn>
          <Pop trigger={liked}>
            <IconButton icon={liked ? 'heart' : 'heart-outline'} size={28} color={liked ? C.accent : C.text} onPress={(e) => (!liked && burstHearts(e.nativeEvent.pageX, e.nativeEvent.pageY), toggleLike(t.id))} />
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
                  <Text style={s.sliderLabel}>
                    {sl.label}
                    {sl.key === 'pitch' && engine.upgrading ? '  · préparation…' : ''}
                  </Text>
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
        </View>
        </View>
      </ScrollView>
      <AmbientLayer fx={fx} />
    </LinearGradient>
      <Overlays />
    </Animated.View>
    {hero && (
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: destX,
          top: destY,
          transform: [
            { translateX: show.fly.interpolate({ inputRange: [0, 1], outputRange: [hero.x + hero.size / 2 - (destX + art / 2), 0] }) },
            {
              translateY: Animated.add(
                show.fly.interpolate({ inputRange: [0, 1], outputRange: [hero.y + hero.size / 2 - (destY + art / 2), 0] }),
                Animated.multiply(show.lift, show.fly)
              ),
            },
            { scale: show.fly.interpolate({ inputRange: [0, 1], outputRange: [hero.size / art, endScale] }) },
          ],
        }}
      >
        <TrackCover track={t} size={art} radius={8} />
      </Animated.View>
    )}
    </View>
  );
}

const s = themed(() => ({
  root: { flex: 1, backgroundColor: C.bg },
  dim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: '#000' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  landRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 28 },
  moon: { flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 4 },
  moonText: { color: C.accent, fontSize: 12, fontWeight: '800' },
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
