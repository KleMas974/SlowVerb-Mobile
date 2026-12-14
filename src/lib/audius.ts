// Audius: free, legal music uploaded by artists, with a public API.
// https://docs.audius.org — every request carries app_name.
import { rememberTracks, Track } from './library';

const API = 'https://api.audius.co/v1';
const APP = 'SlowVerb';
// Long DJ mixes are skipped: the engine decodes a whole song in memory.
const MAX_SECONDS = 12 * 60;

type AudiusTrack = {
  id: string;
  title: string;
  duration: number;
  genre?: string;
  is_streamable?: boolean;
  is_stream_gated?: boolean;
  access?: { stream?: boolean };
  artwork?: Record<string, string> | null;
  user?: { name?: string; handle?: string };
};

export type OnlineTrack = Track & { genre?: string };

function toTrack(a: AudiusTrack): OnlineTrack {
  return {
    id: 'audius:' + a.id,
    title: a.title,
    artist: a.user?.name || a.user?.handle || 'Audius',
    album: 'Audius',
    duration: a.duration,
    file: `${API}/tracks/${a.id}/stream?app_name=${APP}`,
    art: a.artwork?.['480x480'] || a.artwork?.['150x150'] || undefined,
    addedAt: Date.now(),
    source: 'audius',
    genre: a.genre,
  };
}

const playable = (a: AudiusTrack) =>
  a.is_streamable !== false && !a.is_stream_gated && a.access?.stream !== false && a.duration > 0 && a.duration <= MAX_SECONDS;

async function get(path: string, signal?: AbortSignal): Promise<OnlineTrack[]> {
  const sep = path.includes('?') ? '&' : '?';
  const r = await fetch(`${API}${path}${sep}app_name=${APP}`, { signal });
  if (!r.ok) throw new Error(`Audius ${r.status}`);
  const json = (await r.json()) as { data?: AudiusTrack[] };
  return (json.data ?? []).filter(playable).map(toTrack);
}

export function searchAudius(query: string, signal?: AbortSignal) {
  return get(`/tracks/search?query=${encodeURIComponent(query)}&limit=25`, signal);
}

export function trendingAudius(signal?: AbortSignal) {
  return get('/tracks/trending?limit=30', signal);
}

/** Make an online result playable / likeable: stores it (not shown in "Tous les titres"). */
export function remember(tracks: OnlineTrack[]) {
  rememberTracks(tracks.map(({ genre: _g, ...t }) => t));
  return tracks.map((t) => t.id);
}

/** Tracks behind an audius.co link (a track, a playlist or an album). */
export async function resolveAudius(url: string): Promise<OnlineTrack[]> {
  const r = await fetch(`${API}/resolve?url=${encodeURIComponent(url)}&app_name=${APP}`);
  if (!r.ok) throw new Error('Lien Audius introuvable');
  const json = (await r.json()) as { data?: AudiusTrack | (AudiusTrack & { playlist_name?: string; id: string })[] | { id: string; playlist_name?: string } };
  const d = json.data as unknown;
  const one = Array.isArray(d) ? d[0] : d;
  if (!one || typeof one !== 'object') throw new Error('Lien Audius introuvable');
  if ('playlist_name' in (one as object)) return get(`/playlists/${(one as { id: string }).id}/tracks?`);
  const t = one as AudiusTrack;
  if (t.duration > MAX_SECONDS) throw new Error('Ce son dure plus de 12 min (mix) : trop long pour l\'app');
  if (!playable(t)) throw new Error('Ce son Audius n\'est pas disponible en écoute libre');
  return [toTrack(t)];
}
