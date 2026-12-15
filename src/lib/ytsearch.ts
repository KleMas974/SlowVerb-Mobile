// Search YouTube Music (songs) and YouTube (videos) from the app.
// Searching is a plain public request, so the phone does it by itself (even away from home);
// adding a result then goes through SlowVerb PC like a pasted link.
// The web preview can't call YouTube (browser CORS), so there it goes through the PC.
import { Platform } from 'react-native';
import { getLibrary } from './library';

export type YtResult = { id: string; title: string; artist: string; album: string; duration: string; thumb?: string; kind: 'song' | 'video' };

const SONGS = 'EgWKAQIIAWoQEAMQBBAJEAoQBRAREBAQFQ=='; // YouTube Music "Titres" filter
const VIDEOS = 'EgIQAQ=='; // YouTube "Vidéos" filter

async function call(kind: 'music' | 'web' | 'music-browse' | 'music-next', body: object, signal?: AbortSignal) {
  const direct = {
    music: 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
    'music-browse': 'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
    'music-next': 'https://music.youtube.com/youtubei/v1/next?prettyPrint=false',
    web: 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
  }[kind];
  const url = Platform.OS === 'web' ? `http://${getLibrary().pc?.address ?? 'localhost:47800'}/api/yt/${kind}` : direct;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// Walk the (deeply nested) answer and collect every object under `key`.
function collect(o: unknown, key: string, out: any[] = []): any[] {
  if (!o || typeof o !== 'object') return out;
  const rec = o as Record<string, unknown>;
  if (rec[key]) out.push(rec[key]);
  for (const k in rec) collect(rec[k], key, out);
  return out;
}

const big = (u?: string) => u?.replace(/=w\d+-h\d+/, '=w544-h544').replace(/\/(default|mqdefault|hqdefault|sddefault)\.jpg.*/, '/hqdefault.jpg');

export async function searchSongs(q: string, signal?: AbortSignal): Promise<YtResult[]> {
  const j = await call('music', { context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'fr', gl: 'FR' } }, query: q, params: SONGS }, signal);
  const runs = (c: any): any[] => c?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];
  return collect(j, 'musicResponsiveListItemRenderer')
    .map((it): YtResult | null => {
      const t = runs(it.flexColumns?.[0]);
      const id = it.playlistItemData?.videoId || t[0]?.navigationEndpoint?.watchEndpoint?.videoId;
      if (!id) return null;
      const meta = runs(it.flexColumns?.[1]).map((x) => x.text).join('').split(' • ');
      return {
        id,
        title: t.map((x) => x.text).join(''),
        artist: meta[0] ?? '',
        album: meta.length > 2 ? meta[1] : '',
        duration: meta[meta.length - 1] ?? '',
        thumb: big(it.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.at(-1)?.url),
        kind: 'song',
      };
    })
    .filter((x): x is YtResult => !!x)
    .slice(0, 15);
}

/** "The Weeknd - Blinding Lights (Official Video)" by "TheWeekndVEVO" → title "Blinding Lights", artist "The Weeknd". */
export function cleanVideo(rawTitle: string, channel: string) {
  let title = rawTitle;
  let artist = channel.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s*(official|officiel)$/i, '').trim();
  const m = title.match(/^(.+?)\s+[-–—|]\s+(.+)$/);
  if (m) {
    artist = m[1].trim();
    title = m[2];
  }
  title = title
    .replace(/\s*[([]\s*(official|officiel|music video|clip|lyrics?|paroles|audio|video|vidéo|visualizer|hd|4k|mv)[^)\]]*[)\]]/gi, '')
    .replace(/\s*(\/\/|\|).*$/, '')
    .replace(/\s+(clip officiel|official (music )?video|audio officiel)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  // "Rimkus (ft. Ninho)" as the artist: the feat goes with the title.
  const feat = artist.match(/\s*[([]?\s*\b(feat\.?|ft\.?)\s+([^)\]]+)[)\]]?\s*$/i);
  if (feat && feat.index) {
    artist = artist.slice(0, feat.index).trim();
    title = `${title} (feat. ${feat[2].trim()})`;
  }
  return { title: title || rawTitle, artist };
}

export async function searchVideos(q: string, signal?: AbortSignal): Promise<YtResult[]> {
  const j = await call('web', { context: { client: { clientName: 'WEB', clientVersion: '2.20250101.01.00', hl: 'fr', gl: 'FR' } }, query: q, params: VIDEOS }, signal);
  return collect(j, 'videoRenderer')
    .map((v): YtResult | null =>
      v.videoId && v.lengthText
        ? {
            id: v.videoId,
            ...cleanVideo(v.title?.runs?.map((x: any) => x.text).join('') ?? '', v.ownerText?.runs?.[0]?.text ?? ''),
            album: '',
            duration: v.lengthText?.simpleText ?? '',
            thumb: v.thumbnail?.thumbnails?.at(-1)?.url,
            kind: 'video',
          }
        : null,
    )
    .filter((x): x is YtResult => !!x)
    .slice(0, 20);
}

export const linkFor = (r: YtResult) => (r.kind === 'song' ? `https://music.youtube.com/watch?v=${r.id}` : `https://www.youtube.com/watch?v=${r.id}`);

// ---------- artists (YouTube Music) ----------
const MUSIC_CTX = { client: { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'fr', gl: 'FR' } };
const ARTISTS = 'EgWKAQIgAWoQEAMQBBAJEAoQBRAREBAQFQ=='; // "Artistes" filter

export type YtArtist = { browseId: string; name: string; thumb?: string; subtitle?: string };
export type YtAlbum = { title: string; year: string; thumb?: string; list: string };
export type ArtistPage = {
  name: string;
  thumb?: string;
  songs: YtResult[];
  allSongs?: string; // browseId of the full songs list
  albums: YtAlbum[];
  singles: YtAlbum[];
  similar: YtArtist[];
};

const text = (r: any): string => r?.runs?.map((x: any) => x.text).join('') ?? r?.simpleText ?? '';
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

export async function searchArtists(q: string, signal?: AbortSignal): Promise<YtArtist[]> {
  const j = await call('music', { context: MUSIC_CTX, query: q, params: ARTISTS }, signal);
  return collect(j, 'musicResponsiveListItemRenderer')
    .map((it): YtArtist | null => {
      const browseId = it.navigationEndpoint?.browseEndpoint?.browseId;
      if (!browseId?.startsWith('UC')) return null;
      return {
        browseId,
        name: text(it.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text),
        subtitle: text(it.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text).split(' • ').pop(),
        thumb: big(it.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.at(-1)?.url),
      };
    })
    .filter((x): x is YtArtist => !!x)
    .slice(0, 5);
}

/** The YouTube Music artist with this name (exact name first). */
export async function findArtist(name: string, signal?: AbortSignal): Promise<YtArtist | null> {
  const list = await searchArtists(name, signal);
  return list.find((a) => norm(a.name) === norm(name)) ?? list[0] ?? null;
}

function songRow(it: any): YtResult | null {
  const cols = (it.flexColumns ?? []).map((c: any) => c.musicResponsiveListItemFlexColumnRenderer?.text);
  const id = it.playlistItemData?.videoId || cols[0]?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId;
  if (!id) return null;
  return {
    id,
    title: text(cols[0]),
    artist: text(cols[1]),
    album: cols.length > 3 ? text(cols[3]) : cols.length > 2 && !/lectures|plays|vues/i.test(text(cols[2])) ? text(cols[2]) : '',
    duration: text(it.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text),
    thumb: big(it.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.at(-1)?.url),
    kind: 'song',
  };
}

function twoRow(it: any): YtAlbum | null {
  const list = JSON.stringify(it.thumbnailOverlay ?? {}).match(/"playlistId":"([^"]+)"/)?.[1];
  if (!list) return null;
  return {
    title: text(it.title),
    year: text(it.subtitle),
    thumb: big(it.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails?.at(-1)?.url),
    list,
  };
}

export async function artistPage(browseId: string, signal?: AbortSignal): Promise<ArtistPage> {
  const j = await call('music-browse', { context: MUSIC_CTX, browseId }, signal);
  const h: any = Object.values(j.header ?? {})[0] ?? {};
  const page: ArtistPage = {
    name: text(h.title),
    thumb: h.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.at(-1)?.url?.replace(/=w\d+-h\d+[^&]*$/, '=w720-h720-p-l90-rj'),
    songs: [],
    albums: [],
    singles: [],
    similar: [],
  };
  const sections: any[] = j.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  for (const sec of sections) {
    if (sec.musicShelfRenderer) {
      const sh = sec.musicShelfRenderer;
      page.songs = (sh.contents ?? []).map((c: any) => c.musicResponsiveListItemRenderer && songRow(c.musicResponsiveListItemRenderer)).filter(Boolean);
      page.allSongs = sh.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ?? sh.bottomEndpoint?.browseEndpoint?.browseId;
      continue;
    }
    const car = sec.musicCarouselShelfRenderer;
    if (!car) continue;
    const title = norm(text(car.header?.musicCarouselShelfBasicHeaderRenderer?.title));
    const items = (car.contents ?? []).map((c: any) => c.musicTwoRowItemRenderer).filter(Boolean);
    if (title.startsWith('album')) page.albums = items.map(twoRow).filter(Boolean);
    else if (title.startsWith('single')) page.singles = items.map(twoRow).filter(Boolean);
    else if (title.includes('aimerez') || title.includes('fans might') || title.includes('similaires'))
      page.similar = items
        .map((it: any) => {
          const id = it.navigationEndpoint?.browseEndpoint?.browseId;
          return id?.startsWith('UC') ? { browseId: id, name: text(it.title), subtitle: text(it.subtitle), thumb: big(it.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails?.at(-1)?.url) } : null;
        })
        .filter(Boolean);
  }
  return page;
}

/** All songs of a YouTube Music list (the artist's "Tout afficher"). */
export async function listSongs(browseId: string, signal?: AbortSignal): Promise<YtResult[]> {
  const j = await call('music-browse', { context: MUSIC_CTX, browseId }, signal);
  return collect(j, 'musicResponsiveListItemRenderer').map(songRow).filter((x): x is YtResult => !!x);
}

export const albumLink = (a: YtAlbum) => `https://music.youtube.com/playlist?list=${a.list}`;

// ---------- radio ----------
/** YouTube Music's radio for a song: ~50 similar songs (the first one is the song itself). */
export async function radioFor(videoId: string, signal?: AbortSignal): Promise<YtResult[]> {
  const j = await call('music-next', { context: MUSIC_CTX, videoId, playlistId: 'RDAMVM' + videoId, isAudioOnly: true }, signal);
  return collect(j, 'playlistPanelVideoRenderer')
    .map((v): YtResult | null => {
      if (!v.videoId) return null;
      const by = text(v.longBylineText).split(' • ');
      const c = cleanVideo(text(v.title), by[0] ?? '');
      const isMusic = /googleusercontent/.test(v.thumbnail?.thumbnails?.at(-1)?.url ?? '');
      return {
        id: v.videoId,
        title: c.title,
        artist: (by[0] ?? c.artist).replace(/ et /g, ', '),
        album: isMusic && by.length > 2 ? by[1] : '',
        duration: text(v.lengthText),
        thumb: isMusic ? big(v.thumbnail?.thumbnails?.at(-1)?.url) : `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
        kind: 'song',
      };
    })
    .filter((x): x is YtResult => !!x);
}
