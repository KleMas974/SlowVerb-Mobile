// Things the two phones do together, through the home PC:
// - shared playlists (both can add / remove, the PC keeps the reference copy)
// - Jam: the same song at the same moment on both phones
// - duo stats: "notre son du jour", weekly / monthly / yearly recap
import { useSyncExternalStore } from 'react';
import { engine } from '../audio/engine';
import { currentTrack, playList } from '../audio/player';
import {
  createPlaylist, deviceId, getLibrary, onLibraryChange, Playlist, rememberTracks, setPlaylistShared, setSharedTracks, Track, UNKNOWN_ALBUM,
} from './library';
import { findPC, PCItem, savePCItem } from './pc';
import { ensureKeys, Phone } from './sync';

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
const post = (url: string, body: unknown) => json<any>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const NO_PC = 'PC introuvable : il faut être sur le Wi-Fi (ou Tailscale) avec le PC allumé';

// ---------- shared playlists ----------
type SharedPl = { id: string; name: string; members: string[]; items: PCItem[]; at: number; by: string };

async function pushShared(b: string, p: Playlist, members: string[] = []) {
  const tracks = p.trackIds.map((id) => getLibrary().tracks[id]).filter(Boolean) as Track[];
  const keys = await ensureKeys(b, tracks);
  const items = tracks.filter((t) => keys.has(t.id)).map((t) => ({ key: keys.get(t.id), title: t.title, artist: t.artist, album: t.album, duration: t.duration }));
  const r = await post(`${b}/api/shared/${deviceId()}`, { id: p.shared?.id, name: p.name, members, items });
  setPlaylistShared(p.id, { id: r.id, at: r.at });
}

/** Turn one of her playlists into a shared one with the other phone. */
export async function sharePlaylist(playlistId: string, with_: Phone) {
  const b = await base(true);
  if (!b) throw new Error(NO_PC);
  const p = getLibrary().playlists.find((x) => x.id === playlistId);
  if (!p) return;
  await pushShared(b, p, [with_.id]);
}

let syncing = false;
/** Bring shared playlists in line with the PC (new ones appear, changes go both ways). */
export async function syncShared(): Promise<string | null> {
  if (syncing) return null;
  syncing = true;
  try {
    const b = await base();
    if (!b) return null;
    const { playlists } = await json<{ playlists: SharedPl[] }>(`${b}/api/shared/${deviceId()}`);
    const news: string[] = [];
    for (const sp of playlists) {
      const local = getLibrary().playlists.find((p) => p.shared?.id === sp.id);
      const localChanged = !!local && local.updatedAt > (local.shared?.synced ?? 0);
      if (local && localChanged && sp.at <= (local.shared?.at ?? 0)) {
        await pushShared(b, local);
        continue;
      }
      if (local && sp.at <= (local.shared?.at ?? 0)) continue;
      const ids: string[] = [];
      for (const it of sp.items) {
        try {
          ids.push(await savePCItem(b, it));
        } catch (e) {
          console.warn('shared item', it.title, e);
        }
      }
      if (!local) {
        const p = createPlaylist(sp.name, ids);
        setPlaylistShared(p.id, { id: sp.id, at: sp.at });
        news.push(`${sp.by} a partagé la playlist « ${sp.name} » avec toi`);
      } else if (localChanged) {
        // both changed: keep everything, then send the merged list
        setSharedTracks(local.id, [...local.trackIds, ...ids.filter((id) => !local.trackIds.includes(id))], sp.at);
        await pushShared(b, getLibrary().playlists.find((p) => p.id === local.id)!);
      } else {
        setSharedTracks(local.id, ids, sp.at, sp.name);
      }
    }
    return news.length ? news.join(' · ') : null;
  } finally {
    syncing = false;
  }
}

/** Send her own edits of a shared playlist a few seconds after she makes them. */
export function startSharedSync() {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return onLibraryChange(() => {
    const dirty = getLibrary().playlists.some((p) => p.shared && p.updatedAt > p.shared.synced);
    if (!dirty || timer) return;
    timer = setTimeout(() => {
      timer = null;
      syncShared().catch((e) => console.warn('shared sync', e));
    }, 4000);
  });
}

// ---------- Jam ----------
type JamTrack = PCItem & { duration: number };
export type Jam = { id: string; host: string; hostName: string; guests: Record<string, string>; track: JamTrack; pos: number; playing: boolean; speed: number; at: number };
type JamState = { jam: Jam | null; joined: boolean; error: string | null };

let js: JamState = { jam: null, joined: false, error: null };
const jamSubs = new Set<() => void>();
const setJam = (p: Partial<JamState>) => {
  js = { ...js, ...p };
  jamSubs.forEach((f) => f());
};
export function useJam() {
  return useSyncExternalStore((cb) => (jamSubs.add(cb), () => void jamSubs.delete(cb)), () => js);
}
export const getJam = () => js;
export const isJamHost = () => !!js.jam && js.jam.host === deviceId();

let clockOffset = 0; // PC time - phone time
const pcNow = () => Date.now() + clockOffset;
const learnClock = (now: number) => (clockOffset = now - Date.now());

function keyOf(t: Track): string | null {
  if (t.id.startsWith('pc:')) return t.id.slice(3);
  return t.upKey ?? null;
}

async function hostUpdate(action: 'start' | 'update') {
  const b = await base();
  const t = currentTrack();
  if (!b || !t) return;
  let key = keyOf(t);
  if (!key) key = (await ensureKeys(b, [t])).get(t.id) ?? null;
  if (!key) throw new Error('Ce son ne peut pas être partagé (il n’est pas sur le PC)');
  const r = await post(`${b}/api/jam`, {
    device: deviceId(),
    action,
    track: { key, title: t.title, artist: t.artist, album: t.album, duration: t.duration },
    pos: engine.position,
    playing: engine.playing,
    speed: engine.fx.speed,
  });
  learnClock(r.now);
  setJam({ jam: r.jam, joined: true, error: null });
}

export async function startJam() {
  await hostUpdate('start');
}

export async function stopJam() {
  const b = await base();
  const action = isJamHost() ? 'stop' : 'leave';
  setJam({ jam: action === 'stop' ? null : js.jam, joined: false });
  if (b) await post(`${b}/api/jam`, { device: deviceId(), action }).catch(() => {});
}

export async function joinJam() {
  const b = await base(true);
  if (!b) throw new Error(NO_PC);
  const r = await post(`${b}/api/jam`, { device: deviceId(), action: 'join' });
  learnClock(r.now);
  setJam({ jam: r.jam, joined: true, error: null });
  await follow(b, r.jam);
}

/** Guest: play what the host plays, where the host is. */
async function follow(b: string, j: Jam) {
  const id = `pc:${j.track.key}`;
  if (!getLibrary().tracks[id]) {
    rememberTracks([{ id, title: j.track.title, artist: j.track.artist, album: j.track.album || UNKNOWN_ALBUM, duration: j.track.duration, file: j.track.audio, art: j.track.art ?? undefined, addedAt: Date.now(), source: 'pc' }]);
  }
  if (currentTrack()?.id !== id) {
    playList([id], 0, { sourceId: 'jam' });
    // wait for it to load, then jump to the host's spot
    for (let i = 0; i < 80 && (engine.loading || engine.track?.title !== j.track.title); i++) await new Promise((r) => setTimeout(r, 150));
  }
  if (engine.loading) return; // next tick, once it can play
  if (engine.fx.speed !== (j.speed || 1)) engine.setFx({ speed: j.speed || 1 });
  const target = j.pos + (j.playing ? ((pcNow() - j.at) / 1000) * (j.speed || 1) : 0);
  if (Math.abs(engine.position - target) > 1.2) engine.seek(target);
  if (j.playing && !engine.playing) await engine.play();
  if (!j.playing && engine.playing) engine.pause();
}

let lastSent = '';
let lastSentAt = 0;
/** Polls the PC: hosts send what they play, guests follow, everyone sees invitations. */
export function startJamLoop() {
  const tick = async () => {
    try {
      const b = await base();
      if (!b) return;
      if (isJamHost() && js.joined) {
        const t = currentTrack();
        const sig = `${t?.id}|${engine.playing}|${engine.fx.speed}`;
        // send on any change, and every 10 s so the guest can re-sync
        if (sig !== lastSent || Date.now() - lastSentAt > 10_000) {
          lastSent = sig;
          lastSentAt = Date.now();
          await hostUpdate('update');
        }
        return;
      }
      const r = await json<{ jam: Jam | null; now: number }>(`${b}/api/jam`);
      learnClock(r.now);
      if (!r.jam) return setJam({ jam: null, joined: false });
      if (r.jam.host === deviceId()) return setJam({ jam: r.jam, joined: true });
      setJam({ jam: r.jam });
      if (js.joined) await follow(b, r.jam);
    } catch (e) {
      console.warn('jam', e);
    }
  };
  const fast = setInterval(tick, 2500);
  // a seek by the host is sent right away
  let lastPos = 0;
  const unsub = engine.subscribe(() => {
    if (!isJamHost() || !js.joined) return;
    const p = engine.position;
    if (Math.abs(p - lastPos) > 3) lastSent = '';
    lastPos = p;
  });
  tick();
  return () => (clearInterval(fast), unsub());
}

// ---------- duo stats ----------
export type DuoSong = { title: string; artist: string; n: number; total?: number; key: string | null; audio?: string; art?: string | null; duration?: number };
export type Duo = {
  period: string;
  people: { device: string; name: string; minutes: number; top: DuoSong[]; topArtist: string | null }[];
  common: DuoSong[];
  commonCount: number;
};

export async function fetchDuo(period: 'day' | 'week' | 'month' | 'year'): Promise<Duo> {
  const b = await base(true);
  if (!b) throw new Error(NO_PC);
  return json<Duo>(`${b}/api/duo?period=${period}`);
}

/** Play a song from the duo stats (it's on the PC). */
export function playDuoSong(s: DuoSong) {
  if (!s.key || !s.audio) return;
  const id = `pc:${s.key}`;
  if (!getLibrary().tracks[id]) {
    rememberTracks([{ id, title: s.title, artist: s.artist, album: UNKNOWN_ALBUM, duration: s.duration ?? 0, file: s.audio, art: s.art ?? undefined, addedAt: Date.now(), source: 'pc' }]);
  }
  playList([id], 0);
}

