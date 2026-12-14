// Rechercher: instant search through titles, artists, albums and playlists.
import { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { groupBy, resolveCollection, useLibrary } from '../../lib/library';
import { playList, usePlayer, currentTrack } from '../../audio/player';
import { CollectionCover } from '../../ui/Cover';
import { TrackRow } from '../../ui/TrackRow';
import { BOTTOM_SPACE } from '../../ui/common';
import { C, colorsFor } from '../../ui/theme';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const open = (id: string) => router.push(`/collection/${encodeURIComponent(id)}`);

type Item = { type: 'header'; label: string } | { type: 'track'; id: string } | { type: 'col'; id: string };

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
            placeholder="Titres, artistes, albums ou playlists"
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
          data={items}
          keyExtractor={(it, i) => (it.type === 'header' ? 'h' + it.label : it.id + i)}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: BOTTOM_SPACE }}
          keyboardDismissMode="on-drag"
          ListEmptyComponent={<Text style={s.none}>Aucun résultat pour « {q} » dans ta bibliothèque.</Text>}
          renderItem={({ item }) => {
            if (item.type === 'header') return <Text style={s.section}>{item.label}</Text>;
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
          data={browse}
          numColumns={2}
          keyExtractor={(c) => c.id}
          ListHeaderComponent={browse.length ? <Text style={[s.section, { marginTop: 18 }]}>Parcourir</Text> : undefined}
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

const s = StyleSheet.create({
  h1: { color: C.text, fontSize: 26, fontWeight: '800', marginBottom: 14 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 12 },
  input: { flex: 1, paddingVertical: 12, fontSize: 15, color: '#111' },
  section: { color: C.text, fontSize: 18, fontWeight: '800', marginTop: 20, marginBottom: 6 },
  none: { color: C.sub, textAlign: 'center', marginTop: 40 },
  colRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  colTitle: { color: C.text, fontSize: 15, fontWeight: '500' },
  colSub: { color: C.sub, fontSize: 13, marginTop: 2 },
  tile: { height: 100, borderRadius: 8, padding: 12, overflow: 'hidden' },
  tileText: { color: '#fff', fontWeight: '800', fontSize: 16, width: '70%' },
  tileArt: { position: 'absolute', right: -10, bottom: -6, transform: [{ rotate: '25deg' }] },
});
