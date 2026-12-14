// Stats: live "wrapped" — top artists / songs and listening time.
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { resolveCollection, useLibrary } from '../../lib/library';
import { playList } from '../../audio/player';
import { CollectionCover, TrackCover } from '../../ui/Cover';
import { BOTTOM_SPACE, Chip, EmptyState, SectionTitle } from '../../ui/common';
import { C, fmtTotal } from '../../ui/theme';

type Range = 'week' | 'month' | 'all';
const RANGE_LABEL: Record<Range, string> = { week: '7 jours', month: 'Ce mois-ci', all: 'Depuis le début' };

function since(r: Range) {
  const now = new Date();
  if (r === 'week') return Date.now() - 7 * 24 * 3600 * 1000;
  if (r === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return 0;
}

export default function Stats() {
  const lib = useLibrary();
  const insets = useSafeAreaInsets();
  const [range, setRange] = useState<Range>('month');

  const data = useMemo(() => {
    const from = since(range);
    const plays = lib.plays.filter((p) => p.at >= from && lib.tracks[p.trackId]);
    const byTrack = new Map<string, number>();
    const byArtist = new Map<string, number>();
    let seconds = 0;
    for (const p of plays) {
      byTrack.set(p.trackId, (byTrack.get(p.trackId) ?? 0) + 1);
      const a = lib.tracks[p.trackId].artist;
      byArtist.set(a, (byArtist.get(a) ?? 0) + 1);
      seconds += p.seconds;
    }
    const topTracks = [...byTrack.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const topArtists = [...byArtist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return { count: plays.length, seconds, topTracks, topArtists };
  }, [lib, range]);

  const topIds = data.topTracks.map(([id]) => id);

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: BOTTOM_SPACE }}>
      <LinearGradient colors={['#4c1d95', C.bg]} style={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 12 }}>
        <Text style={s.h1}>Tes stats</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
          {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
            <Chip key={r} label={RANGE_LABEL[r]} on={range === r} onPress={() => setRange(r)} />
          ))}
        </View>
        {data.count > 0 && (
          <View style={s.kpis}>
            <View style={s.kpi}>
              <Text style={s.kpiValue}>{fmtTotal(data.seconds)}</Text>
              <Text style={s.kpiLabel}>d'écoute</Text>
            </View>
            <View style={s.kpi}>
              <Text style={s.kpiValue}>{data.count}</Text>
              <Text style={s.kpiLabel}>écoutes</Text>
            </View>
          </View>
        )}
      </LinearGradient>

      <View style={{ paddingHorizontal: 16 }}>
        {data.count === 0 ? (
          <EmptyState icon="stats-chart-outline" title="Pas encore de stats" text={'Écoute des sons : chaque titre écouté plus de 30 secondes compte.\nTes artistes et titres préférés s\'afficheront ici en direct.'} />
        ) : (
          <>
            <SectionTitle>Top artistes</SectionTitle>
            {data.topArtists.map(([name, n], i) => {
              const col = resolveCollection(lib, 'artist:' + name)!;
              return (
                <Pressable key={name} style={s.row} onPress={() => router.push(`/collection/${encodeURIComponent(col.id)}`)}>
                  <Text style={[s.rank, i === 0 && { color: C.accent }]}>{i + 1}</Text>
                  <CollectionCover col={col} lib={lib} size={i === 0 ? 64 : 48} />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.title, i === 0 && { fontSize: 18 }]} numberOfLines={1}>
                      {name}
                    </Text>
                    <Text style={s.sub}>{n} écoute{n > 1 ? 's' : ''}</Text>
                  </View>
                </Pressable>
              );
            })}

            <SectionTitle>Top titres</SectionTitle>
            {data.topTracks.map(([id, n], i) => {
              const t = lib.tracks[id];
              return (
                <Pressable key={id} style={s.row} onPress={() => playList(topIds, i)}>
                  <Text style={[s.rank, i === 0 && { color: C.accent }]}>{i + 1}</Text>
                  <TrackCover track={t} size={48} radius={4} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.title} numberOfLines={1}>
                      {t.title}
                    </Text>
                    <Text style={s.sub} numberOfLines={1}>
                      {t.artist} · {n} écoute{n > 1 ? 's' : ''}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  h1: { color: C.text, fontSize: 26, fontWeight: '800' },
  kpis: { flexDirection: 'row', gap: 10, marginTop: 18 },
  kpi: { flex: 1, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, padding: 14 },
  kpiValue: { color: C.text, fontSize: 24, fontWeight: '800' },
  kpiLabel: { color: C.sub, fontSize: 12, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  rank: { width: 22, color: C.sub, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  title: { color: C.text, fontSize: 15, fontWeight: '600' },
  sub: { color: C.sub, fontSize: 13, marginTop: 2 },
});
