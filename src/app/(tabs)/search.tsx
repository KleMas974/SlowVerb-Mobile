// Rechercher: instant search through titles, artists, albums and playlists.
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { groupBy, resolveCollection, useLibrary } from '../../lib/library';
import { playList, usePlayer, currentTrack } from '../../audio/player';
import { OnlineTrack, remember, searchAudius, trendingAudius } from '../../lib/audius';
import { CollectionCover, TrackCover } from '../../ui/Cover';
import { TrackRow } from '../../ui/TrackRow';
import { openTrackMenu } from '../../ui/Sheets';
import { looksLikeLink, runLinkImport } from '../../ui/useImport';
import { BOTTOM_SPACE } from '../../ui/common';
import { C, themed, colorsFor } from '../../ui/theme';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const open = (id: string) => router.push(`/collection/${encodeURIComponent(id)}`);

type Item = { type: 'header'; label: string } | { type: 'track'; id: string } | { type: 'col'; id: string } | { type: 'online'; index: number } | { type: 'link' };

export default function Search() {
  const lib = useLibrary();
  usePlayer();
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState('');
  const cur = currentTrack();

  const items = useMemo<Item[]>(() => {
    const n = norm(q.trim());
    if (!n) return [];
    const words = n.split(/\s+/);
    const hit = (s: string) => words.every((w) => norm(s).includes(w));
    const tracks = lib.trackOrder.filter((id) => {
      const t = lib.tracks[id];
      return hit(`${t.title} ${t.artist} ${t.album}`);
    });
    const artists = groupBy(lib, 'artist').filter((a) => hit(a.name));
    const albums = groupBy(lib, 'album').filter((a) => hit(a.name));
    const pls = lib.playlists.filter((p) => hit(p.name));
    const out: Item[] = [];
    if (tracks.length) out.push({ type: 'header', label: 'Titres' }, ...tracks.slice(0, 30).map((id) => ({ type: 'track' as const, id })));
    if (artists.length) out.push({ type: 'header', label: 'Artistes' }, ...artists.map((a) => ({ type: 'col' as const, id: 'artist:' + a.name })));
    if (albums.length) out.push({ type: 'header', label: 'Albums' }, ...albums.map((a) => ({ type: 'col' as const, id: 'album:' + a.name })));
    if (pls.length) out.push({ type: 'header', label: 'Playlists' }, ...pls.map((p) => ({ type: 'col' as const, id: 'pl:' + p.id })));
    return out;
  }, [q, lib]);

  // ---------- online (Audius) ----------
  const [online, setOnline] = useState<OnlineTrack[]>([]);
  const [onlineState, setOnlineState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [trending, setTrending] = useState<OnlineTrack[]>([]);

  useEffect(() => {
    const ctl = new AbortController();
    trendingAudius(ctl.signal).then(setTrending).catch(() => {});
    return () => ctl.abort();
  }, []);

  useEffect(() => {
    const query = q.trim();
    setOnline([]);
    if (query.length < 2 || looksLikeLink(query)) return setOnlineState('idle');
    setOnlineState('loading');
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      searchAudius(query, ctl.signal)
        .then((r) => {
          setOnline(r);
          setOnlineState('idle');
        })
        .catch((e) => {
          if (e?.name !== 'AbortError') setOnlineState('error');
        });
    }, 450);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q]);

  const playOnline = (list: OnlineTrack[], i: number) => playList(remember(list), i);

  const allItems = useMemo<Item[]>(() => {
    if (!q.trim()) return [];
    if (looksLikeLink(q)) return [{ type: 'link' }];
    const out = [...items];
    if (online.length || onlineState !== 'idle') out.push({ type: 'header', label: 'En ligne · gratuit (Audius)' });
    online.forEach((t, i) => out.push({ type: 'online', index: i }));
    return out;
  }, [items, online, onlineState, q]);

  const trackIds = useMemo(() => items.filter((i) => i.type === 'track').map((i) => (i as { id: string }).id), [items]);

  const browse = useMemo(() => {
    const cols = [resolveCollection(lib, 'liked')!, resolveCollection(lib, 'all')!];
    groupBy(lib, 'album')
      .slice(0, 8)
      .forEach((a) => cols.push(resolveCollection(lib, 'album:' + a.name)!));
    return cols.filter((c) => c.trackIds.length);
  }, [lib]);

  return (
    <View style={{ flex: 1, paddingTop: insets.top + 12 }}>
      <View style={{ paddingHorizontal: 16 }}>
        <Text style={s.h1}>Rechercher</Text>
        <View style={s.box}>
          <Ionicons name="search" size={20} color="#222" />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Que veux-tu écouter ?"
            placeholderTextColor="#666"
            style={s.input}
            autoCorrect={false}
            clearButtonMode="while-editing"
            returnKeyType="search"
          />
        </View>
      </View>

      {q.trim() ? (
        <FlatList
          key="results"
          data={allItems}
          keyExtractor={(it, i) => (it.type === 'link' ? 'link' : it.type === 'header' ? 'h' + it.label : it.type === 'online' ? 'o' + online[it.index]?.id : it.id + i)}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: BOTTOM_SPACE }}
          keyboardDismissMode="on-drag"
          ListEmptyComponent={<Text style={s.none}>Aucun résultat pour « {q} ».</Text>}
          ListFooterComponent={
            onlineState === 'loading' ? (
              <ActivityIndicator color={C.sub} style={{ marginTop: 16 }} />
            ) : onlineState === 'error' ? (
              <Text style={s.none}>Recherche en ligne indisponible (pas de connexion ?)</Text>
            ) : undefined
          }
          renderItem={({ item }) => {
            if (item.type === 'header') return <Text style={s.section}>{item.label}</Text>;
            if (item.type === 'link')
              return (
                <Pressable style={s.linkCard} onPress={() => runLinkImport(q).then(() => setQ(''))}>
                  <Ionicons name="link" size={22} color={C.onAccent} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.linkTitle}>Ajouter depuis ce lien</Text>
                    <Text style={s.linkSub} numberOfLines={1}>{q.trim()}</Text>
                  </View>
                </Pressable>
              );
            if (item.type === 'online') {
              const t = online[item.index];
              return (
                <TrackRow
                  track={t}
                  active={cur?.id === t.id}
                  liked={lib.liked.includes(t.id)}
                  onPress={() => playOnline(online, item.index)}
                  onMenu={() => {
                    remember([t]);
                    openTrackMenu(t.id);
                  }}
                />
              );
            }
            if (item.type === 'track') {
              const t = lib.tracks[item.id];
              return <TrackRow track={t} active={cur?.id === t.id} liked={lib.liked.includes(t.id)} onPress={() => playList(trackIds, trackIds.indexOf(t.id))} />;
            }
            const c = resolveCollection(lib, item.id);
            if (!c) return null;
            return (
              <Pressable style={s.colRow} onPress={() => open(c.id)}>
                <CollectionCover col={c} lib={lib} size={48} radius={c.kind === 'artist' ? 24 : 4} />
                <View style={{ flex: 1 }}>
                  <Text style={s.colTitle} numberOfLines={1}>
                    {c.title}
                  </Text>
                  <Text style={s.colSub}>
                    {c.subtitle} · {c.trackIds.length} titre{c.trackIds.length > 1 ? 's' : ''}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      ) : (
        <FlatList
          key="browse"
          data={browse}
          numColumns={2}
          keyExtractor={(c) => c.id}
          ListHeaderComponent={
            <View>
              {trending.length > 0 && (
                <>
                  <Text style={[s.section, { marginTop: 18 }]}>Tendances gratuites</Text>
                  <Text style={s.hint}>Sons libres d’écoute publiés par les artistes sur Audius</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                    {trending.map((t, i) => (
                      <Pressable key={t.id} style={{ width: 130 }} onPress={() => playOnline(trending, i)}>
                        <TrackCover track={t} size={130} />
                        <Text style={s.cardTitle} numberOfLines={1}>
                          {t.title}
                        </Text>
                        <Text style={s.colSub} numberOfLines={1}>
                          {t.artist}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </>
              )}
              {browse.length > 0 && <Text style={[s.section, { marginTop: 22 }]}>Parcourir</Text>}
            </View>
          }
          columnWrapperStyle={{ gap: 10 }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: BOTTOM_SPACE, gap: 10 }}
          renderItem={({ item: c }) => {
            const [a, b] = c.kind === 'liked' ? (['#8b5cf6', '#3b1d8f'] as const) : colorsFor(c.title);
            return (
              <Pressable style={{ flex: 1 }} onPress={() => open(c.id)}>
                <LinearGradient colors={[a, b]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.tile}>
                  <Text style={s.tileText} numberOfLines={2}>
                    {c.title}
                  </Text>
                  <View style={s.tileArt}>
                    <CollectionCover col={c} lib={lib} size={64} radius={4} />
                  </View>
                </LinearGradient>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const s = themed(() => ({
  h1: { color: C.text, fontSize: 26, fontWeight: '800', marginBottom: 14 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 12 },
  input: { flex: 1, paddingVertical: 12, fontSize: 15, color: '#111' },
  section: { color: C.text, fontSize: 18, fontWeight: '800', marginTop: 20, marginBottom: 6 },
  none: { color: C.sub, textAlign: 'center', marginTop: 40 },
  linkCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.accent, borderRadius: 10, padding: 14, marginTop: 16 },
  linkTitle: { color: C.onAccent, fontWeight: '800', fontSize: 15 },
  linkSub: { color: '#2a1f4a', fontSize: 12, marginTop: 2 },
  hint: { color: C.sub, fontSize: 12, marginTop: -2, marginBottom: 10 },
  cardTitle: { color: C.text, fontSize: 13, fontWeight: '600', marginTop: 8 },
  colRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  colTitle: { color: C.text, fontSize: 15, fontWeight: '500' },
  colSub: { color: C.sub, fontSize: 13, marginTop: 2 },
  tile: { height: 100, borderRadius: 8, padding: 12, overflow: 'hidden' },
  tileText: { color: '#fff', fontWeight: '800', fontSize: 16, width: '70%' },
  tileArt: { position: 'absolute', right: -10, bottom: -6, transform: [{ rotate: '25deg' }] },
}));
