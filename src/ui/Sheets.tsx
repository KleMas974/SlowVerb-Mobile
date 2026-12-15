// App-wide bottom sheets: track options, "add to playlist", text prompt, confirm.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { burstHearts } from './Girly';
import { FadeIn } from './motion';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import {
  addToLibrary,
  addToPlaylist,
  isOnline,
  removeFromLibrary,
  createPlaylist,
  getLibrary,
  removeFromPlaylist,
  removeTrack,
  toggleLike,
  useLibrary,
  setPlaylistPin,
  renamePlaylist,
  deletePlaylist,
  resolveCollection,
} from '../lib/library';
import { CollectionCover } from './Cover';
import { Frame, FRAME_COLORS, FRAME_EFFECTS } from './Pinned';
import { setSleep, sleepLeft, useSleep } from '../audio/sleep';
import { fmtTime } from './theme';
import { deleteTrackFiles } from '../lib/importer';
import { addToQueue, currentTrack, forgetTrack, playList, playNext } from '../audio/player';
import { getJam, sharePlaylist, startJam, syncShared } from '../lib/together';
import { TrackCover } from './Cover';
import { C, themed } from './theme';
import { isFromPC, isStreamedFromPC, removeFromPhone, switchVersion } from '../lib/pc';
import { searchSongs, YtResult } from '../lib/ytsearch';
import { startRadio } from '../lib/radio';
import { runPhoneDownload, runSend, toast } from './useImport';
import { otherPhones, Phone } from '../lib/sync';

type Sheet =
  | { kind: 'track'; trackId: string; playlistId?: string }
  | { kind: 'addTo'; trackIds: string[] }
  | { kind: 'sendTo'; trackIds: string[]; playlist?: string }
  | { kind: 'version'; trackId: string }
  | { kind: 'playlist'; id: string }
  | { kind: 'sleep' }
  | { kind: 'note'; from: string; text: string; trackId: string; playlist: string | null }
  | { kind: 'shareWith'; playlistId: string }
  | { kind: 'prompt'; title: string; initial?: string; placeholder?: string; confirm: string; onSubmit: (v: string) => void }
  | { kind: 'confirm'; title: string; message: string; confirm: string; onConfirm: () => void }
  | null;

let current: Sheet = null;
const subs = new Set<() => void>();
const setSheet = (s: Sheet) => {
  current = s;
  subs.forEach((f) => f());
};

export const openTrackMenu = (trackId: string, playlistId?: string) => setSheet({ kind: 'track', trackId, playlistId });
export const openPlaylistMenu = (id: string) => setSheet({ kind: 'playlist', id });
export const openSleep = () => setSheet({ kind: 'sleep' });
export const openNote = (n: { from: string; text: string; trackId: string; playlist: string | null }) => setSheet({ kind: 'note', ...n });
export const openAddTo = (trackIds: string[]) => setSheet({ kind: 'addTo', trackIds });
export const openSendTo = (trackIds: string[], playlist?: string) => setSheet({ kind: 'sendTo', trackIds, playlist });
export const openPrompt = (title: string, confirm: string, onSubmit: (v: string) => void, initial?: string, placeholder?: string) =>
  setSheet({ kind: 'prompt', title, confirm, onSubmit, initial, placeholder });
export const openConfirm = (title: string, message: string, confirm: string, onConfirm: () => void) =>
  setSheet({ kind: 'confirm', title, message, confirm, onConfirm });
const close = () => setSheet(null);

export function Sheets() {
  const sheet = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    () => current,
  );
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!sheet} transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        <FadeIn key={sheet?.kind} from={80}>
        <View style={[s.sheet, { paddingBottom: insets.bottom + 12 }]}>
          <View style={s.grabber} />
          {sheet?.kind === 'track' && <TrackMenu trackId={sheet.trackId} playlistId={sheet.playlistId} />}
          {sheet?.kind === 'addTo' && <AddTo trackIds={sheet.trackIds} />}
          {sheet?.kind === 'sendTo' && <SendTo trackIds={sheet.trackIds} playlist={sheet.playlist} />}
          {sheet?.kind === 'version' && <PickVersion trackId={sheet.trackId} />}
          {sheet?.kind === 'playlist' && <PlaylistMenu id={sheet.id} />}
          {sheet?.kind === 'sleep' && <SleepMenu />}
          {sheet?.kind === 'note' && <NoteCard {...sheet} />}
          {sheet?.kind === 'shareWith' && <ShareWith playlistId={sheet.playlistId} />}
          {sheet?.kind === 'prompt' && <Prompt {...sheet} />}
          {sheet?.kind === 'confirm' && <Confirm {...sheet} />}
        </View>
        </FadeIn>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Row({ icon, label, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable style={({ pressed }) => [s.row, pressed && { backgroundColor: C.cardHi }]} onPress={onPress}>
      <Ionicons name={icon} size={22} color={danger ? C.danger : C.sub} />
      <Text style={[s.rowText, danger && { color: C.danger }]}>{label}</Text>
    </Pressable>
  );
}

function TrackMenu({ trackId, playlistId }: { trackId: string; playlistId?: string }) {
  const lib = useLibrary();
  const t = lib.tracks[trackId];
  if (!t) return null;
  const liked = lib.liked.includes(trackId);
  const inLib = lib.trackOrder.includes(trackId);
  const jamOn = !!getJam().jam;
  const go = (path: string) => {
    close();
    router.push(path as never);
  };
  return (
    <View>
      <View style={s.head}>
        <TrackCover track={t} size={48} />
        <View style={{ flex: 1 }}>
          <Text style={s.headTitle} numberOfLines={1}>{t.title}</Text>
          <Text style={s.headSub} numberOfLines={1}>{t.artist}</Text>
        </View>
      </View>
      <Row icon={liked ? 'heart' : 'heart-outline'} label={liked ? 'Retirer des titres likés' : 'Ajouter aux titres likés'} onPress={() => (!liked && burstHearts(), toggleLike(trackId), close())} />
      <Row icon="add-circle-outline" label="Ajouter à une playlist" onPress={() => setSheet({ kind: 'addTo', trackIds: [trackId] })} />
      <Row
        icon="radio-outline"
        label="Lancer la radio (sons similaires)"
        onPress={() => {
          close();
          toast('📻 Radio en préparation…');
          startRadio(t).then((n) => toast(`📻 Radio lancée : ${n} sons similaires`), (e) => toast(String(e?.message ?? e)));
        }}
      />
      <Row icon="play-skip-forward-outline" label="Lire ensuite" onPress={() => (playNext(trackId), close())} />
      <Row icon="list-outline" label="Ajouter à la file d'attente" onPress={() => (addToQueue(trackId), close())} />
      {currentTrack()?.id === trackId && !jamOn && <Row icon="headset-outline" label="Lancer un Jam (écouter ensemble)" onPress={() => (close(), startJam().then(() => toast('🎧 Jam lancé : l’autre iPhone peut te rejoindre'), (e) => toast(String(e?.message ?? e))))} />}
      {(t.source === 'pc' || t.source === 'lazy') && <Row icon="swap-horizontal-outline" label="Pas le bon son ? Choisir la bonne version" onPress={() => setSheet({ kind: 'version', trackId })} />}
      {(isFromPC(t) || !isOnline(t)) && <Row icon="paper-plane-outline" label="Envoyer à…" onPress={() => setSheet({ kind: 'sendTo', trackIds: [trackId] })} />}
      {isFromPC(t) &&
        (isStreamedFromPC(t) ? (
          <Row icon="arrow-down-circle-outline" label="Télécharger sur l’iPhone (hors ligne)" onPress={() => (close(), runPhoneDownload([trackId]))} />
        ) : (
          <Row icon="cloud-outline" label="Retirer du téléphone (garder en streaming)" onPress={() => (close(), removeFromPhone([trackId]))} />
        ))}
      {(!isOnline(t) || isStreamedFromPC(t)) && (
        <>
          <Row icon="person-outline" label="Voir l'artiste" onPress={() => go(`/collection/${encodeURIComponent('artist:' + t.artist)}`)} />
          <Row icon="disc-outline" label="Voir l'album" onPress={() => go(`/collection/${encodeURIComponent('album:' + t.album)}`)} />
        </>
      )}
      {playlistId && <Row icon="remove-circle-outline" label="Retirer de cette playlist" onPress={() => (removeFromPlaylist(playlistId, trackId), close())} />}
      {isOnline(t) ? (
        inLib ? (
          <Row icon="remove-circle-outline" label="Retirer de la bibliothèque" onPress={() => (removeFromLibrary(trackId), close())} />
        ) : (
          <Row icon="library-outline" label="Ajouter à la bibliothèque" onPress={() => (addToLibrary(trackId), close())} />
        )
      ) : (
      <Row
        icon="trash-outline"
        danger
        label="Supprimer de la bibliothèque"
        onPress={() =>
          openConfirm('Supprimer ce titre ?', `« ${t.title} » sera retiré de l'app et de toutes les playlists.`, 'Supprimer', () => {
            const track = getLibrary().tracks[trackId];
            forgetTrack(trackId);
            removeTrack(trackId);
            if (track) deleteTrackFiles(track);
          })
        }
      />
      )}
    </View>
  );
}

function SendTo({ trackIds, playlist }: { trackIds: string[]; playlist?: string }) {
  const [phones, setPhones] = useState<Phone[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    otherPhones().then(setPhones, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  const [note, setNote] = useState('');
  const what = playlist ? `la playlist « ${playlist} »` : trackIds.length > 1 ? `${trackIds.length} sons` : 'ce son';
  return (
    <View>
      <Text style={s.sheetTitle}>Envoyer {what} à…</Text>
      <View style={{ paddingHorizontal: 20 }}>
        <TextInput value={note} onChangeText={setNote} placeholder="💌 Un petit mot avec ? (optionnel)" placeholderTextColor={C.mute} style={s.input} maxLength={300} multiline />
      </View>
      {error ? (
        <Text style={s.hint}>{error}</Text>
      ) : !phones ? (
        <Text style={s.hint}>Recherche des téléphones…</Text>
      ) : !phones.length ? (
        <Text style={s.hint}>
          Aucun autre téléphone pour l’instant. Il apparaîtra ici dès que MariRiRi sera installée dessus et connectée au même PC (Profil → Mon PC).
        </Text>
      ) : (
        phones.map((p) => <Row key={p.id} icon="phone-portrait-outline" label={p.name} onPress={() => (close(), runSend(p, trackIds, playlist, note))} />)
      )}
    </View>
  );
}

/** The PC picked the wrong song (live, cover, another artist…): let her choose the right one. */
function PickVersion({ trackId }: { trackId: string }) {
  const t = useLibrary().tracks[trackId];
  const [list, setList] = useState<YtResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!t) return;
    searchSongs(`${t.artist} ${t.title}`).then(setList, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [t?.id]);
  if (!t) return null;
  const pick = async (r: YtResult) => {
    setBusy(r.id);
    try {
      await switchVersion(trackId, r.id);
      close();
      toast(`Remplacé par : ${r.title} · ${r.artist}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };
  return (
    <View>
      <Text style={s.sheetTitle}>La bonne version de « {t.title} »</Text>
      {error ? <Text style={s.hint}>{error}</Text> : !list ? <Text style={s.hint}>Recherche sur YouTube Music…</Text> : null}
      <ScrollView style={{ maxHeight: 380 }}>
        {list?.map((r) => (
          <Row
            key={r.id}
            icon={busy === r.id ? 'hourglass-outline' : 'musical-note-outline'}
            label={`${r.title} · ${r.artist}${r.duration ? '  (' + r.duration + ')' : ''}${busy === r.id ? '  — le PC le récupère…' : ''}`}
            onPress={() => !busy && pick(r)}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function AddTo({ trackIds }: { trackIds: string[] }) {
  const lib = useLibrary();
  return (
    <View>
      <Text style={s.sheetTitle}>Ajouter à une playlist</Text>
      <Row
        icon="add"
        label="Nouvelle playlist"
        onPress={() => openPrompt('Nom de la playlist', 'Créer', (name) => createPlaylist(name, trackIds))}
      />
      <ScrollView style={{ maxHeight: 360 }}>
        {lib.playlists.map((p) => (
          <Row key={p.id} icon="musical-notes-outline" label={`${p.name}  ·  ${p.trackIds.length}`} onPress={() => (addToPlaylist(p.id, trackIds), close())} />
        ))}
      </ScrollView>
    </View>
  );
}

function Prompt({ title, initial, placeholder, confirm, onSubmit }: { title: string; initial?: string; placeholder?: string; confirm: string; onSubmit: (v: string) => void }) {
  const [v, setV] = useState(initial ?? '');
  useEffect(() => setV(initial ?? ''), [initial]);
  const submit = () => {
    if (!v.trim()) return;
    close();
    onSubmit(v.trim());
  };
  return (
    <View style={{ paddingHorizontal: 20 }}>
      <Text style={s.sheetTitle}>{title}</Text>
      <TextInput
        value={v}
        onChangeText={setV}
        placeholder={placeholder ?? 'Ma playlist'}
        autoCapitalize={placeholder ? 'none' : 'sentences'}
        placeholderTextColor={C.mute}
        style={s.input}
        onSubmitEditing={submit}
        returnKeyType="done"
      />
      <Pressable style={[s.cta, !v.trim() && { opacity: 0.4 }]} onPress={submit}>
        <Text style={s.ctaText}>{confirm}</Text>
      </Pressable>
    </View>
  );
}

function PlaylistMenu({ id }: { id: string }) {
  const lib = useLibrary();
  const p = lib.playlists.find((x) => x.id === id);
  const col = resolveCollection(lib, 'pl:' + id);
  if (!p || !col) return null;
  const pin = p.pin;
  const effect = pin?.effect ?? 'glow';
  const color = pin?.color ?? C.accent;
  const upd = (patch: Partial<NonNullable<typeof pin>>) => setPlaylistPin(id, { at: pin?.at ?? Date.now(), effect, color, ...patch });
  return (
    <ScrollView style={{ maxHeight: 560 }}>
      <View style={[s.head, { borderBottomWidth: 0 }]}>
        <View style={{ padding: 8 }}>
          {pin ? (
            <Frame effect={effect} color={color} size={64}>
              <CollectionCover col={col} lib={lib} size={64} radius={10} />
            </Frame>
          ) : (
            <CollectionCover col={col} lib={lib} size={64} radius={10} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.headTitle} numberOfLines={1}>{col.title}</Text>
          <Text style={s.headSub}>{col.trackIds.length} titres</Text>
        </View>
      </View>
      <Row icon={pin ? 'pin' : 'pin-outline'} label={pin ? 'Désépingler' : 'Épingler en haut de la Bibliothèque'} onPress={() => (pin ? setPlaylistPin(id, null) : upd({ at: Date.now() }))} />
      {pin && (
        <View style={{ paddingHorizontal: 20, gap: 10, paddingBottom: 8 }}>
          <Text style={s.headSub}>Effet du cadre</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {FRAME_EFFECTS.map((f) => (
              <Pressable key={f.key} onPress={() => upd({ effect: f.key })} style={[s.chip, effect === f.key && { backgroundColor: C.accent, borderColor: C.accent }]}>
                <Text style={[s.chipText, effect === f.key && { color: C.onAccent }]}>{f.emoji} {f.label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.headSub}>Couleur du cadre</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {FRAME_COLORS.map((c) => (
              <Pressable key={c} onPress={() => upd({ color: c })} style={[s.dot, { backgroundColor: c, borderColor: color === c ? C.text : 'transparent' }]} />
            ))}
          </View>
        </View>
      )}
      <Row icon="pencil-outline" label="Renommer" onPress={() => openPrompt('Renommer la playlist', 'Renommer', (name) => renamePlaylist(id, name), p.name)} />
      {p.shared ? (
        <Row icon="people" label="Playlist commune ✓ (synchronisée par le PC)" onPress={() => (close(), syncShared().then(() => toast('Playlist commune à jour'), (e) => toast(String(e?.message ?? e))))} />
      ) : (
        <Row icon="people-outline" label="En faire une playlist commune" onPress={() => setSheet({ kind: 'shareWith', playlistId: id })} />
      )}
      <Row icon="paper-plane-outline" label="Envoyer à…" onPress={() => setSheet({ kind: 'sendTo', trackIds: p.trackIds, playlist: p.name })} />
      <Row
        icon="trash-outline"
        danger
        label="Supprimer la playlist"
        onPress={() => openConfirm('Supprimer la playlist ?', `« ${p.name} » sera supprimée (les sons restent dans ta bibliothèque).`, 'Supprimer', () => deletePlaylist(id))}
      />
    </ScrollView>
  );
}

function ShareWith({ playlistId }: { playlistId: string }) {
  const [phones, setPhones] = useState<Phone[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    otherPhones().then(setPhones, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  return (
    <View>
      <Text style={s.sheetTitle}>Playlist commune avec…</Text>
      <Text style={[s.hint, { paddingTop: 0 }]}>Vous pourrez tous les deux ajouter et retirer des sons, ça se met à jour sur les deux iPhones (via le PC).</Text>
      {error ? (
        <Text style={s.hint}>{error}</Text>
      ) : !phones ? (
        <Text style={s.hint}>Recherche des téléphones…</Text>
      ) : !phones.length ? (
        <Text style={s.hint}>Aucun autre téléphone pour l’instant : il apparaîtra dès que MariRiRi sera installée dessus et connectée au PC.</Text>
      ) : (
        phones.map((ph) => (
          <Row
            key={ph.id}
            icon="phone-portrait-outline"
            label={ph.name}
            onPress={() => (close(), sharePlaylist(playlistId, ph).then(() => toast(`💞 Playlist partagée avec ${ph.name}`), (e) => toast(String(e?.message ?? e))))}
          />
        ))
      )}
    </View>
  );
}

function NoteCard({ from, text, trackId, playlist }: { from: string; text: string; trackId: string; playlist: string | null }) {
  const lib = useLibrary();
  const t = lib.tracks[trackId];
  return (
    <View style={{ paddingHorizontal: 20, paddingBottom: 6 }}>
      <Text style={s.sheetTitle}>💌 Un mot de {from}</Text>
      <Text style={s.note}>« {text} »</Text>
      {t && (
        <View style={[s.head, { borderBottomWidth: 0, paddingHorizontal: 0 }]}>
          <TrackCover track={t} size={52} />
          <View style={{ flex: 1 }}>
            <Text style={s.headTitle} numberOfLines={1}>{playlist ? `Playlist « ${playlist} »` : t.title}</Text>
            <Text style={s.headSub} numberOfLines={1}>{playlist ? `commence par ${t.title}` : t.artist}</Text>
          </View>
        </View>
      )}
      {t && (
        <Pressable style={s.cta} onPress={() => (close(), burstHearts(), playList([trackId], 0))}>
          <Text style={s.ctaText}>Écouter</Text>
        </Pressable>
      )}
      <Pressable style={[s.cta, { backgroundColor: 'transparent' }]} onPress={close}>
        <Text style={[s.ctaText, { color: C.sub }]}>Plus tard</Text>
      </Pressable>
    </View>
  );
}

const SLEEP_CHOICES = [5, 10, 15, 30, 45, 60, 90];
function SleepMenu() {
  const sl = useSleep();
  const on = !!sl.at || sl.endOfSong;
  return (
    <View>
      <Text style={s.sheetTitle}>🌙 Minuteur de sommeil</Text>
      {on && (
        <Text style={[s.hint, { textAlign: 'center', paddingTop: 0 }]}>
          {sl.endOfSong ? 'Arrêt à la fin de ce son' : `Arrêt dans ${fmtTime(sleepLeft())}`} · la musique baisse doucement avant.
        </Text>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, paddingBottom: 8 }}>
        {SLEEP_CHOICES.map((m) => (
          <Pressable key={m} style={s.chip} onPress={() => (setSleep(m), close(), toast(`🌙 La musique s’arrête dans ${m} min`))}>
            <Text style={s.chipText}>{m < 60 ? `${m} min` : m === 60 ? '1 h' : '1 h 30'}</Text>
          </Pressable>
        ))}
        <Pressable style={s.chip} onPress={() => (setSleep(0), close(), toast('🌙 La musique s’arrête à la fin de ce son'))}>
          <Text style={s.chipText}>Fin du son</Text>
        </Pressable>
      </View>
      {on && <Row icon="close-circle-outline" label="Arrêter le minuteur" onPress={() => (setSleep(null), close())} />}
    </View>
  );
}

function Confirm({ title, message, confirm, onConfirm }: { title: string; message: string; confirm: string; onConfirm: () => void }) {
  return (
    <View style={{ paddingHorizontal: 20 }}>
      <Text style={s.sheetTitle}>{title}</Text>
      <Text style={{ color: C.sub, textAlign: 'center', marginBottom: 18 }}>{message}</Text>
      <Pressable style={[s.cta, { backgroundColor: C.danger }]} onPress={() => (close(), onConfirm())}>
        <Text style={s.ctaText}>{confirm}</Text>
      </Pressable>
      <Pressable style={[s.cta, { backgroundColor: 'transparent' }]} onPress={close}>
        <Text style={[s.ctaText, { color: C.sub }]}>Annuler</Text>
      </Pressable>
    </View>
  );
}

const s = themed(() => ({
  hint: { color: C.sub, fontSize: 14, lineHeight: 20, paddingHorizontal: 20, paddingVertical: 12 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: C.sheet, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingTop: 8 },
  grabber: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.line, marginBottom: 4 },
  headTitle: { color: C.text, fontSize: 15, fontWeight: '700' },
  headSub: { color: C.sub, fontSize: 13, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 20, paddingVertical: 13 },
  rowText: { color: C.text, fontSize: 15 },
  sheetTitle: { color: C.text, fontSize: 17, fontWeight: '700', textAlign: 'center', marginVertical: 12 },
  input: { backgroundColor: C.card, color: C.text, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, marginBottom: 14 },
  cta: { backgroundColor: C.accent, borderRadius: 24, paddingVertical: 13, alignItems: 'center', marginBottom: 8 },
  ctaText: { color: C.onAccent, fontWeight: '800', fontSize: 15 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  chipText: { color: C.text, fontWeight: '700', fontSize: 14 },
  dot: { width: 32, height: 32, borderRadius: 16, borderWidth: 3 },
  note: { color: C.text, fontSize: 18, lineHeight: 26, textAlign: 'center', fontStyle: 'italic', marginBottom: 14 },
}));
