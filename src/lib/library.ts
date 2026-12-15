// The music library: tracks, playlists, likes and listening history.
// A tiny observable store, persisted as JSON (see storage.ts).
import { useSyncExternalStore } from 'react';
import { loadJSON, saveJSON } from './storage';

export type Track = {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds
  file: string; // native: file name inside <documents>/music ; web: blob/http URL
  art?: string; // native: file name inside <documents>/art ; web: data URL ; online: https URL
  addedAt: number;
  source?: 'local' | 'audius' | 'web' | 'pc' | 'lazy'; // undefined = local ; web = streamed from a pasted link ; pc = streamed from SlowVerb PC (file = /files/… path)
  color?: string; // dominant cover color, computed once ('' = none found)
  upKey?: string; // key of the copy saved on the PC (local imports, for backup / sending)
  lazy?: unknown; // lazy = listed from an imported playlist, the PC downloads it the first time it's played
};

export const isOnline = (t?: Track | null) => t?.source === 'audius' || t?.source === 'web' || t?.source === 'pc' || t?.source === 'lazy';

export type Playlist = {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
  image?: string; // cover picture: a file name in the art folder, or a web URL
  shared?: { id: string; at: number; synced: number }; // shared with the other phone: PC version + when we last synced
  pin?: { at: number; effect?: 'none' | 'glow' | 'sparkles' | 'hearts' | 'rainbow'; color?: string }; // pinned on top of the Bibliothèque
};

// One entry per listen (counted after 30 s or half the song).
export type Play = { trackId: string; at: number; seconds: number };

type State = {
  version: 1;
  tracks: Record<string, Track>;
  trackOrder: string[]; // newest first
  playlists: Playlist[];
  liked: string[]; // newest first
  plays: Play[];
  pc?: { address: string; name: string }; // the home PC that downloads links (SlowVerb PC)
  pendingLinks?: string[]; // links pasted while the PC was unreachable
  crossfade?: number; // seconds of fade between two songs (0 = off, default 2)
  instantPlay?: boolean; // songs from the PC play while they arrive (default) instead of after the whole download
  keepOnPhone?: boolean; // links: copy songs onto the phone, or only stream them from the PC (default, saves space)
  theme?: ThemeSettings;
  profile?: { name?: string; avatar?: string }; // avatar: file name in <documents>/theme (web: data URL)
  device?: string; // random id of this phone (backups + sending songs between phones)
  lastBackup?: number; // when the library was last saved on the PC
};

export type ThemeSettings = { accent?: string; bg?: string; image?: string; dim?: number; blur?: number; fx?: import('../ui/Girly').GirlyFx };

const EMPTY: State = { version: 1, tracks: {}, trackOrder: [], playlists: [], liked: [], plays: [] };

let state: State = { ...EMPTY, ...(loadJSON<State>() ?? {}) };
const listeners = new Set<() => void>();

// Big imports change the library hundreds of times in a row: screens and the saved copy are
// updated once per burst (next microtask) instead of after every single change.
let notifyQueued = false;
function set(next: State) {
  state = next;
  if (notifyQueued) return;
  notifyQueued = true;
  queueMicrotask(() => {
    notifyQueued = false;
    saveJSON(state);
    listeners.forEach((l) => l());
  });
}

/** Called after every library change (for the automatic backup). */
export function onLibraryChange(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getLibrary() {
  return state;
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

// Returns the whole (immutable) state; derive lists with useMemo in components.
export function useLibrary(): State {
  return useSyncExternalStore(subscribe, getLibrary);
}

export type LibraryState = State;

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---------- Tracks ----------
export function addTracks(tracks: Track[]) {
  const all = { ...state.tracks };
  tracks.forEach((t) => (all[t.id] = t));
  set({ ...state, tracks: all, trackOrder: [...tracks.map((t) => t.id), ...state.trackOrder] });
}

/** Remember an online track so it can be played / liked / put in playlists,
 *  without showing it in "Tous les titres" until it's added. */
export function rememberTracks(ts: Track[]) {
  const fresh = ts.filter((t) => !state.tracks[t.id]);
  if (!fresh.length) return;
  const tracks = { ...state.tracks };
  fresh.forEach((t) => (tracks[t.id] = t));
  set({ ...state, tracks });
}

export function inLibrary(id: string) {
  return state.trackOrder.includes(id);
}

export function removeFromLibrary(id: string) {
  set({ ...state, trackOrder: state.trackOrder.filter((x) => x !== id) });
}

export function addToLibrary(id: string) {
  if (!state.tracks[id] || state.trackOrder.includes(id)) return;
  set({ ...state, trackOrder: [id, ...state.trackOrder] });
}

export function updateTrack(id: string, patch: Partial<Pick<Track, 'title' | 'artist' | 'album'>>) {
  const t = state.tracks[id];
  if (!t) return;
  set({ ...state, tracks: { ...state.tracks, [id]: { ...t, ...patch } } });
}

export function removeTrack(id: string) {
  const { [id]: _gone, ...rest } = state.tracks;
  set({
    ...state,
    tracks: rest,
    trackOrder: state.trackOrder.filter((x) => x !== id),
    liked: state.liked.filter((x) => x !== id),
    playlists: state.playlists.map((p) => ({ ...p, trackIds: p.trackIds.filter((x) => x !== id) })),
    // plays are kept so the stats don't change after a cleanup
  });
}

/** Forget several remembered songs at once (they're in no list: nothing else changes). */
export function forgetTracks(ids: string[]) {
  if (!ids.length) return;
  const tracks = { ...state.tracks };
  ids.forEach((id) => delete tracks[id]);
  set({ ...state, tracks });
}

// ---------- Likes ----------
export function toggleLike(id: string) {
  const liked = state.liked.includes(id) ? state.liked.filter((x) => x !== id) : [id, ...state.liked];
  set({ ...state, liked });
}

// ---------- Playlists ----------
export function createPlaylist(name: string, trackIds: string[] = []) {
  const p: Playlist = { id: newId(), name: name.trim() || 'Ma playlist', trackIds, createdAt: Date.now(), updatedAt: Date.now() };
  set({ ...state, playlists: [p, ...state.playlists] });
  return p;
}

function editPlaylist(id: string, fn: (p: Playlist) => Playlist) {
  set({ ...state, playlists: state.playlists.map((p) => (p.id === id ? { ...fn(p), updatedAt: Date.now() } : p)) });
}

export function setPlaylistImage(id: string, image: string | undefined) {
  editPlaylist(id, (p) => ({ ...p, image }));
}

export function renamePlaylist(id: string, name: string) {
  editPlaylist(id, (p) => ({ ...p, name: name.trim() || p.name }));
}

export function addToPlaylist(id: string, trackIds: string[]) {
  editPlaylist(id, (p) => ({ ...p, trackIds: [...p.trackIds, ...trackIds.filter((t) => !p.trackIds.includes(t))] }));
}

/** Put these songs first, in this order (the playlist's other songs keep their place after). */
export function reorderPlaylist(id: string, ordered: string[]) {
  editPlaylist(id, (p) => {
    const first = ordered.filter((t) => p.trackIds.includes(t));
    return { ...p, trackIds: [...first, ...p.trackIds.filter((t) => !first.includes(t))] };
  });
}

export function removeFromPlaylist(id: string, trackId: string) {
  editPlaylist(id, (p) => ({ ...p, trackIds: p.trackIds.filter((t) => t !== trackId) }));
}

/** Link a playlist to its shared copy on the PC (doesn't count as an edit). */
export function setPlaylistShared(id: string, shared: { id: string; at: number } | null) {
  set({ ...state, playlists: state.playlists.map((p) => (p.id === id ? { ...p, shared: shared ? { ...shared, synced: Date.now() } : undefined } : p)) });
}

/** The shared copy changed on the other phone: take its songs (doesn't count as an edit here). */
export function setSharedTracks(id: string, trackIds: string[], at: number, name?: string) {
  const now = Date.now();
  set({
    ...state,
    playlists: state.playlists.map((p) => (p.id === id && p.shared ? { ...p, trackIds, name: name ?? p.name, updatedAt: now, shared: { ...p.shared, at, synced: now } } : p)),
  });
}

/** Pin / unpin a playlist, or change its frame (effect, color). */
export function setPlaylistPin(id: string, pin: Playlist['pin'] | null) {
  set({ ...state, playlists: state.playlists.map((p) => (p.id === id ? { ...p, pin: pin ?? undefined } : p)) });
}

export function deletePlaylist(id: string) {
  set({ ...state, playlists: state.playlists.filter((p) => p.id !== id) });
}

// ---------- Home PC / pending links ----------
export function setPC(pc: State['pc']) {
  set({ ...state, pc });
}

export function setCrossfade(crossfade: number) {
  set({ ...state, crossfade });
}

export function setInstantPlay(instantPlay: boolean) {
  set({ ...state, instantPlay });
}

export function setKeepOnPhone(keepOnPhone: boolean) {
  set({ ...state, keepOnPhone });
}

/** Swap a track's data (e.g. streamed ↔ downloaded) keeping its id, likes, playlists and stats. */
export function replaceTrack(t: Track) {
  if (!state.tracks[t.id]) return;
  set({ ...state, tracks: { ...state.tracks, [t.id]: t } });
}

export function addPendingLink(url: string) {
  const cur = state.pendingLinks ?? [];
  if (!cur.includes(url)) set({ ...state, pendingLinks: [...cur, url] });
}

export function removePendingLink(url: string) {
  set({ ...state, pendingLinks: (state.pendingLinks ?? []).filter((u) => u !== url) });
}

export function setTheme(theme: ThemeSettings, profile?: State['profile']) {
  set({ ...state, theme, profile: profile ?? state.profile });
}

// ---------- History ----------
export function recordPlay(trackId: string, seconds: number) {
  set({ ...state, plays: [...state.plays, { trackId, at: Date.now(), seconds }] });
}

/** Raise the listened time of the latest play of this track (when the song is left / ends). */
export function finishPlay(trackId: string, seconds: number) {
  const i = state.plays.length - 1;
  const last = state.plays[i];
  if (!last || last.trackId !== trackId || seconds <= last.seconds) return;
  const plays = state.plays.slice();
  plays[i] = { ...last, seconds: Math.round(seconds) };
  set({ ...state, plays });
}

// ---------- Collections (what a list screen shows) ----------
// id formats: "liked", "all", "pl:<playlistId>", "artist:<name>", "album:<name>"
export type Collection = { id: string; kind: 'liked' | 'all' | 'playlist' | 'artist' | 'album'; title: string; subtitle: string; trackIds: string[]; image?: string };

export function resolveCollection(s: State, id: string): Collection | null {
  if (id === 'liked') return { id, kind: 'liked', title: 'Titres likés', subtitle: 'Playlist', trackIds: s.liked.filter((t) => s.tracks[t]) };
  if (id === 'all') return { id, kind: 'all', title: 'Tous les titres', subtitle: 'Bibliothèque', trackIds: s.trackOrder };
  const [kind, ...rest] = id.split(':');
  const key = rest.join(':');
  if (kind === 'pl') {
    const p = s.playlists.find((x) => x.id === key);
    return p ? { id, kind: 'playlist', title: p.name, subtitle: 'Playlist', trackIds: p.trackIds.filter((t) => s.tracks[t]), image: p.image } : null;
  }
  if (kind === 'artist') return { id, kind: 'artist', title: key, subtitle: 'Artiste', trackIds: s.trackOrder.filter((t) => s.tracks[t].artist === key) };
  if (kind === 'album') return { id, kind: 'album', title: key, subtitle: 'Album', trackIds: s.trackOrder.filter((t) => s.tracks[t].album === key) };
  return null;
}

export function groupBy(s: State, field: 'artist' | 'album') {
  const m = new Map<string, string[]>();
  for (const id of s.trackOrder) {
    const k = s.tracks[id][field];
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(id);
  }
  return [...m.entries()].map(([name, ids]) => ({ name, ids })).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

export const UNKNOWN_ARTIST = 'Artiste inconnu';
export const UNKNOWN_ALBUM = 'Album inconnu';

// ---------- Phone identity / backup ----------
export function deviceId() {
  if (!state.device) set({ ...state, device: 'd' + newId() + Math.random().toString(36).slice(2, 8) });
  return state.device!;
}

export function setLastBackup(at: number) {
  set({ ...state, lastBackup: at });
}

export function patchTrack(id: string, patch: Partial<Track>) {
  const t = state.tracks[id];
  if (!t) return;
  set({ ...state, tracks: { ...state.tracks, [id]: { ...t, ...patch } } });
}

/** Replace the whole library with a backup (keeps this phone's PC settings). */
export function restoreState(backup: State) {
  set({ ...EMPTY, ...backup, version: 1, pc: state.pc, keepOnPhone: state.keepOnPhone, instantPlay: state.instantPlay, crossfade: state.crossfade, pendingLinks: state.pendingLinks });
}
