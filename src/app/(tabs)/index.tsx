// Accueil: quick access grid + horizontal shelves, streaming-app style.
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Collection, resolveCollection, useLibrary } from '../../lib/library';
import { playList } from '../../audio/player';
import { CollectionCover, TrackCover } from '../../ui/Cover';
import { BOTTOM_SPACE, EmptyState, ImportButton, SectionTitle } from '../../ui/common';
import { C } from '../../ui/theme';

const open = (id: string) => router.push(`/collection/${encodeURIComponent(id)}`);

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Bonne nuit';
  if (h < 18) return 'Bonjour';
  return 'Bonsoir';
}

export default function Home() {
  const lib = useLibrary();
  const insets = useSafeAreaInsets();

  const quick = useMemo(() => {
    const cols: Collection[] = [];
    const liked = resolveCollection(lib, 'liked');
    if (liked && liked.trackIds.length) cols.push(liked);
    [...lib.playlists].sort((a, b) => b.updatedAt - a.updatedAt).forEach((p) => cols.push(resolveCollection(lib, 'pl:' + p.id)!));
    if (cols.length < 6 && lib.trackOrder.length) cols.push(resolveCollection(lib, 'all')!);
    return cols.slice(0, 6);
  }, [lib]);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = lib.plays.length - 1; i >= 0 && out.length < 12; i--) {
      const id = lib.plays[i].trackId;
      if (!seen.has(id) && lib.tracks[id]) seen.add(id), out.push(id);
    }
    return out;
  }, [lib]);

  const artists = useMemo(() => {
    const score = new Map<string, number>();
    lib.trackOrder.forEach((id) => score.set(lib.tracks[id].artist, (score.get(lib.tracks[id].artist) ?? 0) + 1));
    lib.plays.forEach((p) => {
      const a = lib.tracks[p.trackId]?.artist;
      if (a) score.set(a, (score.get(a) ?? 0) + 3);
    });
    return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name]) => resolveCollection(lib, 'artist:' + name)!);
  }, [lib]);

  const added = lib.trackOrder.slice(0, 12);

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: BOTTOM_SPACE }}>
      <LinearGradient colors={['#3b2a6b', C.bg]} style={[s.hero, { paddingTop: insets.top + 16 }]}>
        <View style={s.headRow}>
          <Text style={s.h1}>{greeting()}</Text>
          <ImportButton compact />
        </View>

        {!lib.trackOrder.length ? (
          <EmptyState
            icon="musical-notes"
            title="Ta musique, version SlowVerb"
            text={'Importe tes sons depuis l\'app Fichiers, iCloud ou AirDrop.\nEnsuite : playlists, slowed + reverb, et tes stats.'}
            action={<ImportButton />}
          />
        ) : (
          <View style={s.grid}>
            {quick.map((c) => (
              <Pressable key={c.id} style={({ pressed }) => [s.quick, pressed && { opacity: 0.7 }]} onPress={() => open(c.id)}>
                <CollectionCover col={c} lib={lib} size={56} radius={0} />
                <Text style={s.quickText} numberOfLines={2}>
                  {c.title}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </LinearGradient>

      <View style={{ paddingHorizontal: 16 }}>
        {recent.length > 0 && (
          <>
            <SectionTitle>Écoutés récemment</SectionTitle>
            <Shelf ids={recent} />
          </>
        )}
        {added.length > 0 && (
          <>
            <SectionTitle>Ajoutés récemment</SectionTitle>
            <Shelf ids={added} />
          </>
        )}
        {artists.length > 0 && (
          <>
            <SectionTitle>Tes artistes</SectionTitle>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
              {artists.map((a) => (
                <Pressable key={a.id} style={{ width: 120, alignItems: 'center' }} onPress={() => open(a.id)}>
                  <CollectionCover col={a} lib={lib} size={120} />
                  <Text style={[s.cardTitle, { textAlign: 'center' }]} numberOfLines={1}>
                    {a.title}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </>
        )}
      </View>
    </ScrollView>
  );
}

function Shelf({ ids }: { ids: string[] }) {
  const lib = useLibrary();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
      {ids.map((id, i) => {
        const t = lib.tracks[id];
        return (
          <Pressable key={id} style={{ width: 140 }} onPress={() => playList(ids, i)}>
            <TrackCover track={t} size={140} />
            <Text style={s.cardTitle} numberOfLines={1}>
              {t.title}
            </Text>
            <Text style={s.cardSub} numberOfLines={1}>
              {t.artist}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  hero: { paddingHorizontal: 16, paddingBottom: 8 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  h1: { color: C.text, fontSize: 26, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quick: { width: '48.6%', flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 6, overflow: 'hidden' },
  quickText: { flex: 1, color: C.text, fontSize: 13, fontWeight: '700', paddingRight: 6 },
  cardTitle: { color: C.text, fontSize: 13, fontWeight: '600', marginTop: 8 },
  cardSub: { color: C.sub, fontSize: 12, marginTop: 2 },
});
