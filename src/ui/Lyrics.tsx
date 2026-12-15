// Lyrics card in the player (current line, karaoke style) + the hook that loads them.
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { engine } from '../audio/engine';
import { fetchLyrics, Lyrics, syncedFor } from '../lib/lyrics';
import { buildRows, Dots, KaraokeLine, rowAt } from './Karaoke';
import { Track } from '../lib/library';
import { FadeIn, PressableScale } from './motion';
import { C, mix, themed } from './theme';

export function useLyrics(t?: Track | null) {
  const [state, setState] = useState<{ id?: string; lyrics: Lyrics; loading: boolean; error: boolean }>({ lyrics: null, loading: false, error: false });
  useEffect(() => {
    if (!t) return;
    let alive = true;
    setState({ id: t.id, lyrics: null, loading: true, error: false });
    fetchLyrics(t)
      .then((lyrics) => alive && setState({ id: t.id, lyrics, loading: false, error: false }))
      .catch(() => alive && setState({ id: t.id, lyrics: null, loading: false, error: true }));
    return () => {
      alive = false;
    };
  }, [t?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.id === t?.id ? state : { lyrics: null, loading: true, error: false };
}

/** Card under the controls: the line being sung, big, with the next ones fading out. Tap → full screen. */
export function LyricsCard({ track, color }: { track: Track; color: string }) {
  const { lyrics, loading, error } = useLyrics(track);
  const bg = mix(color, '#000000', 0.35);
  const realDur = Math.round(engine.duration || track.duration || 0);
  const synced = useMemo(() => syncedFor(lyrics, realDur), [lyrics, realDur]);
  const rows = useMemo(() => (synced ? buildRows(synced, track.duration) : []), [synced, track.duration]);
  const pos = engine.position;
  const i = rowAt(rows, pos);
  const cur = rows[i];
  const upcoming = rows.slice(i + 1).filter((r) => r.kind === 'line').slice(0, 2);
  return (
    <PressableScale scaleTo={0.98} style={[s.card, { backgroundColor: bg }]} onPress={() => lyrics && router.push('/lyrics')} disabled={!lyrics}>
      <View style={s.head}>
        <Text style={s.title}>Paroles</Text>
        {lyrics && <Ionicons name="expand" size={18} color={C.text} />}
      </View>
      {loading ? (
        <ActivityIndicator color={C.text} style={{ marginVertical: 18 }} />
      ) : !lyrics ? (
        <Text style={s.none}>{error ? 'Pas de connexion pour chercher les paroles.' : 'Paroles introuvables pour ce son.'}</Text>
      ) : rows.length ? (
        <FadeIn key={i} from={8}>
          {cur?.kind === 'line' ? (
            <KaraokeLine words={cur.words} t={cur.t} end={cur.end} state="now" playing={engine.playing} sync={Math.floor(pos * 2)} glow={mix(color, '#ffffff', 0.55)} style={s.now} />
          ) : cur ? (
            <Dots t={cur.t} end={cur.end} state="now" playing={engine.playing} sync={Math.floor(pos * 2)} glow={mix(color, '#ffffff', 0.55)} size={11} />
          ) : (
            <Text style={s.now}>♪</Text>
          )}
          {upcoming.map((r, k) => (
            <Text key={k} style={[s.next, { opacity: 0.55 - k * 0.2 }]} numberOfLines={2}>
              {r.kind === 'line' ? r.text : ''}
            </Text>
          ))}
        </FadeIn>
      ) : (
        <Text style={s.next} numberOfLines={6}>
          {lyrics.plain ?? lyrics.synced?.map((x) => x.text).join("\n")}
        </Text>
      )}
    </PressableScale>
  );
}

const s = themed(() => ({
  card: { borderRadius: 16, padding: 18, marginTop: 22, minHeight: 150 },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { color: C.text, fontWeight: '800', fontSize: 16 },
  now: { color: C.text, fontSize: 24, fontWeight: '800', lineHeight: 31 },
  next: { color: C.text, fontSize: 20, fontWeight: '700', lineHeight: 27, marginTop: 6 },
  none: { color: C.text, opacity: 0.7, fontSize: 15, marginVertical: 10 },
}));
