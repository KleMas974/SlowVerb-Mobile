// Artist page, online part: everything the artist released on YouTube Music
// (popular songs → full list, albums, singles & EPs, similar artists). One tap adds through the PC.
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { currentTrack, playList, usePlayer } from '../audio/player';
import { getLibrary, useLibrary } from '../lib/library';
import { albumLink, ArtistPage, artistPage, findArtist, linkFor, listSongs, YtAlbum, YtResult } from '../lib/ytsearch';
import { openConfirm } from './Sheets';
import { FadeIn, PressableScale } from './motion';
import { C, themed } from './theme';
import { runLinkImport, useImportState } from './useImport';

const cache = new Map<string, ArtistPage | null>();

export function useArtistOnline(name: string) {
  const [page, setPage] = useState<ArtistPage | null | undefined>(cache.get(name));
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!name) return;
    if (cache.has(name)) return setPage(cache.get(name));
    const ctl = new AbortController();
    setPage(undefined);
    setError(false);
    findArtist(name, ctl.signal)
      .then((a) => (a ? artistPage(a.browseId, ctl.signal) : null))
      .then((p) => {
        cache.set(name, p);
        setPage(p);
      })
      .catch(() => !ctl.signal.aborted && setError(true));
    return () => ctl.abort();
  }, [name]);
  return { page, error };
}

/** Tap a YouTube song: play it if she has it, else add it through the PC then play. */
export function useYtPick() {
  const imp = useImportState();
  const [adding, setAdding] = useState<string | null>(null);
  const pick = async (r: YtResult) => {
    const id = `pc:${r.id}`;
    if (getLibrary().tracks[id]) return playList([id], 0);
    if (imp.busy) return;
    setAdding(r.id);
    await runLinkImport(linkFor(r));
    setAdding(null);
    if (getLibrary().tracks[id]) playList([id], 0);
  };
  return { pick, adding };
}

export function ArtistOnline({ name, page, error }: { name: string; page: ArtistPage | null | undefined; error: boolean }) {
  const lib = useLibrary();
  usePlayer();
  const cur = currentTrack();
  const { pick, adding } = useYtPick();
  const [all, setAll] = useState<YtResult[] | null>(null);
  const [loadingAll, setLoadingAll] = useState(false);

  if (error) return <Text style={s.note}>Catalogue en ligne indisponible (pas de connexion ?).</Text>;
  if (page === undefined) return <ActivityIndicator color={C.sub} style={{ marginTop: 24 }} />;
  if (!page) return <Text style={s.note}>Pas trouvé {name} sur YouTube Music.</Text>;

  const songs = all ?? page.songs;
  const showAll = async () => {
    if (!page.allSongs || loadingAll) return;
    setLoadingAll(true);
    try {
      setAll(await listSongs(page.allSongs));
    } catch {}
    setLoadingAll(false);
  };
  const addAlbum = (a: YtAlbum) =>
    openConfirm(`Ajouter « ${a.title} » ?`, 'Tout l’album est téléchargé par ton PC puis ajouté à ta bibliothèque, en playlist.', 'Ajouter', () =>
      runLinkImport(albumLink(a)),
    );

  return (
    <View style={{ paddingBottom: 10 }}>
      {songs.length > 0 && (
        <>
          <Text style={s.h2}>{all ? `Tous les titres (${all.length})` : 'Titres populaires'}</Text>
          {songs.map((r, i) => {
            const have = !!lib.tracks[`pc:${r.id}`];
            const playing = cur?.id === `pc:${r.id}`;
            return (
              <FadeIn key={r.id + i} index={i}>
                <PressableScale scaleTo={0.97} style={s.row} onPress={() => pick(r)}>
                  <Text style={s.rank}>{i + 1}</Text>
                  <Image source={{ uri: r.thumb }} style={s.thumb} contentFit="cover" />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.title, playing && { color: C.accent }]} numberOfLines={1}>
                      {r.title}
                    </Text>
                    <Text style={s.sub} numberOfLines={1}>
                      {[r.album, r.duration].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  {adding === r.id ? (
                    <ActivityIndicator color={C.accent} />
                  ) : (
                    <Ionicons name={have ? 'checkmark-circle' : 'add-circle-outline'} size={24} color={have ? C.accent : C.sub} />
                  )}
                </PressableScale>
              </FadeIn>
            );
          })}
          {!all && page.allSongs && (
            <PressableScale style={s.more} onPress={showAll}>
              {loadingAll ? <ActivityIndicator color={C.text} /> : <Text style={s.moreText}>Voir tous ses titres</Text>}
            </PressableScale>
          )}
        </>
      )}
      <Shelf title="Albums" items={page.albums} onPress={addAlbum} />
      <Shelf title="Singles et EP" items={page.singles} onPress={addAlbum} />
      {page.similar.length > 0 && (
        <>
          <Text style={s.h2}>Artistes similaires</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
            {page.similar.map((a, i) => (
              <FadeIn key={a.browseId} index={i}>
                <PressableScale style={{ width: 110, alignItems: 'center' }} onPress={() => router.push(`/collection/${encodeURIComponent('artist:' + a.name)}`)}>
                  <Image source={{ uri: a.thumb }} style={{ width: 110, height: 110, borderRadius: 55, backgroundColor: C.card }} contentFit="cover" />
                  <Text style={[s.title, { textAlign: 'center', marginTop: 8, fontSize: 13 }]} numberOfLines={1}>
                    {a.name}
                  </Text>
                </PressableScale>
              </FadeIn>
            ))}
          </ScrollView>
        </>
      )}
      <Text style={s.note}>Catalogue YouTube Music · touche un titre pour l’ajouter et l’écouter.</Text>
    </View>
  );
}

function Shelf({ title, items, onPress }: { title: string; items: YtAlbum[]; onPress: (a: YtAlbum) => void }) {
  if (!items.length) return null;
  return (
    <>
      <Text style={s.h2}>{title}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
        {items.map((a, i) => (
          <FadeIn key={a.list} index={i}>
            <PressableScale style={{ width: 140 }} onPress={() => onPress(a)}>
              <Image source={{ uri: a.thumb }} style={{ width: 140, height: 140, borderRadius: 8, backgroundColor: C.card }} contentFit="cover" />
              <Text style={[s.title, { marginTop: 8, fontSize: 14 }]} numberOfLines={1}>
                {a.title}
              </Text>
              <Text style={s.sub} numberOfLines={1}>
                {a.year}
              </Text>
            </PressableScale>
          </FadeIn>
        ))}
      </ScrollView>
    </>
  );
}

const s = themed(() => ({
  h2: { color: C.text, fontSize: 21, fontWeight: '800', marginTop: 26, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  rank: { color: C.sub, width: 20, textAlign: 'center', fontSize: 14 },
  thumb: { width: 48, height: 48, borderRadius: 4, backgroundColor: C.card },
  title: { color: C.text, fontSize: 15, fontWeight: '600' },
  sub: { color: C.sub, fontSize: 13, marginTop: 2 },
  more: { alignSelf: 'center', borderWidth: 1, borderColor: C.line, borderRadius: 20, paddingHorizontal: 18, paddingVertical: 9, marginTop: 10, minWidth: 160, alignItems: 'center' },
  moreText: { color: C.text, fontWeight: '700' },
  note: { color: C.mute, fontSize: 12, textAlign: 'center', marginTop: 24 },
}));
