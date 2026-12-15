// Synced lyrics from LRCLIB (free, open database: lrclib.net). Only the song title,
// artist, album and duration are sent. Results are kept on the phone (also "none found").
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { Track } from './library';

export type LyricLine = { t: number; text: string };
export type Lyrics = { synced: LyricLine[] | null; plain: string | null; duration?: number } | null;

const API = 'https://lrclib.net/api';
const memory = new Map<string, Lyrics>();
const dir = () => new Directory(Paths.document, 'lyrics');
const fileFor = (id: string) => new File(dir(), id.replace(/[^\w-]+/g, '_') + '.json');

function readCache(id: string): Lyrics | undefined {
  if (memory.has(id)) return memory.get(id);
  try {
    if (Platform.OS === 'web') {
      const raw = globalThis.localStorage?.getItem('lyrics:' + id);
      return raw ? (JSON.parse(raw) as Lyrics) : undefined;
    }
    const f = fileFor(id);
    return f.exists ? (JSON.parse(f.textSync()) as Lyrics) : undefined;
  } catch {
    return undefined;
  }
}

function writeCache(id: string, l: Lyrics) {
  memory.set(id, l);
  try {
    const raw = JSON.stringify(l);
    if (Platform.OS === 'web') return globalThis.localStorage?.setItem('lyrics:' + id, raw);
    if (!dir().exists) dir().create({ intermediates: true });
    fileFor(id).write(raw);
  } catch {}
}

/** "Song (feat. X) [From Movie] - Remastered 2011" → "Song" */
export const cleanTitle = (s: string) =>
  s
    .replace(/\s*[([](feat|ft|with|from|prod)\.?[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(.*remaster.*|live.*|radio edit|single version|official.*)$/i, '')
    .trim();
const firstArtist = (s: string) => s.split(/,|&| x | feat\.? | ft\.? /i)[0].trim();

export function parseLRC(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const line of lrc.split(/\r?\n/)) {
    const times = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!times.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of times) out.push({ t: Number(m[1]) * 60 + Number(m[2]), text });
  }
  return out.sort((a, b) => a.t - b.t);
}

type Hit = { syncedLyrics?: string | null; plainLyrics?: string | null; instrumental?: boolean; duration?: number };

async function get(url: string): Promise<Hit | Hit[] | null> {
  const r = await fetch(url, Platform.OS === 'web' ? undefined : { headers: { 'User-Agent': 'MariRiRi (github.com/KleMas974/SlowVerb-Mobile)' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`lrclib ${r.status}`);
  return r.json();
}

const toLyrics = (h: Hit): Lyrics =>
  h.instrumental
    ? { synced: null, plain: '♪ Instrumental' }
    : { synced: h.syncedLyrics ? parseLRC(h.syncedLyrics) : null, plain: h.plainLyrics || null, duration: h.duration || undefined };

/**
 * Synced lyrics are timed on one version of the song. If the one playing is longer or shorter
 * (a music video with an intro, a live…), following them would be wrong: show them still instead.
 */
export function syncedFor(l: Lyrics, playingDuration: number): LyricLine[] | null {
  if (!l?.synced?.length) return null;
  if (!l.duration || !(playingDuration > 0)) return l.synced;
  return Math.abs(l.duration - playingDuration) <= 4 ? l.synced : null;
}

export async function fetchLyrics(t: Track): Promise<Lyrics> {
  const cached = readCache(t.id);
  // Saved before 0.7.1 without the version's duration: look again once (to spot clips with an intro).
  if (cached !== undefined && !(cached?.synced && cached.duration === undefined)) return cached;
  const title = cleanTitle(t.title);
  const artist = firstArtist(t.artist);
  let found: Lyrics = null;
  const q = new URLSearchParams({ track_name: title, artist_name: artist });
  if (t.duration) q.set('duration', String(Math.round(t.duration)));
  const exact = (await get(`${API}/get?${q}`)) as Hit | null;
  if (exact && (exact.syncedLyrics || exact.plainLyrics || exact.instrumental)) found = toLyrics(exact);
  if (!found) {
    const list = ((await get(`${API}/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`)) as Hit[] | null) ?? [];
    // prefer synced lyrics with a close duration
    const close = (h: Hit) => !t.duration || !h.duration || Math.abs(h.duration - t.duration) < 6;
    const best = list.find((h) => h.syncedLyrics && close(h)) ?? list.find((h) => h.plainLyrics && close(h));
    if (best) found = toLyrics(best);
  }
  writeCache(t.id, found);
  return found;
}

/** Index of the line being sung at `pos` seconds (-1 before the first). */
export function currentLine(lines: LyricLine[], pos: number) {
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= pos + 0.25) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
