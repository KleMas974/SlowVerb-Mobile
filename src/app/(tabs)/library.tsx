// Bibliothèque: playlists, artists, albums — list or grid, with quick play buttons.
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { FadeIn, PressableScale } from '../../ui/motion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Collection, createPlaylist, groupBy, resolveCollection, useLibrary } from '../../lib/library';
import { playList, usePlayer } from '../../audio/player';
import { engine } from '../../audio/engine';
import { Avatar } from '../../ui/Avatar';
import { CollectionCover } from '../../ui/Cover';
import { openPlaylistMenu, openPrompt } from '../../ui/Sheets';
import { PinnedRow } from '../../ui/Pinned';
import { runImport, runLinkImport } from '../../ui/useImport';
import { BOTTOM_SPACE, EmptyState, FilterBar, IconButton, ImportButton, matches } from '../../ui/common';
import { TrackRow } from '../../ui/TrackRow';
import { currentTrack } from '../../audio/player';
import { C, themed } from '../../ui/theme';

type Filter = 'all' | 'playlists' | 'artists' | 'albums';
type Sort = 'recent' | 'alpha';

const open = (id: string) => router.push(`/collection/${encodeURIComponent(id)}`);

export default function Library() {
  const lib = useLibrary();
  const player = usePlayer();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [grid, setGrid] = useState(false);
  const [q, setQ] = useState('');
  const searching = q.trim().length > 0;

  const items = useMemo(() => {
    const pls = lib.playlists.map((p) => ({ col: resolveCollection(lib, 'pl:' + p.id)!, at: p.updatedAt }));
    const latest = (ids: string[]) => Math.max(0, ...ids.map((id) => lib.tracks[id]?.addedAt ?? 0));
    const artists = groupBy(lib, 'artist').map((a) => {
      const col = resolveCollection(lib, 'artist:' + a.name)!;
      return { col, at: latest(col.trackIds) };
    });
    const albums = groupBy(lib, 'album').map((a) => {
      const col = resolveCollection(lib, 'album:' + a.name)!;
      return { col, at: latest(col.trackIds) };
    });
    let list: { col: Collection; at: number }[] = [];
    if (filter === 'all' || filter === 'playlists') list.push(...pls);
    if (filter === 'all' || filter === 'artists') list.push(...artists);
    if (filter === 'albums') list.push(...albums);
    list = sort === 'alpha' ? list.sort((a, b) => a.col.title.localeCompare(b.col.title)) : list.sort((a, b) => b.at - a.at);
    // Pinned on top, like streaming apps: liked songs + all songs
    const pinned: Collection[] = [];
    if (filter === 'all' || filter === 'playlists') pinned.push(resolveCollection(lib, 'liked')!);
    if (filter === 'all') pinned.push(resolveCollection(lib, 'all')!);
    const all = [...pinned, ...list.map((x) => x.col)];
    return searching ? all.filter((c) => matches(q, `${c.title} ${c.subtitle ?? ''}`)) : all;
  }, [lib, filter, sort, q, searching]);
  // While typing: her songs that match too (title, artist, album).
  const songs = useMemo(
    () => (searching ? lib.trackOrder.filter((id) => { const t = lib.tracks[id]; return t && matches(q, `${t.title} ${t.artist} ${t.album}`); }).slice(0, 60) : []),
    [lib, q, searching],
  );
  type Row = { kind: 'col'; c: Collection } | { kind: 'head'; label: string } | { kind: 'song'; id: string };
  const rows: Row[] = searching
    ? [
        ...items.map((c) => ({ kind: 'col' as const, c })),
        ...(songs.length ? [{ kind: 'head' as const, label: 'Titres' }, ...songs.map((id) => ({ kind: 'song' as const, id }))] : []),
      ]
    : items.map((c) => ({ kind: 'col' as const, c }));
  const cur = currentTrack();
  const showGrid = grid && !searching;

  const newPlaylist = () =>
    openPrompt('Nom de la playlist', 'Créer', (name) => {
      const p = createPlaylist(name);
      open('pl:' + p.id);
    });

  const playCol = (c: Collection) => {
    if (player.sourceId === c.id && engine.playing) return engine.pause();
    if (player.sourceId === c.id) return engine.play();
    if (c.trackIds.length) playList(c.trackIds, 0, { sourceId: c.id });
  };

  const menu = (c: Collection) => (c.kind === 'playlist' ? openPlaylistMenu(c.id.slice(3)) : open(c.id));
  const removePl = menu; // long press = the playlist menu (pin, frame, rename, delete)
  const pinnedIds = new Set(lib.playlists.filter((p) => p.pin).map((p) => 'pl:' + p.id));

  const cell = (width - 16 * 2 - 12) / 2;
  const label = (c: Collection) =>
    c.kind === 'artist' ? 'Artiste' : `${c.kind === 'playlist' || c.kind === 'liked' ? 'Playlist' : c.kind === 'album' ? 'Album' : 'Tous tes sons'} · ${c.trackIds.length} titre${c.trackIds.length > 1 ? 's' : ''}`;

  return (
    <View style={{ flex: 1, paddingTop: insets.top + 10 }}>
      <View style={s.head}>
        <Avatar size={38} />
        <Text style={s.h1} numberOfLines={1}>
          Ta bibliothèque
        </Text>
        <IconButton icon="search" size={26} onPress={() => router.navigate('/search')} />
        <IconButton
          icon="add"
          size={32}
          onPress={() =>
            openPrompt('Coller un lien', 'Ajouter', runLinkImport, undefined, 'Lien YouTube, Spotify, Deezer, SoundCloud…')
          }
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={s.chips}>
        {(
          [
            ['all', 'Tout'],
            ['playlists', 'Playlists'],
            ['artists', 'Artistes'],
            ['albums', 'Albums'],
          ] as const
        ).map(([k, l]) => (
          <PressableScale key={k} onPress={() => setFilter(k)} style={[s.pill, filter === k && s.pillOn]}>
            <Text style={[s.pillText, filter === k && { color: '#0b0b10' }]}>{l}</Text>
          </PressableScale>
        ))}
      </ScrollView>

      <View style={s.tools}>
        <PressableScale style={s.sort} onPress={() => setSort(sort === 'recent' ? 'alpha' : 'recent')} hitSlop={8}>
          <Ionicons name="swap-vertical" size={18} color={C.text} />
          <Text style={s.sortText}>{sort === 'recent' ? 'Ajouté récemment' : 'Ordre alphabétique'}</Text>
        </PressableScale>
        <View style={{ flexDirection: 'row', gap: 18, alignItems: 'center' }}>
          <IconButton icon="add-circle" size={26} color={C.accent} onPress={newPlaylist} />
          <IconButton icon="cloud-download-outline" size={22} color={C.text} onPress={runImport} />
          <IconButton icon="desktop-outline" size={21} color={C.text} onPress={() => router.push('/pc')} />
          <IconButton icon={grid ? 'list' : 'grid'} size={20} color={C.text} onPress={() => setGrid(!grid)} />
        </View>
      </View>

      {(lib.trackOrder.length > 0 || lib.playlists.length > 0) && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 10 }}>
          <FilterBar value={q} onChange={setQ} placeholder="Chercher dans ta bibliothèque" />
        </View>
      )}

      {!lib.trackOrder.length && !lib.playlists.length ? (
        <EmptyState icon="library-outline" title="Ta bibliothèque est vide" text="Importe des sons ou colle un lien avec le +." action={<ImportButton />} />
      ) : (
        <FlatList
          key={`${showGrid ? 'grid' : 'list'}-${filter}-${sort}`}
          data={rows}
          numColumns={showGrid ? 2 : 1}
          columnWrapperStyle={showGrid ? { gap: 12 } : undefined}
          keyExtractor={(r) => (r.kind === 'col' ? r.c.id : r.kind === 'song' ? 's:' + r.id : 'h:' + r.label)}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: BOTTOM_SPACE, gap: showGrid ? 16 : 0 }}
          ListHeaderComponent={!searching && (filter === 'all' || filter === 'playlists') ? <PinnedRow lib={lib} /> : undefined}
          ListEmptyComponent={searching ? <Text style={s.none}>Rien pour « {q.trim()} » dans ta bibliothèque.</Text> : undefined}
          ListFooterComponent={
            showGrid || searching ? undefined : (
              <PressableScale style={s.row} onPress={newPlaylist}>
                <View style={s.plus}>
                  <Ionicons name="add" size={30} color={C.text} />
                </View>
                <Text style={s.title}>Créer une playlist</Text>
              </PressableScale>
            )
          }
          renderItem={({ item: r, index }) => {
            if (r.kind === 'head') return <Text style={s.section}>{r.label}</Text>;
            if (r.kind === 'song') {
              const t = lib.tracks[r.id];
              return <TrackRow track={t} active={cur?.id === t.id} liked={lib.liked.includes(t.id)} onPress={() => playList(songs, songs.indexOf(r.id))} />;
            }
            const c = r.c;
            const round = c.kind === 'artist';
            const active = player.sourceId === c.id && engine.playing;
            if (showGrid) {
              return (
                <FadeIn index={index}>
                <PressableScale style={{ width: cell }} onPress={() => open(c.id)} onLongPress={() => c.kind === 'playlist' && removePl(c)}>
                  <CollectionCover col={c} lib={lib} size={cell} radius={round ? cell / 2 : 8} />
                  <Text style={[s.title, { marginTop: 8, textAlign: round ? 'center' : 'left' }]} numberOfLines={1}>
                    {c.title}
                  </Text>
                  <Text style={[s.sub, { textAlign: round ? 'center' : 'left' }]} numberOfLines={1}>
                    {label(c)}
                  </Text>
                </PressableScale>
                </FadeIn>
              );
            }
            return (
              <FadeIn index={index}>
              <PressableScale style={[s.row]} onPress={() => open(c.id)} onLongPress={() => c.kind === 'playlist' && removePl(c)}>
                <CollectionCover col={c} lib={lib} size={64} radius={round ? 32 : 8} />
                <View style={{ flex: 1 }}>
                  <Text style={[s.title, active && { color: C.accent }]} numberOfLines={1}>
                    {c.title}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 }}>
                    {(c.kind === 'liked' || c.kind === 'all' || pinnedIds.has(c.id)) && <Ionicons name="pin" size={13} color={C.accent} />}
                    <Text style={s.sub} numberOfLines={1}>
                      {label(c)}
                    </Text>
                  </View>
                </View>
                {c.trackIds.length > 0 && (
                  <PressableScale onPress={() => playCol(c)} hitSlop={6} style={s.play}>
                    <Ionicons name={active ? 'pause' : 'play'} size={22} color={C.onAccent} style={{ marginLeft: active ? 0 : 3 }} />
                  </PressableScale>
                )}
                <PressableScale onPress={() => (c.kind === 'playlist' ? menu(c) : open(c.id))} onLongPress={() => c.kind === 'playlist' && removePl(c)} hitSlop={10}>
                  <Ionicons name="ellipsis-vertical" size={20} color={C.text} />
                </PressableScale>
              </PressableScale>
              </FadeIn>
            );
          }}
        />
      )}
    </View>
  );
}

const s = themed(() => ({
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16 },
  h1: { flex: 1, color: C.text, fontSize: 25, fontWeight: '800' },
  chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 14 },
  pill: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 20, backgroundColor: C.cardHi, borderWidth: 1, borderColor: C.line },
  pillOn: { backgroundColor: C.text, borderColor: C.text },
  pillText: { color: C.text, fontWeight: '600', fontSize: 14 },
  tools: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 10 },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sortText: { color: C.text, fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 7 },
  title: { color: C.text, fontSize: 16, fontWeight: '600' },
  sub: { color: C.sub, fontSize: 13 },
  play: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
  none: { color: C.sub, textAlign: 'center', marginTop: 30 },
  section: { color: C.text, fontSize: 18, fontWeight: '800', marginTop: 18, marginBottom: 4 },
  plus: { width: 64, height: 64, borderRadius: 8, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
}));
