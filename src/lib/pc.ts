// Talk to "SlowVerb PC" (pc-server/server.js) on the home Wi-Fi: the PC downloads
// YouTube / Spotify / Deezer / Apple Music / SoundCloud links, the phone then copies
// the MP3s + covers into the app (they stay on the phone, offline, for good).
import { Platform } from 'react-native';
import * as Network from 'expo-network';
import { File } from 'expo-file-system';
import { artDir, deleteTrackFiles, saveDownloadedTrack } from './importer';
import { addToLibrary, addToPlaylist, addTracks, createPlaylist, getLibrary, reorderPlaylist, setPlaylistImage, replaceTrack, setPC, Track, UNKNOWN_ALBUM, UNKNOWN_ARTIST } from './library';
import { cleanVideo } from './ytsearch';

export const PC_PORT = 47800;

type Ping = { app: string; version: number; name: string; songs: number; features?: string[] };
export type PCInfo = { address: string; name: string; live?: boolean }; // live: the PC can relay a song while fetching it (0.7+)

type JobItem = {
  n: number; status: 'pending' | 'downloading' | 'done' | 'error'; title: string; artist: string; error: string | null;
  album?: string; duration?: number; audio?: string; art?: string | null; key?: string;
};
type Job = {
  id: string; status: 'resolving' | 'running' | 'done' | 'error'; kind: string | null; title: string | null; cover?: string | null;
  error: string | null; total: number; done: number; items: JobItem[];
};

async function fetchTimeout(url: string, ms: number, init?: RequestInit) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ac.signal });
  } finally {
    clearTimeout(t);
  }
}

export async function pingPC(address: string, ms = 1500): Promise<PCInfo | null> {
  try {
    const r = await fetchTimeout(`http://${address}/api/ping`, ms);
    if (!r.ok) return null;
    const j = (await r.json()) as Ping;
    return j.app === 'slowverb-pc' ? { address, name: j.name, live: !!j.features?.includes('live') } : null;
  } catch {
    return null;
  }
}

/** The saved PC if it answers, else scan the Wi-Fi network for it (≈ 2-3 s). */
export async function findPC(opts: { scan?: boolean } = {}): Promise<PCInfo | null> {
  const saved = getLibrary().pc;
  if (saved) {
    const ok = await pingPC(saved.address);
    if (ok) return ok;
  }
  if (opts.scan === false) return null;

  const candidates: string[] = [];
  // Web (dev preview): only this computer — expo-network's web version asks an outside service for the IP.
  if (Platform.OS === 'web') candidates.push(`localhost:${PC_PORT}`);
  else try {
    const ip = await Network.getIpAddressAsync();
    const parts = ip.split('.');
    if (parts.length === 4 && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)) {
      const prefix = parts.slice(0, 3).join('.');
      for (let i = 1; i < 255; i++) if (`${prefix}.${i}` !== ip) candidates.push(`${prefix}.${i}:${PC_PORT}`);
    }
  } catch {}

  // Ask everyone at once, keep the first that answers.
  const found = await new Promise<PCInfo | null>((resolve) => {
    let left = candidates.length;
    if (!left) return resolve(null);
    candidates.forEach((a) =>
      pingPC(a, 2500).then((r) => {
        if (r) resolve(r);
        if (--left === 0) resolve(null);
      }),
    );
  });
  if (found) setPC(found);
  return found;
}

/** Set the PC by hand ("192.168.1.73" or "192.168.1.73:47800"). */
export async function connectPC(raw: string): Promise<PCInfo> {
  const a = raw.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const address = a.includes(':') ? a : `${a}:${PC_PORT}`;
  const r = await pingPC(address, 4000);
  if (!r) throw new Error(`Pas de SlowVerb PC à l'adresse ${address}`);
  setPC(r);
  return r;
}

export type PCItem = { key: string; audio: string; art?: string | null; title: string; artist: string; album?: string; duration?: number };

/** Put one song that sits on the PC into the library (copied onto the phone, or streamed). Returns its id. */
export async function savePCItem(base: string, it: PCItem): Promise<string> {
  const id = `pc:${it.key}`;
  if (getLibrary().tracks[id]) {
    addToLibrary(id);
  } else if (getLibrary().keepOnPhone !== true) {
    // streaming only: the song stays on the PC, played over Wi-Fi / 4G (Tailscale)
    addTracks([{
      id, title: it.title, artist: it.artist, album: it.album || UNKNOWN_ALBUM, duration: it.duration ?? 0,
      file: it.audio, art: it.art ?? undefined, addedAt: Date.now(), source: 'pc',
    }]);
  } else {
    const t: Track = await saveDownloadedTrack(id, base + it.audio, it.art ? base + it.art : null, {
      title: it.title, artist: it.artist, album: it.album, duration: it.duration,
    });
    addTracks([t]);
  }
  return id;
}

// ---------- instant import (streaming mode) ----------
type Resolved = { kind: string; title: string; cover: string | null; entries: { entry: { key?: string; url?: string }; title: string; artist: string; album: string; duration: number; art: string | null }[] };

/** Lists a playlist / album right away (names, covers); each song is only downloaded by the PC
 *  the first time it's played. Returns null for a single song (that one is fetched at once). */
export async function importInstant(pc: PCInfo, link: string, onProgress?: Progress): Promise<{ added: number; title: string } | null> {
  onProgress?.(0, 0, 'Le PC lit la playlist…');
  const r = await fetchTimeout(`http://${pc.address}/api/resolve`, 90000, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: link }),
  });
  const res = (await r.json()) as Resolved & { error?: string };
  if (!r.ok) throw new Error(res.error || 'Le PC n\'a pas pu lire le lien');
  if (res.kind === 'track' || !res.entries.length) return null;
  const lib = getLibrary();
  const ids: string[] = [];
  const fresh: Track[] = [];
  const now = Date.now();
  res.entries.forEach((e, i) => {
    const id = `lz:${e.entry.key || e.entry.url}`;
    ids.push(id);
    if (!lib.tracks[id] && !fresh.some((t) => t.id === id)) {
      // YouTube playlists only give "Artist - Title (Clip Officiel)": split it like the search does.
      const named = !e.artist && e.title ? cleanVideo(e.title, '') : { title: e.title, artist: e.artist };
      fresh.push({
        id, title: named.title || 'Sans titre', artist: named.artist || UNKNOWN_ARTIST, album: e.album || UNKNOWN_ALBUM, duration: e.duration || 0,
        file: '', art: e.art ?? undefined, addedAt: now - i, source: 'lazy', lazy: e.entry,
      });
    }
  });
  if (fresh.length) addTracks(fresh);
  ids.forEach((id) => addToLibrary(id));
  if (res.kind === 'playlist' || res.kind === 'album') {
    const name = res.title || 'Playlist importée';
    const p = getLibrary().playlists.find((x) => x.name === name) ?? createPlaylist(name);
    addToPlaylist(p.id, ids);
    reorderPlaylist(p.id, ids);
    if (res.cover) void savePlaylistImage(p.id, res.cover);
  }
  return { added: ids.length, title: `${res.title} (${ids.length} titres)` };
}

/** A listed song can play right away: the PC relays it while downloading its own copy (~3 s instead of ~6). */
export async function liveUri(t: Track): Promise<string | null> {
  if (t.source !== 'lazy' || !t.lazy) return null;
  const pc = await findPC({ scan: false });
  // An older SlowVerb PC doesn't know /api/live: asking anyway made the iPhone wait ~20 s.
  if (!pc?.live) return null;
  const bytes = new TextEncoder().encode(JSON.stringify(t.lazy));
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  const code = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `http://${pc.address}/api/live/${code}`;
}

const inFlight = new Map<string, Promise<Track>>();
/** A listed song is played for the first time: the PC downloads it, then it streams like the others. */
export function ensureFetched(t: Track): Promise<Track> {
  if (t.source !== 'lazy') return Promise.resolve(t);
  let p = inFlight.get(t.id);
  if (!p) {
    p = (async () => {
      const pc = (await findPC({ scan: false })) ?? (await findPC());
      if (!pc) throw new Error('PC introuvable : allume-le et reste sur le Wi-Fi de la maison');
      const r = await fetchTimeout(`http://${pc.address}/api/fetch`, 180000, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entry: t.lazy }),
      });
      const s = (await r.json()) as { audio: string; art: string | null; duration: number; title: string; artist: string; album: string; error?: string };
      if (!r.ok) throw new Error(s.error || 'Le PC n\'a pas trouvé ce son');
      const cur = getLibrary().tracks[t.id] ?? t;
      const done: Track = { ...cur, source: 'pc', file: s.audio, art: s.art ?? cur.art, duration: s.duration || cur.duration, lazy: undefined };
      replaceTrack(done);
      return done;
    })().finally(() => inFlight.delete(t.id));
    inFlight.set(t.id, p);
  }
  return p;
}

/** Swap a song for another YouTube Music version she picked (the PC fetches it, and remembers the choice). */
export async function switchVersion(trackId: string, ytId: string): Promise<void> {
  const t = getLibrary().tracks[trackId];
  if (!t) return;
  const pc = (await findPC({ scan: false })) ?? (await findPC());
  if (!pc) throw new Error('PC introuvable : allume-le et reste sur le Wi-Fi de la maison');
  const remap = (t.lazy as { key?: string } | undefined)?.key ?? (t.id.startsWith('lz:') ? t.id.slice(3) : undefined);
  const r = await fetchTimeout(`http://${pc.address}/api/fetch`, 180000, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entry: { url: `https://music.youtube.com/watch?v=${ytId}` }, remap }),
  });
  const s = (await r.json()) as { audio: string; art: string | null; duration: number; error?: string };
  if (!r.ok) throw new Error(s.error || 'Le PC n\'a pas pu récupérer ce son');
  replaceTrack({ ...t, source: 'pc', file: s.audio, art: s.art ?? t.art, duration: s.duration || t.duration, lazy: undefined, color: undefined });
}

const prefetched = new Set<string>();
/** Ask the PC to start downloading a song in the background (no waiting), so a tap on it later starts at once. */
export function prefetchOnPC(link: string) {
  const pc = getLibrary().pc;
  if (!pc || prefetched.has(link)) return;
  prefetched.add(link);
  fetchTimeout(`http://${pc.address}/api/jobs`, 5000, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: link }),
  }).catch(() => prefetched.delete(link));
}

/** The playlist's own picture (Spotify / Deezer / YouTube cover), kept on the phone. */
async function savePlaylistImage(id: string, url: string) {
  if (getLibrary().playlists.find((p) => p.id === id)?.image) return;
  try {
    if (Platform.OS === 'web') return setPlaylistImage(id, url);
    const f = await File.downloadFileAsync(url, new File(artDir(), `pl_${id}.jpg`), { idempotent: true });
    setPlaylistImage(id, f.name);
  } catch (e) {
    console.warn('playlist cover', e);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Progress = (done: number, total: number, label: string) => void;

/** Have the PC download a link, then copy every finished song into the app. */
export async function downloadViaPC(pc: PCInfo, link: string, onProgress?: Progress): Promise<{ added: number; title: string }> {
  const base = `http://${pc.address}`;
  const start = await fetchTimeout(`${base}/api/jobs`, 10000, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: link }),
  });
  let job = (await start.json()) as Job;
  if (!start.ok) throw new Error(job.error || 'Le PC a refusé le lien');

  const saved = new Map<number, string>(); // item n → track id
  const failed = new Set<number>();
  let misses = 0;
  let playlistId: string | null = null;
  onProgress?.(0, 0, 'Le PC lit le lien…');

  while (true) {
    for (const it of job.items) {
      if (saved.has(it.n) || failed.has(it.n)) continue;
      if (it.status === 'error') {
        failed.add(it.n);
        continue;
      }
      if (it.status !== 'done' || !it.audio || !it.key) continue;
      try {
        const id = await savePCItem(base, { key: it.key, audio: it.audio, art: it.art, title: it.title, artist: it.artist, album: it.album, duration: it.duration });
        saved.set(it.n, id);
        // Playlists: create it with the first song and fill it as songs arrive,
        // so it exists even if the import is interrupted.
        if (job.kind === 'playlist') {
          if (!playlistId) {
            const name = job.title || 'Playlist importée';
            playlistId = getLibrary().playlists.find((p) => p.name === name)?.id ?? createPlaylist(name).id;
            if (job.cover) void savePlaylistImage(playlistId, job.cover);
          }
          addToPlaylist(playlistId, [id]);
        }
      } catch (e) {
        console.warn('pc save', it.title, e);
        failed.add(it.n);
      }
      onProgress?.(saved.size + failed.size, job.total, it.title);
    }
    const finished = job.status === 'done' || job.status === 'error';
    if (finished && job.items.every((i) => saved.has(i.n) || failed.has(i.n))) break;
    if (job.status === 'error' && !job.items.length) break;

    if (job.status !== 'resolving') {
      const busy = job.items.find((i) => i.status === 'downloading');
      onProgress?.(saved.size + failed.size, job.total, busy ? busy.title : 'Téléchargement…');
    }
    await sleep(1200);
    try {
      const r = await fetchTimeout(`${base}/api/jobs/${job.id}`, 8000);
      if (r.status === 404) throw new Error('Le PC a été redémarré pendant le téléchargement : recolle le lien');
      job = (await r.json()) as Job;
      misses = 0;
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Le PC a été')) throw e;
      if (++misses > 20) throw new Error('Le PC ne répond plus (Wi-Fi coupé ?) : recolle le lien plus tard');
    }
  }

  const ids = job.items.filter((i) => saved.has(i.n)).sort((a, b) => a.n - b.n).map((i) => saved.get(i.n)!);
  if (!ids.length) throw new Error(job.error || 'Rien n\'a pu être téléchargé');
  // Put the playlist in the same order as on Spotify / YouTube (songs arrive in any order).
  if (playlistId) reorderPlaylist(playlistId, ids);
  const title = ids.length === 1 ? getLibrary().tracks[ids[0]]?.title ?? job.title ?? '' : `${job.title ?? 'Playlist'} (${ids.length} titres)`;
  return { added: ids.length, title: failed.size ? `${title} · ${failed.size} introuvable${failed.size > 1 ? 's' : ''}` : title };
}

// ---------- downloaded ↔ streamed ----------
export const isFromPC = (t?: Track | null) => !!t && t.id.startsWith('pc:');
export const isStreamedFromPC = (t?: Track | null) => t?.source === 'pc';

/** Copy streamed songs onto the phone (offline). Returns how many were downloaded. */
export async function downloadToPhone(ids: string[], onProgress?: Progress): Promise<number> {
  const todo = ids.map((id) => getLibrary().tracks[id]).filter(isStreamedFromPC);
  if (!todo.length) return 0;
  const pc = await findPC();
  if (!pc) throw new Error('PC introuvable : il faut être sur le Wi-Fi (ou Tailscale) avec le PC allumé');
  const base = `http://${pc.address}`;
  let n = 0;
  for (const t of todo) {
    onProgress?.(n, todo.length, t.title);
    try {
      const saved = await saveDownloadedTrack(t.id, base + t.file, t.art ? base + t.art : null, t);
      replaceTrack({ ...saved, addedAt: t.addedAt });
      n++;
    } catch (e) {
      console.warn('downloadToPhone', t.title, e);
    }
  }
  return n;
}

/** Free space on the phone: delete the files, keep the songs playable in streaming from the PC. */
export function removeFromPhone(ids: string[]): number {
  let n = 0;
  for (const id of ids) {
    const t = getLibrary().tracks[id];
    if (!isFromPC(t) || isStreamedFromPC(t)) continue;
    const key = encodeURIComponent(t.id.slice(3));
    deleteTrackFiles(t);
    replaceTrack({ ...t, source: 'pc', file: `/files/${key}.mp3`, art: t.art ? `/files/${key}.cover.jpg` : undefined });
    n++;
  }
  return n;
}
