// Things that go through the home PC besides links:
// - automatic backup of the library (playlists, likes, stats, songs imported from Files)
// - restoring it on a new / reset iPhone
// - sending songs and playlists to the other phone (each phone keeps its own library)
import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import {
  addToPlaylist, createPlaylist, deviceId, getLibrary, isOnline, LibraryState, onLibraryChange, patchTrack, restoreState, setLastBackup, Track,
} from './library';
import { artDir, musicDir } from './importer';
import { findPC, savePCItem } from './pc';

export type Phone = { id: string; name: string; lastSeen: number; platform?: string };
export type BackupInfo = { device: string; name: string; at: number; songs: number; playlists: number };
type InboxMessage = { id: string; from: string; at: number; playlist: string | null; note?: string | null; items: Parameters<typeof savePCItem>[1][] };

const myName = () => getLibrary().profile?.name?.trim() || 'iPhone';

async function base(scan = false) {
  const pc = await findPC({ scan });
  return pc ? `http://${pc.address}` : null;
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error || `Erreur PC (${r.status})`);
  return j as T;
}

/** Tell the PC who we are; returns the phones it knows. */
export async function hello(b?: string | null): Promise<{ devices: Phone[]; inbox: number } | null> {
  b = b ?? (await base());
  if (!b) return null;
  return json(`${b}/api/hello`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device: deviceId(), name: myName(), platform: Platform.OS }) });
}

export async function otherPhones(): Promise<Phone[]> {
  const r = await hello(await base(true));
  if (!r) throw new Error('PC introuvable : il faut être sur le Wi-Fi (ou Tailscale) avec le PC allumé');
  // the app preview on the PC only shows up for the preview itself
  return r.devices.filter((d) => d.id !== deviceId() && (d.platform !== 'web' || Platform.OS === 'web'));
}

// ---------- songs imported from Files: keep a copy on the PC ----------
const isLocalFile = (t: Track) => !t.id.startsWith('pc:') && !isOnline(t);
const upKeyFor = (t: Track) => 'up_' + t.id.replace(/[^\w-]+/g, '_').slice(0, 70);

async function readBytes(t: Track, kind: 'audio' | 'art'): Promise<Uint8Array | null> {
  const name = kind === 'audio' ? t.file : t.art;
  if (!name) return null;
  if (Platform.OS === 'web') {
    const r = await fetch(name);
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  }
  const f = new File(kind === 'audio' ? musicDir() : artDir(), name);
  return f.exists ? f.bytes() : null;
}

async function post(url: string, body: Uint8Array) {
  const f = Platform.OS === 'web' ? fetch : (expoFetch as unknown as typeof fetch);
  const r = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: body as unknown as BodyInit });
  if (!r.ok) throw new Error(`upload ${r.status}`);
}

/** Make sure these songs exist on the PC (uploads imported files once). Returns the PC key of each song that is there. */
async function ensureOnPC(b: string, tracks: Track[], onProgress?: (done: number, total: number, label: string) => void) {
  const keys = new Map<string, string>();
  const local = tracks.filter(isLocalFile);
  tracks.filter((t) => t.id.startsWith('pc:')).forEach((t) => keys.set(t.id, t.id.slice(3)));
  if (!local.length) return keys;
  const wanted = local.map(upKeyFor);
  const have = new Set((await json<{ have: string[] }>(`${b}/api/has?keys=${encodeURIComponent(wanted.join(','))}`)).have);
  let n = 0;
  for (const t of local) {
    const key = upKeyFor(t);
    if (!have.has(key)) {
      onProgress?.(n, local.length, t.title);
      try {
        const audio = await readBytes(t, 'audio');
        if (!audio) continue;
        await post(`${b}/api/upload?key=${key}`, audio);
        const art = await readBytes(t, 'art').catch(() => null);
        if (art) await post(`${b}/api/upload?key=${key}&kind=art`, art).catch(() => {});
      } catch (e) {
        console.warn('upload', t.title, e);
        continue;
      }
    }
    if (t.upKey !== key) patchTrack(t.id, { upKey: key });
    keys.set(t.id, key);
    n++;
  }
  return keys;
}

/** PC key of each of these songs (uploads imported files once). */
export const ensureKeys = (b: string, tracks: Track[]) => ensureOnPC(b, tracks);

// ---------- backup ----------
let backingUp = false;

export async function backupNow(opts: { uploads?: boolean } = {}): Promise<number | null> {
  if (backingUp) return null;
  backingUp = true;
  try {
    const b = await base();
    if (!b) return null;
    await hello(b);
    if (opts.uploads !== false) await ensureOnPC(b, Object.values(getLibrary().tracks));
    const r = await fetch(`${b}/api/backup/${deviceId()}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: myName(), state: getLibrary() }),
    });
    if (!r.ok) throw new Error(`backup ${r.status}`);
    const { at } = (await r.json()) as { at: number };
    setLastBackup(at);
    return at;
  } finally {
    backingUp = false;
  }
}

/** Save the library on the PC a little after it changes (and at most every 2 minutes). */
export function startAutoBackup() {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSnapshot: Omit<LibraryState, 'lastBackup'> | null = null;
  const schedule = () => {
    const { lastBackup, ...rest } = getLibrary();
    // ignore our own "lastBackup" write and the playing position ticks
    if (lastSnapshot && Object.keys(rest).every((k) => (rest as Record<string, unknown>)[k] === (lastSnapshot as Record<string, unknown>)[k])) return;
    lastSnapshot = rest;
    if (timer) return;
    const wait = Math.max(20_000, (lastBackup ?? 0) + 120_000 - Date.now());
    timer = setTimeout(async () => {
      timer = null;
      try {
        await backupNow();
      } catch (e) {
        console.warn('auto backup', e);
      }
    }, wait);
  };
  schedule();
  return onLibraryChange(schedule);
}

export async function listBackups(): Promise<BackupInfo[]> {
  const b = await base(true);
  if (!b) throw new Error('PC introuvable : il faut être sur le Wi-Fi (ou Tailscale) avec le PC allumé');
  return (await json<{ backups: BackupInfo[] }>(`${b}/api/backups`)).backups;
}

const exists = (dir: 'music' | 'art', name?: string) => {
  if (!name || Platform.OS === 'web') return !!name;
  try {
    return new File(dir === 'music' ? musicDir() : artDir(), name).exists;
  } catch {
    return false;
  }
};

/** Replace this phone's library with a backup. Songs whose files aren't on this phone play from the PC. */
export async function restoreBackup(device: string): Promise<number> {
  const b = await base(true);
  if (!b) throw new Error('PC introuvable');
  const doc = await json<{ state: LibraryState }>(`${b}/api/backup/${device}`);
  const st = doc.state;
  const tracks: Record<string, Track> = {};
  for (const t of Object.values(st.tracks || {})) {
    if (isOnline(t) || exists('music', t.file)) {
      tracks[t.id] = { ...t, art: exists('art', t.art) || isOnline(t) ? t.art : undefined };
      continue;
    }
    const key = t.id.startsWith('pc:') ? t.id.slice(3) : t.upKey;
    if (!key) continue; // imported file that never reached the PC: gone
    tracks[t.id] = { ...t, source: 'pc', file: `/files/${encodeURIComponent(key + '.mp3')}`, art: t.art ? `/files/${encodeURIComponent(key + '.cover.jpg')}` : undefined };
  }
  const keep = (ids: string[] = []) => ids.filter((id) => tracks[id]);
  restoreState({
    ...st,
    tracks,
    trackOrder: keep(st.trackOrder),
    liked: keep(st.liked),
    playlists: (st.playlists || []).map((p) => ({ ...p, trackIds: keep(p.trackIds) })),
    device,
    theme: st.theme ? { ...st.theme, image: Platform.OS === 'web' ? st.theme.image : undefined } : undefined,
    profile: st.profile ? { ...st.profile, avatar: Platform.OS === 'web' ? st.profile.avatar : undefined } : undefined,
  });
  return Object.keys(tracks).length;
}

// ---------- send to the other phone ----------
export async function sendToPhone(to: Phone, trackIds: string[], playlist?: string, onProgress?: (done: number, total: number, label: string) => void, note?: string) {
  const b = await base(true);
  if (!b) throw new Error('PC introuvable : il faut être sur le Wi-Fi (ou Tailscale) avec le PC allumé');
  const tracks = trackIds.map((id) => getLibrary().tracks[id]).filter(Boolean);
  const keys = await ensureOnPC(b, tracks, onProgress);
  const items = tracks.filter((t) => keys.has(t.id)).map((t) => ({ key: keys.get(t.id), title: t.title, artist: t.artist, album: t.album, duration: t.duration }));
  if (!items.length) throw new Error('Ces sons ne peuvent pas être envoyés (sons en ligne uniquement)');
  const r = await json<{ sent: number }>(`${b}/api/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: deviceId(), fromName: myName(), to: to.id, playlist: playlist ?? null, note: note?.trim() || null, items }),
  });
  return { sent: r.sent, skipped: tracks.length - r.sent };
}

export type Note = { from: string; text: string; trackId: string; playlist: string | null };
let noteHandler: ((n: Note) => void) | null = null;
/** Who shows the little messages that come with a sent song. */
export const onNote = (fn: (n: Note) => void) => (noteHandler = fn);

/** Fetch what the other phone sent us. Returns a short summary for the toast, or null. */
export async function checkInbox(): Promise<string | null> {
  const b = await base();
  if (!b) return null;
  const hi = await hello(b);
  if (!hi?.inbox) return null;
  const { messages } = await json<{ messages: InboxMessage[] }>(`${b}/api/inbox/${deviceId()}`);
  const done: string[] = [];
  const summary: string[] = [];
  for (const m of messages) {
    const ids: string[] = [];
    for (const it of m.items) {
      try {
        ids.push(await savePCItem(b, it));
      } catch (e) {
        console.warn('inbox item', it.title, e);
      }
    }
    if (ids.length) {
      const name = m.playlist ? `${m.playlist} · de ${m.from}` : `Reçu de ${m.from}`;
      const existing = getLibrary().playlists.find((p) => p.name === name);
      if (existing) addToPlaylist(existing.id, ids.filter((id) => !existing.trackIds.includes(id)));
      else createPlaylist(name, ids);
      if (m.note) noteHandler?.({ from: m.from, text: m.note, trackId: ids[0], playlist: m.playlist });
      summary.push(m.playlist ? `${m.from} t'a envoyé la playlist « ${m.playlist} »` : `${m.from} t'a envoyé ${ids.length} son${ids.length > 1 ? 's' : ''}`);
    }
    done.push(m.id);
  }
  if (done.length) await json(`${b}/api/inbox/${deviceId()}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: done }) });
  return summary.length ? summary.join(' · ') : null;
}
