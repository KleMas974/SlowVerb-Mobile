// Accueil: avatar + filters, 2-column quick grid, "ton année" banner, shelves.
import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { FadeIn, PressableScale } from '../../ui/motion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Collection, resolveCollection, useLibrary } from '../../lib/library';
import { playList } from '../../audio/player';
import { Avatar } from '../../ui/Avatar';
import { CollectionCover, TrackCover } from '../../ui/Cover';
import { BOTTOM_SPACE, EmptyState, ImportButton, SectionTitle } from '../../ui/common';
import { C, mix, themed } from '../../ui/theme';
import { SonDuJour } from '../../ui/Together';

const open = (id: string) => router.push(`/collection/${encodeURIComponent(id)}`);
type Filter = 'all' | 'music' | 'playlists';

export default function Home() {
  const lib = useLibrary();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<Filter>('all');

  // Most listened artists (plays count triple vs. just having songs)
  const artists = useMemo(() => {
    const score = new Map<string, number>();
    lib.trackOrder.forEach((id) => score.set(lib.tracks[id].artist, (score.get(lib.tracks[id].artist) ?? 0) + 1));
    lib.plays.forEach((p) => {
      const a = lib.tracks[p.trackId]?.artist;
      if (a) score.set(a, (score.get(a) ?? 0) + 3);
    });
    return [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name]) => resolveCollection(lib, 'artist:' + name)!);
  }, [lib]);

  const quick = useMemo(() => {
    const cols: Collection[] = [];
    const liked = resolveCollection(lib, 'liked');
    const playlists = [...lib.playlists].sort((a, b) => b.updatedAt - a.updatedAt).map((p) => resolveCollection(lib, 'pl:' + p.id)!);
    if (filter !== 'music' && liked && liked.trackIds.length) cols.push(liked);
    if (filter !== 'music') cols.push(...playlists);
    if (filter !== 'playlists') cols.push(...artists.slice(0, 4));
    if (cols.length < 8 && lib.trackOrder.length && filter !== 'playlists') cols.push(resolveCollection(lib, 'all')!);
    return cols.slice(0, 8);
  }, [lib, filter, artists]);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = lib.plays.length - 1; i >= 0 && out.length < 12; i--) {
      const id = lib.plays[i].trackId;
      if (!seen.has(id) && lib.tracks[id]) seen.add(id), out.push(id);
    }
    return out;
  }, [lib]);

  const minutes = useMemo(() => {
    const from = new Date(new Date().getFullYear(), 0, 1).getTime();
    return Math.round(lib.plays.filter((p) => p.at >= from).reduce((a, p) => a + p.seconds, 0) / 60);
  }, [lib]);

  const added = lib.trackOrder.slice(0, 12);
  const year = new Date().getFullYear();

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingTop: insets.top + 10, paddingBottom: BOTTOM_SPACE }}>
      <View style={s.top}>
        <Avatar size={38} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flex: 1 }}>
          {(
            [
              ['all', 'Tout'],
              ['music', 'Musique'],
              ['playlists', 'Playlists'],
            ] as const
          ).map(([k, label]) => (
            <PressableScale key={k} onPress={() => setFilter(k)} style={[s.pill, filter === k && s.pillOn]}>
              <Text style={[s.pillText, filter === k && { color: '#0b0b10' }]}>{label}</Text>
            </PressableScale>
          ))}
        </ScrollView>
        <ImportButton compact />
      </View>

      {!lib.trackOrder.length ? (
        <EmptyState
          icon="musical-notes"
          title="Bienvenue sur MariRiRi"
          text={'Importe tes sons depuis Fichiers, ou colle un lien YouTube / Spotify dans Recherche.\nEnsuite : playlists, slowed + reverb, et tes stats.'}
          action={<ImportButton />}
        />
      ) : (
        <>
          <FadeIn style={s.grid}>
            {quick.map((c) => (
              <PressableScale key={c.id} style={[s.quick]} onPress={() => open(c.id)}>
                <CollectionCover col={c} lib={lib} size={58} radius={0} />
                <Text style={s.quickText} numberOfLines={2}>
                  {c.kind === 'artist' ? `Mix ${c.title}` : c.title}
                </Text>
              </PressableScale>
            ))}
          </FadeIn>

          <SonDuJour />

          {/* "Ton année" banner → Profil (live stats) */}
          <FadeIn index={3}>
          <PressableScale onPress={() => router.navigate('/stats')} style={[{ marginHorizontal: 16, marginTop: 24 }]}>
            <LinearGradient colors={[C.accent, mix(C.accent, '#000000', 0.55)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.banner}>
              <Text style={[s.bannerKicker, { color: C.onAccent }]}>MARIRIRI · EN DIRECT</Text>
              <Text style={[s.bannerTitle, { color: C.onAccent }]}>Ton {year}.</Text>
              <Text style={[s.bannerTitle, { color: C.onAccent, opacity: 0.85 }]}>En boucle.</Text>
              <Text style={[s.bannerText, { color: C.onAccent }]}>
                {minutes > 0 ? `${minutes} min écoutées cette année. Tes tops t'attendent.` : 'Tes artistes et sons préférés, en temps réel.'}
              </Text>
              <Text style={s.bannerBig}>{String(year).slice(2)}</Text>
              <View style={[s.bannerBtn, { backgroundColor: C.onAccent }]}>
                <Text style={{ color: C.accent, fontWeight: '800' }}>Voir mes stats</Text>
                <Ionicons name="arrow-forward" size={16} color={C.accent} />
              </View>
            </LinearGradient>
          </PressableScale>
          </FadeIn>

          <FadeIn index={6} style={{ paddingHorizontal: 16 }}>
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
                    <PressableScale key={a.id} style={{ width: 120, alignItems: 'center' }} onPress={() => open(a.id)}>
                      <CollectionCover col={a} lib={lib} size={120} />
                      <Text style={[s.cardTitle, { textAlign: 'center' }]} numberOfLines={1}>
                        {a.title}
                      </Text>
                    </PressableScale>
                  ))}
                </ScrollView>
              </>
            )}
          </FadeIn>
        </>
      )}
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
          <PressableScale key={id} style={{ width: 140 }} onPress={() => playList(ids, i)}>
            <TrackCover track={t} size={140} radius={8} />
            <Text style={s.cardTitle} numberOfLines={1}>
              {t.title}
            </Text>
            <Text style={s.cardSub} numberOfLines={1}>
              {t.artist}
            </Text>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const s = themed(() => ({
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, marginBottom: 16 },
  pill: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 20, backgroundColor: C.cardHi, borderWidth: 1, borderColor: C.line },
  pillOn: { backgroundColor: C.text, borderColor: C.text },
  pillText: { color: C.text, fontWeight: '600', fontSize: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },
  quick: { width: '48.8%', flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderRadius: 8, overflow: 'hidden' },
  quickText: { flex: 1, color: C.text, fontSize: 14, fontWeight: '700', paddingRight: 6 },
  banner: { borderRadius: 20, padding: 20, minHeight: 210, overflow: 'hidden' },
  bannerKicker: { fontSize: 12, fontWeight: '800', letterSpacing: 1, marginBottom: 8 },
  bannerTitle: { fontSize: 34, fontWeight: '900', lineHeight: 38 },
  bannerText: { fontSize: 14, fontWeight: '600', marginTop: 12, maxWidth: '65%', opacity: 0.9 },
  bannerBig: { position: 'absolute', right: -6, bottom: -30, fontSize: 150, fontWeight: '900', color: 'rgba(0,0,0,0.18)' },
  bannerBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, marginTop: 16 },
  cardTitle: { color: C.text, fontSize: 13, fontWeight: '600', marginTop: 8 },
  cardSub: { color: C.sub, fontSize: 12, marginTop: 2 },
}));
