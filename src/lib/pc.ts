// Talk to "SlowVerb PC" (pc-server/server.js) on the home Wi-Fi: the PC downloads
// YouTube / Spotify / Deezer / Apple Music / SoundCloud links, the phone then copies
// the MP3s + covers into the app (they stay on the phone, offline, for good).
import { Platform } from 'react-native';
import * as Network from 'expo-network';
import { saveDownloadedTrack } from './importer';
import { addToLibrary, addToPlaylist, addTracks, createPlaylist, getLibrary, setPC, Track } from './library';

export const PC_PORT = 47800;

type Ping = { app: string; version: number; name: string; songs: number };
export type PCInfo = { address: string; name: string };

type JobItem = {
  n: number; status: 'pending' | 'downloading' | 'done' | 'error'; title: string; artist: string; error: string | null;
  album?: string; duration?: number; audio?: string; art?: string | null; key?: string;
};
type Job = {
  id: string; status: 'resolving' | 'running' | 'done' | 'error'; kind: string | null; title: string | null;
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
    return j.app === 'slowverb-pc' ? { address, name: j.name } : null;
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
  onProgress?.(0, 0, 'Le PC lit le lien…');

  while (true) {
    for (const it of job.items) {
      if (saved.has(it.n) || failed.has(it.n)) continue;
      if (it.status === 'error') {
        failed.add(it.n);
        continue;
      }
      if (it.status !== 'done' || !it.audio || !it.key) continue;
      const id = `pc:${it.key}`;
      try {
        const existing = getLibrary().tracks[id];
        if (existing) {
          addToLibrary(id);
        } else {
          const t: Track = await saveDownloadedTrack(id, base + it.audio, it.art ? base + it.art : null, {
            title: it.title, artist: it.artist, album: it.album, duration: it.duration,
          });
          addTracks([t]);
        }
        saved.set(it.n, id);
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
  if (job.kind === 'playlist' && ids.length > 1) {
    const existing = getLibrary().playlists.find((p) => p.name === job.title);
    if (existing) addToPlaylist(existing.id, ids);
    else createPlaylist(job.title || 'Playlist importée', ids);
  }
  const title = ids.length === 1 ? getLibrary().tracks[ids[0]]?.title ?? job.title ?? '' : `${job.title ?? 'Playlist'} (${ids.length} titres)`;
  return { added: ids.length, title: failed.size ? `${title} · ${failed.size} introuvable${failed.size > 1 ? 's' : ''}` : title };
}
