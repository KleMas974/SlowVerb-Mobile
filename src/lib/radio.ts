// Radio: start from a song, the queue fills with similar songs (YouTube Music's radio).
// Songs she already has play from her library; the others play like search results
// (the PC fetches them when they come up), nothing is added to the library.
import { getLibrary, rememberTracks, Track, UNKNOWN_ALBUM, UNKNOWN_ARTIST } from './library';
import { radioFor, searchSongs, YtResult } from './ytsearch';
import { extendQueue, radioQueue } from '../audio/player';

const toSeconds = (d: string) => (d || '').split(':').reduce((a, x) => a * 60 + (Number(x) || 0), 0);
const YT_ID = /^[\w-]{11}$/;

/** The YouTube id of a song: from where it came from, or by searching its name. */
async function ytIdOf(t: Track): Promise<string> {
  const fromId = t.id.match(/^pc:([\w-]{11})$/)?.[1];
  if (fromId) return fromId;
  const url = (t.lazy as { url?: string } | undefined)?.url ?? (t.id.startsWith('lz:') ? t.id.slice(3) : '');
  const v = url.match(/[?&]v=([\w-]{11})/)?.[1] ?? url.match(/youtu\.be\/([\w-]{11})/)?.[1];
  if (v) return v;
  const hit = (await searchSongs(`${t.artist === UNKNOWN_ARTIST ? '' : t.artist} ${t.title}`.trim()))[0];
  if (!hit || !YT_ID.test(hit.id)) throw new Error('Pas de radio trouvée pour ce son');
  return hit.id;
}

/** Library id for a radio song (her own copy when she has it). */
function idFor(r: YtResult): string {
  const lib = getLibrary();
  if (lib.tracks[`pc:${r.id}`]) return `pc:${r.id}`;
  const link = `https://music.youtube.com/watch?v=${r.id}`;
  const id = `lz:${link}`;
  if (!lib.tracks[id]) {
    rememberTracks([
      { id, title: r.title, artist: r.artist || UNKNOWN_ARTIST, album: r.album || UNKNOWN_ALBUM, duration: toSeconds(r.duration), file: '', art: r.thumb, addedAt: Date.now(), source: 'lazy', lazy: { url: link } },
    ]);
  }
  return id;
}

const seen = new Set<string>(); // YouTube ids already in this radio (no repeats)

/** Start a radio from this song: it keeps playing (or starts), the queue after it becomes the radio. */
export async function startRadio(t: Track) {
  const vid = await ytIdOf(t);
  const list = (await radioFor(vid)).filter((r) => r.id !== vid);
  if (!list.length) throw new Error('Pas de radio trouvée pour ce son');
  seen.clear();
  seen.add(vid);
  list.forEach((r) => seen.add(r.id));
  radioQueue(t.id, list.map(idFor), async (lastId) => {
    // Near the end: more songs, from the last one, so the radio never stops.
    const last = getLibrary().tracks[lastId];
    if (!last) return;
    const more = (await radioFor(await ytIdOf(last))).filter((r) => !seen.has(r.id));
    more.forEach((r) => seen.add(r.id));
    extendQueue(more.map(idFor));
  });
  return list.length;
}
