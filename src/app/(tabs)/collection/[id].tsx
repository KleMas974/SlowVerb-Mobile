// Playlist / album / artist / liked songs screen.
import { useMemo, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { FadeIn, PressableScale } from '../../../ui/motion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { deletePlaylist, renamePlaylist, resolveCollection, useLibrary } from '../../../lib/library';
import { engine } from '../../../audio/engine';
import { currentTrack, playList, togglePlay, usePlayer } from '../../../audio/player';
import { CollectionCover } from '../../../ui/Cover';
import { TrackRow } from '../../../ui/TrackRow';
import { openConfirm, openPrompt, openSendTo } from '../../../ui/Sheets';
import { BOTTOM_SPACE, EmptyState, FilterBar, IconButton, matches } from '../../../ui/common';
import { C, themed, colorsFor, fmtTotal } from '../../../ui/theme';
import { isFromPC, isStreamedFromPC, removeFromPhone } from '../../../lib/pc';
import { runPhoneDownload } from '../../../ui/useImport';
import { ArtistOnline, useArtistOnline } from '../../../ui/ArtistOnline';
import { Image } from 'expo-image';

export default function CollectionScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = decodeURIComponent(String(raw));
  const lib = useLibrary();
  const player = usePlayer();
  const insets = useSafeAreaInsets();
  const col = useMemo(() => resolveCollection(lib, id), [lib, id]);
  const cur = currentTrack();
  const artistName = id.startsWith('artist:') ? id.slice(7) : '';
  const online = useArtistOnline(artistName);
  const [q, setQ] = useState('');
  const shown = useMemo(
    () => (!col || !q.trim() ? col?.trackIds ?? [] : col.trackIds.filter((t) => { const x = lib.tracks[t]; return x && matches(q, `${x.title} ${x.artist} ${x.album}`); })),
    [col, q, lib],
  );

  if (!col) {
    return (
      <View style={{ flex: 1, paddingTop: insets.top + 40 }}>
        <EmptyState icon="alert-circle-outline" title="Introuvable" text="Cette playlist n'existe plus." />
      </View>
    );
  }

  const playlistId = col.kind === 'playlist' ? id.slice(3) : undefined;
  const isThis = player.sourceId === id && !!cur && col.trackIds.includes(cur.id);
  const total = col.trackIds.reduce((sum, t) => sum + (lib.tracks[t]?.duration ?? 0), 0);
  const [top] = col.kind === 'liked' ? ['#5b3cc4'] : colorsFor(col.title);

  const playAll = () => (isThis ? togglePlay() : playList(col.trackIds, 0, { sourceId: id, shuffle: false }));
  // Songs that came through the PC: download them all for offline, or free the space again.
  const pcTracks = col.trackIds.map((t) => lib.tracks[t]).filter(isFromPC);
  const streamed = pcTracks.filter(isStreamedFromPC).map((t) => t.id);
  const offline = pcTracks.length > 0 && streamed.length === 0;
  const toggleOffline = () =>
    offline
      ? openConfirm('Retirer du téléphone ?', 'Les sons restent écoutables en streaming depuis ton PC (Wi-Fi ou 4G avec Tailscale).', 'Retirer', () =>
          removeFromPhone(pcTracks.map((t) => t.id)),
        )
      : runPhoneDownload(streamed);
  const shuffleAll = () => playList(col.trackIds, 0, { sourceId: id, shuffle: true });

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={shown}
        keyExtractor={(t) => t}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: BOTTOM_SPACE }}
        ListHeaderComponent={
          <LinearGradient colors={[top, 'transparent']} style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 8 }}>
            <View style={s.nav}>
              <IconButton icon="chevron-back" size={28} onPress={() => (router.canGoBack() ? router.back() : router.replace('/library'))} />
              {playlistId && (
                <View style={{ flexDirection: 'row', gap: 20 }}>
                  <IconButton icon="pencil" size={20} onPress={() => openPrompt('Renommer la playlist', 'Renommer', (n) => renamePlaylist(playlistId, n), col.title)} />
                  <IconButton
                    icon="trash-outline"
                    size={20}
                    onPress={() =>
                      openConfirm('Supprimer la playlist ?', `« ${col.title} » sera supprimée. Les titres restent dans ta bibliothèque.`, 'Supprimer', () => {
                        deletePlaylist(playlistId);
                        router.back();
                      })
                    }
                  />
                </View>
              )}
            </View>
            <FadeIn from={20} style={{ alignItems: 'center', marginTop: 8 }}>
              <View style={s.shadow}>
                {artistName && online.page?.thumb ? (
                  <Image source={{ uri: online.page.thumb }} style={{ width: 220, height: 220, borderRadius: 110 }} contentFit="cover" transition={250} />
                ) : (
                  <CollectionCover col={col} lib={lib} size={220} radius={col.kind === 'artist' ? 110 : 4} />
                )}
              </View>
            </FadeIn>
            <FadeIn index={2}>
            <Text style={s.title}>{col.title}</Text>
            <Text style={s.meta}>
              {col.subtitle} · {artistName ? `${col.trackIds.length} dans ta bibliothèque` : `${col.trackIds.length} titre${col.trackIds.length > 1 ? 's' : ''}`}
              {total > 0 ? ` · ${fmtTotal(total)}` : ''}
            </Text>
            </FadeIn>
            {col.trackIds.length > 0 && (
              <View style={s.actions}>
                {pcTracks.length > 0 && (
                  <IconButton icon={offline ? 'arrow-down-circle' : 'arrow-down-circle-outline'} size={30} color={offline ? C.accent : C.sub} onPress={toggleOffline} />
                )}
                <IconButton icon="paper-plane-outline" size={26} color={C.sub} onPress={() => openSendTo(col.trackIds, col.title)} />
                <View style={{ flex: 1 }} />
                <IconButton icon="shuffle" size={28} color={player.shuffle && isThis ? C.accent : C.sub} onPress={shuffleAll} />
                <PressableScale style={s.play} onPress={playAll}>
                  <Ionicons name={isThis && engine.playing ? 'pause' : 'play'} size={28} color={C.onAccent} style={{ marginLeft: isThis && engine.playing ? 0 : 3 }} />
                </PressableScale>
              </View>
            )}
            {col.trackIds.length > 6 && (
              <View style={{ marginTop: 12 }}>
                <FilterBar value={q} onChange={setQ} placeholder={`Chercher dans « ${col.title} »`} />
              </View>
            )}
          </LinearGradient>
        }
        ListFooterComponent={
          artistName ? (
            <View style={{ paddingHorizontal: 16 }}>
              <ArtistOnline name={artistName} page={online.page} error={online.error} />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          q.trim() ? <Text style={s.none}>Aucun titre pour « {q.trim()} ».</Text> : artistName ? undefined : <EmptyState
            icon="musical-notes-outline"
            title={col.kind === 'liked' ? 'Pas encore de titres likés' : 'Playlist vide'}
            text={col.kind === 'liked' ? 'Appuie sur le cœur d\'un titre pour le retrouver ici.' : 'Ajoute des titres avec le bouton « ⋯ » à côté d\'un son.'}
          />
        }
        renderItem={({ item, index }) => (
          <View style={{ paddingHorizontal: 16 }}>
            <TrackRow
              track={lib.tracks[item]}
              index={col.kind === 'album' ? index : undefined}
              active={cur?.id === item}
              liked={lib.liked.includes(item)}
              playlistId={playlistId}
              onPress={() => (q.trim() ? playList(shown, index) : playList(col.trackIds, index, { sourceId: id }))}
            />
          </View>
        )}
      />
    </View>
  );
}

const s = themed(() => ({
  nav: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 44 },
  shadow: { shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 12 },
  title: { color: C.text, fontSize: 26, fontWeight: '800', marginTop: 18 },
  meta: { color: C.sub, fontSize: 13, marginTop: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 22, marginTop: 6 },
  none: { color: C.sub, textAlign: 'center', marginTop: 24 },
  play: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
}));
