// Profil: her picture + name, live "wrapped" stats (minutes, top artists, top songs), settings.
import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { FadeIn, PressableScale } from '../../ui/motion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { resolveCollection, useLibrary } from '../../lib/library';
import { playList } from '../../audio/player';
import { Avatar } from '../../ui/Avatar';
import { CollectionCover, TrackCover } from '../../ui/Cover';
import { BOTTOM_SPACE, EmptyState, SectionTitle } from '../../ui/common';
import { C, themed, withAlpha } from '../../ui/theme';
import { DuoRecap } from '../../ui/Together';

type Range = 'week' | 'month' | 'year' | 'all';
const RANGE_LABEL: Record<Range, string> = { week: '7 jours', month: 'Ce mois-ci', year: 'Cette année', all: 'Depuis le début' };

function since(r: Range) {
  const now = new Date();
  if (r === 'week') return Date.now() - 7 * 24 * 3600 * 1000;
  if (r === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  if (r === 'year') return new Date(now.getFullYear(), 0, 1).getTime();
  return 0;
}

const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;

export default function Profile() {
  const lib = useLibrary();
  const insets = useSafeAreaInsets();
  const [range, setRange] = useState<Range>('month');

  const data = useMemo(() => {
    const from = since(range);
    const plays = lib.plays.filter((p) => p.at >= from && lib.tracks[p.trackId]);
    const byTrack = new Map<string, number>();
    const byArtist = new Map<string, { n: number; sec: number }>();
    let seconds = 0;
    for (const p of plays) {
      byTrack.set(p.trackId, (byTrack.get(p.trackId) ?? 0) + 1);
      const a = lib.tracks[p.trackId].artist;
      const cur = byArtist.get(a) ?? { n: 0, sec: 0 };
      byArtist.set(a, { n: cur.n + 1, sec: cur.sec + p.seconds });
      seconds += p.seconds;
    }
    const topTracks = [...byTrack.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const topArtists = [...byArtist.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5);
    return { count: plays.length, minutes: Math.round(seconds / 60), artists: byArtist.size, songs: byTrack.size, topTracks, topArtists };
  }, [lib, range]);

  const topIds = data.topTracks.map(([id]) => id);
  const name = lib.profile?.name || 'Toi';

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: BOTTOM_SPACE }}>
      <LinearGradient colors={[withAlpha(C.accent, 0.45), 'transparent']} style={{ paddingTop: insets.top + 10, paddingHorizontal: 16, paddingBottom: 6 }}>
        <View style={s.topBar}>
          <Text style={s.topTitle}>Profil</Text>
          <View style={{ flexDirection: 'row', gap: 18 }}>
            <PressableScale onPress={() => router.push('/pc')} hitSlop={8}>
              <Ionicons name="desktop-outline" size={23} color={C.text} />
            </PressableScale>
            <PressableScale onPress={() => router.push('/theme')} hitSlop={8}>
              <Ionicons name="color-palette-outline" size={24} color={C.text} />
            </PressableScale>
          </View>
        </View>
        <View style={s.me}>
          <Avatar size={84} onPress={() => router.push('/theme')} />
          <View style={{ flex: 1 }}>
            <Text style={s.name} numberOfLines={1}>
              {name}
            </Text>
            <Text style={s.meta}>
              {plural(lib.trackOrder.length, 'titre')} · {plural(lib.playlists.length, 'playlist')}
            </Text>
            <PressableScale style={s.edit} onPress={() => router.push('/theme')}>
              <Text style={s.editText}>Personnaliser</Text>
            </PressableScale>
          </View>
        </View>
      </LinearGradient>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 12 }}>
        {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
          <PressableScale key={r} onPress={() => setRange(r)} style={[s.pill, range === r && s.pillOn]}>
            <Text style={[s.pillText, range === r && { color: '#0b0b10' }]}>{RANGE_LABEL[r]}</Text>
          </PressableScale>
        ))}
      </ScrollView>

      <View style={{ paddingHorizontal: 16 }}>
        <FadeIn key={range} style={s.kpis}>
          <Kpi value={data.minutes} label={'MINUTES\nÉCOUTÉES'} />
          <Kpi value={data.artists} label="ARTISTES" />
          <Kpi value={data.songs} label="MORCEAUX" />
        </FadeIn>

        {data.count === 0 ? (
          <EmptyState icon="stats-chart-outline" title="Pas encore de stats" text={'Écoute des sons : chaque titre écouté plus de 30 secondes compte.\nTes artistes et titres préférés s\'afficheront ici en direct.'} />
        ) : (
          <>
            <SectionTitle>Top artistes</SectionTitle>
            {data.topArtists.map(([artist, v], i) => {
              const col = resolveCollection(lib, 'artist:' + artist)!;
              return (
                <FadeIn key={artist} index={i}>
                <PressableScale style={s.row} onPress={() => router.push(`/collection/${encodeURIComponent(col.id)}`)}>
                  <Text style={s.rank}>{i + 1}</Text>
                  <CollectionCover col={col} lib={lib} size={58} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.title} numberOfLines={1}>
                      {artist}
                    </Text>
                    <Text style={s.sub}>
                      {plural(v.n, 'écoute')} · {Math.round(v.sec / 60)} min
                    </Text>
                  </View>
                </PressableScale>
                </FadeIn>
              );
            })}

            <SectionTitle>Top chansons</SectionTitle>
            {data.topTracks.map(([id, n], i) => {
              const t = lib.tracks[id];
              return (
                <FadeIn key={id} index={i + 5}>
                <PressableScale style={s.row} onPress={() => playList(topIds, i)}>
                  <Text style={s.rank}>{i + 1}</Text>
                  <TrackCover track={t} size={58} radius={29} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.title} numberOfLines={1}>
                      {t.title}
                    </Text>
                    <Text style={s.sub} numberOfLines={1}>
                      {t.artist} · {plural(n, 'écoute')}
                    </Text>
                  </View>
                </PressableScale>
                </FadeIn>
              );
            })}
          </>
        )}
        <DuoRecap />
      </View>
    </ScrollView>
  );
}

function Kpi({ value, label }: { value: number; label: string }) {
  return (
    <View style={s.kpi}>
      <Text style={s.kpiValue}>{value}</Text>
      <Text style={s.kpiLabel}>{label}</Text>
    </View>
  );
}

const s = themed(() => ({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 },
  topTitle: { color: C.text, fontSize: 18, fontWeight: '800' },
  me: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  name: { color: C.text, fontSize: 26, fontWeight: '900' },
  meta: { color: C.sub, fontSize: 13, marginTop: 2 },
  edit: { alignSelf: 'flex-start', borderWidth: 1, borderColor: C.sub, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 5, marginTop: 10 },
  editText: { color: C.text, fontWeight: '700', fontSize: 13 },
  pill: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: C.cardHi, borderWidth: 1, borderColor: C.line },
  pillOn: { backgroundColor: C.text, borderColor: C.text },
  pillText: { color: C.text, fontWeight: '600', fontSize: 14 },
  kpis: { flexDirection: 'row', gap: 10, marginTop: 4 },
  kpi: { flex: 1, backgroundColor: C.card, borderRadius: 16, paddingVertical: 16, paddingHorizontal: 8, alignItems: 'center' },
  kpiValue: { color: C.accent, fontSize: 30, fontWeight: '900' },
  kpiLabel: { color: C.sub, fontSize: 11, fontWeight: '700', letterSpacing: 0.6, textAlign: 'center', marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8 },
  rank: { width: 20, color: C.sub, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  title: { color: C.text, fontSize: 17, fontWeight: '700' },
  sub: { color: C.sub, fontSize: 14, marginTop: 3 },
}));
