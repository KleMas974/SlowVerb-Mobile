// Rechercher: her own library first, then YouTube Music songs and YouTube videos (one tap = add + play).
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Text, TextInput, View } from 'react-native';
import { FadeIn, PressableScale } from '../../ui/motion';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { getLibrary, groupBy, rememberTracks, resolveCollection, UNKNOWN_ALBUM, UNKNOWN_ARTIST, useLibrary } from '../../lib/library';
import { playList, usePlayer, currentTrack } from '../../audio/player';
import { linkFor, searchArtists, searchSongs, searchVideos, YtArtist, YtResult } from '../../lib/ytsearch';
import { CollectionCover } from '../../ui/Cover';
import { TrackRow } from '../../ui/TrackRow';
import { looksLikeLink, runLinkImport, useImportState } from '../../ui/useImport';
import { BOTTOM_SPACE } from '../../ui/common';
import { prefetchOnPC } from '../../lib/pc';
import { C, themed, colorsFor } from '../../ui/theme';

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const open = (id: string) => router.push(`/collection/${encodeURIComponent(id)}`);

type Item = { type: 'header'; label: string } | { type: 'track'; id: string } | { type: 'col'; id: string } | { type: 'yt'; r: YtResult } | { type: 'link' } | { type: 'artist'; a: YtArtist };

const libId = (r: YtResult) => `pc:${r.id}`;
const simple = (x: string) => norm(x).replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** The YouTube Music song that is this video (same title, same main artist). */
function audioVersion(v: YtResult, songs: YtResult[]) {
  const title = simple(v.title);
  const artist = simple(v.artist).split(' ')[0];
  return songs.find((s) => simple(s.title) === title && (!artist || simple(s.artist).includes(artist)));
}
const toSeconds = (d: string) => (d || '').split(':').reduce((a, x) => a * 60 + (Number(x) || 0), 0);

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

  // ---------- YouTube Music + YouTube ----------
  const [songs, setSongs] = useState<YtResult[]>([]);
  const [videos, setVideos] = useState<YtResult[]>([]);
  const [ytArtists, setYtArtists] = useState<YtArtist[]>([]);
  const [onlineState, setOnlineState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [adding, setAdding] = useState<string | null>(null);
  const imp = useImportState();

  useEffect(() => {
    const query = q.trim();
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      if (query.length < 2 || looksLikeLink(query)) {
        setSongs([]);
        setVideos([]);
        setYtArtists([]);
        setOnlineState('idle');
        return;
      }
      setOnlineState('loading');
      Promise.allSettled([searchSongs(query, ctl.signal), searchVideos(query, ctl.signal), searchArtists(query, ctl.signal)]).then(([a, b, c]) => {
        if (ctl.signal.aborted) return;
        setYtArtists(c.status === 'fulfilled' ? c.value.slice(0, 2) : []);
        setSongs(a.status === 'fulfilled' ? a.value : []);
        // The top result is very likely the one she wants: the PC starts fetching it now.
        const top = b.status === 'fulfilled' && b.value[0] ? b.value[0] : a.status === 'fulfilled' ? a.value[0] : undefined;
        // Only once she stopped typing for a moment, so we don't fetch half-typed searches.
        if (top && !getLibrary().tracks[libId(top)]) setTimeout(() => !ctl.signal.aborted && prefetchOnPC(linkFor(top)), 1500);
        setVideos(b.status === 'fulfilled' ? b.value : []);
        setOnlineState(a.status === 'rejected' && b.status === 'rejected' ? 'error' : 'idle');
      });
    }, 400);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q]);

  // Tap: play it right away. The PC fetches the song (first time only) and the phone streams it:
  // nothing is downloaded on the iPhone and it isn't added to the library (⋯ → Ajouter… for that).
  const pick = (picked: YtResult) => {
    // A music video often has an intro / outro: play the song's audio version when YouTube Music has it
    // (clean sound, and the synced lyrics match it).
    const r = picked.kind === 'video' ? audioVersion(picked, songs) ?? picked : picked;
    if (getLibrary().tracks[libId(r)]) return playList([libId(r)], 0);
    const link = linkFor(r);
    const id = `lz:${link}`;
    if (!getLibrary().tracks[id]) {
      rememberTracks([
        { id, title: r.title, artist: r.artist || UNKNOWN_ARTIST, album: r.album || UNKNOWN_ALBUM, duration: toSeconds(r.duration), file: '', art: r.thumb, addedAt: Date.now(), source: 'lazy', lazy: { url: link } },
      ]);
    }
    playList([id], 0);
  };

  const allItems = useMemo<Item[]>(() => {
    if (!q.trim()) return [];
    if (looksLikeLink(q)) return [{ type: 'link' }];
    const out = [...items];
    // YouTube first (what she knows), then the clean audio versions and artists from YouTube Music.
    if (videos.length) out.push({ type: 'header', label: 'YouTube' }, ...videos.map((r) => ({ type: 'yt' as const, r })));
    if (songs.length) out.push({ type: 'header', label: 'Titres audio · YouTube Music' }, ...songs.slice(0, 8).map((r) => ({ type: 'yt' as const, r })));
    if (ytArtists.length) out.push({ type: 'header', label: 'Artistes' }, ...ytArtists.map((a) => ({ type: 'artist' as const, a })));
    return out;
  }, [items, songs, videos, ytArtists, q]);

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
          keyExtractor={(it, i) => (it.type === 'link' ? 'link' : it.type === 'header' ? 'h' + it.label : it.type === 'yt' ? it.r.kind + it.r.id : it.type === 'artist' ? 'a' + it.a.browseId : it.id + i)}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: BOTTOM_SPACE }}
          keyboardDismissMode="on-drag"
          ListEmptyComponent={onlineState === 'loading' ? undefined : <Text style={s.none}>Aucun résultat pour « {q} ».</Text>}
          ListFooterComponent={
            onlineState === 'loading' ? (
              <ActivityIndicator color={C.sub} style={{ marginTop: 16 }} />
            ) : onlineState === 'error' ? (
              <Text style={s.none}>Recherche YouTube indisponible (pas de connexion ?)</Text>
            ) : undefined
          }
          renderItem={({ item, index }) => {
            if (item.type === 'header') return <FadeIn index={index}><Text style={s.section}>{item.label}</Text></FadeIn>;
            if (item.type === 'link')
              return (
                <PressableScale style={s.linkCard} onPress={() => runLinkImport(q).then(() => setQ(''))}>
                  <Ionicons name="link" size={22} color={C.onAccent} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.linkTitle}>Ajouter depuis ce lien</Text>
                    <Text style={s.linkSub} numberOfLines={1}>{q.trim()}</Text>
                  </View>
                </PressableScale>
              );
            if (item.type === 'artist')
              return (
                <FadeIn index={index}>
                  <PressableScale style={s.colRow} onPress={() => open('artist:' + item.a.name)}>
                    <Image source={{ uri: item.a.thumb }} style={[s.thumb, { borderRadius: 24 }]} contentFit="cover" />
                    <View style={{ flex: 1 }}>
                      <Text style={s.colTitle} numberOfLines={1}>
                        {item.a.name}
                      </Text>
                      <Text style={s.colSub} numberOfLines={1}>
                        Artiste{item.a.subtitle ? ` · ${item.a.subtitle}` : ''}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={C.sub} />
                  </PressableScale>
                </FadeIn>
              );
            if (item.type === 'yt') {
              const r = item.r;
              const have = !!lib.tracks[libId(r)];
              const playing = cur?.id === libId(r);
              return (
                <FadeIn index={index}>
                <PressableScale style={[s.colRow]} onPress={() => pick(r)}>
                  <Image source={{ uri: r.thumb }} style={[s.thumb, r.kind === 'video' && { width: 72 }]} contentFit="cover" />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.colTitle, playing && { color: C.accent }]} numberOfLines={1}>
                      {r.title}
                    </Text>
                    <Text style={s.colSub} numberOfLines={1}>
                      {[r.artist, r.album, r.duration].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  {adding === r.id ? (
                    <ActivityIndicator color={C.accent} />
                  ) : (
                    <Ionicons name={have ? 'checkmark-circle' : 'add-circle-outline'} size={26} color={have ? C.accent : C.sub} />
                  )}
                </PressableScale>
                </FadeIn>
              );
            }
            if (item.type === 'track') {
              const t = lib.tracks[item.id];
              return <TrackRow track={t} active={cur?.id === t.id} liked={lib.liked.includes(t.id)} onPress={() => playList(trackIds, trackIds.indexOf(t.id))} />;
            }
            const c = resolveCollection(lib, item.id);
            if (!c) return null;
            return (
              <PressableScale style={s.colRow} onPress={() => open(c.id)}>
                <CollectionCover col={c} lib={lib} size={48} radius={c.kind === 'artist' ? 24 : 4} />
                <View style={{ flex: 1 }}>
                  <Text style={s.colTitle} numberOfLines={1}>
                    {c.title}
                  </Text>
                  <Text style={s.colSub}>
                    {c.subtitle} · {c.trackIds.length} titre{c.trackIds.length > 1 ? 's' : ''}
                  </Text>
                </View>
              </PressableScale>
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
              <Text style={s.hint}>Cherche un titre, un artiste… dans ta musique et sur YouTube. Touche un résultat pour l’ajouter et l’écouter.</Text>
              {browse.length > 0 && <Text style={[s.section, { marginTop: 22 }]}>Parcourir</Text>}
            </View>
          }
          columnWrapperStyle={{ gap: 10 }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: BOTTOM_SPACE, gap: 10 }}
          renderItem={({ item: c, index }) => {
            const [a, b] = c.kind === 'liked' ? (['#8b5cf6', '#3b1d8f'] as const) : colorsFor(c.title);
            return (
              <FadeIn index={index} style={{ flex: 1 }}>
              <PressableScale onPress={() => open(c.id)}>
                <LinearGradient colors={[a, b]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.tile}>
                  <Text style={s.tileText} numberOfLines={2}>
                    {c.title}
                  </Text>
                  <View style={s.tileArt}>
                    <CollectionCover col={c} lib={lib} size={64} radius={4} />
                  </View>
                </LinearGradient>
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
  h1: { color: C.text, fontSize: 26, fontWeight: '800', marginBottom: 14 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 12 },
  input: { flex: 1, paddingVertical: 12, fontSize: 15, color: '#111' },
  section: { color: C.text, fontSize: 18, fontWeight: '800', marginTop: 20, marginBottom: 6 },
  none: { color: C.sub, textAlign: 'center', marginTop: 40 },
  linkCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.accent, borderRadius: 10, padding: 14, marginTop: 16 },
  linkTitle: { color: C.onAccent, fontWeight: '800', fontSize: 15 },
  linkSub: { color: '#2a1f4a', fontSize: 12, marginTop: 2 },
  hint: { color: C.sub, fontSize: 13, marginTop: 16, lineHeight: 18 },
  thumb: { width: 48, height: 48, borderRadius: 6, backgroundColor: C.card },
  cardTitle: { color: C.text, fontSize: 13, fontWeight: '600', marginTop: 8 },
  colRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  colTitle: { color: C.text, fontSize: 15, fontWeight: '500' },
  colSub: { color: C.sub, fontSize: 13, marginTop: 2 },
  tile: { height: 100, borderRadius: 8, padding: 12, overflow: 'hidden' },
  tileText: { color: '#fff', fontWeight: '800', fontSize: 16, width: '70%' },
  tileArt: { position: 'absolute', right: -10, bottom: -6, transform: [{ rotate: '25deg' }] },
}));
