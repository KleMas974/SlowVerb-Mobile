// Bibliothèque: playlists, artists, albums, all songs.
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Collection, createPlaylist, groupBy, resolveCollection, useLibrary } from '../../lib/library';
import { CollectionCover } from '../../ui/Cover';
import { openPrompt } from '../../ui/Sheets';
import { runLinkImport } from '../../ui/useImport';
import { BOTTOM_SPACE, Chip, EmptyState, IconButton, ImportButton } from '../../ui/common';
import { C } from '../../ui/theme';

type Filter = 'playlists' | 'artists' | 'albums';

const open = (id: string) => router.push(`/collection/${encodeURIComponent(id)}`);

export default function Library() {
  const lib = useLibrary();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<Filter | null>(null);

  const items = useMemo(() => {
    const out: Collection[] = [];
    if (!filter || filter === 'playlists') {
      out.push(resolveCollection(lib, 'liked')!);
      lib.playlists.forEach((p) => out.push(resolveCollection(lib, 'pl:' + p.id)!));
    }
    if (!filter || filter === 'artists') groupBy(lib, 'artist').forEach((a) => out.push(resolveCollection(lib, 'artist:' + a.name)!));
    if (filter === 'albums') groupBy(lib, 'album').forEach((a) => out.push(resolveCollection(lib, 'album:' + a.name)!));
    if (!filter) out.splice(1, 0, resolveCollection(lib, 'all')!);
    return out;
  }, [lib, filter]);

  const newPlaylist = () =>
    openPrompt('Nom de la playlist', 'Créer', (name) => {
      const p = createPlaylist(name);
      open('pl:' + p.id);
    });

  return (
    <View style={{ flex: 1, paddingTop: insets.top + 12 }}>
      <View style={s.head}>
        <Text style={s.h1}>Bibliothèque</Text>
        <View style={{ flexDirection: 'row', gap: 18, alignItems: 'center' }}>
          <IconButton icon="desktop-outline" onPress={() => router.push('/pc')} />
          <IconButton icon="link" onPress={() => openPrompt('Coller un lien', 'Ajouter', runLinkImport, undefined, 'Lien YouTube, Spotify, Deezer, SoundCloud…')} />
          <IconButton icon="musical-notes-outline" onPress={newPlaylist} />
          <ImportButton compact />
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.chips}>
        {filter && <Chip label="✕" onPress={() => setFilter(null)} />}
        <Chip label="Playlists" on={filter === 'playlists'} onPress={() => setFilter(filter === 'playlists' ? null : 'playlists')} />
        <Chip label="Artistes" on={filter === 'artists'} onPress={() => setFilter(filter === 'artists' ? null : 'artists')} />
        <Chip label="Albums" on={filter === 'albums'} onPress={() => setFilter(filter === 'albums' ? null : 'albums')} />
      </ScrollView>

      {!lib.trackOrder.length ? (
        <EmptyState icon="library-outline" title="Ta bibliothèque est vide" text="Importe des sons pour commencer." action={<ImportButton />} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: BOTTOM_SPACE }}
          ListFooterComponent={
            <Pressable style={s.row} onPress={newPlaylist}>
              <View style={s.plus}>
                <Text style={{ color: C.text, fontSize: 28, marginTop: -2 }}>+</Text>
              </View>
              <Text style={s.title}>Créer une playlist</Text>
            </Pressable>
          }
          renderItem={({ item: c }) => (
            <Pressable style={({ pressed }) => [s.row, pressed && { opacity: 0.6 }]} onPress={() => open(c.id)}>
              <CollectionCover col={c} lib={lib} size={64} radius={c.kind === 'artist' ? 32 : 4} />
              <View style={{ flex: 1 }}>
                <Text style={s.title} numberOfLines={1}>
                  {c.title}
                </Text>
                <Text style={s.sub} numberOfLines={1}>
                  {c.subtitle} · {c.trackIds.length} titre{c.trackIds.length > 1 ? 's' : ''}
                </Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  h1: { color: C.text, fontSize: 26, fontWeight: '800' },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  title: { color: C.text, fontSize: 16, fontWeight: '600' },
  sub: { color: C.sub, fontSize: 13, marginTop: 3 },
  plus: { width: 64, height: 64, borderRadius: 4, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
});
