// Search YouTube Music (songs) and YouTube (videos) from the app.
// Searching is a plain public request, so the phone does it by itself (even away from home);
// adding a result then goes through SlowVerb PC like a pasted link.
// The web preview can't call YouTube (browser CORS), so there it goes through the PC.
import { Platform } from 'react-native';
import { getLibrary } from './library';

export type YtResult = { id: string; title: string; artist: string; album: string; duration: string; thumb?: string; kind: 'song' | 'video' };

const SONGS = 'EgWKAQIIAWoQEAMQBBAJEAoQBRAREBAQFQ=='; // YouTube Music "Titres" filter
const VIDEOS = 'EgIQAQ=='; // YouTube "Vidéos" filter

async function call(kind: 'music' | 'web', body: object, signal?: AbortSignal) {
  const direct = kind === 'music' ? 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false' : 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false';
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

export async function searchVideos(q: string, signal?: AbortSignal): Promise<YtResult[]> {
  const j = await call('web', { context: { client: { clientName: 'WEB', clientVersion: '2.20250101.01.00', hl: 'fr', gl: 'FR' } }, query: q, params: VIDEOS }, signal);
  return collect(j, 'videoRenderer')
    .map((v): YtResult | null =>
      v.videoId && v.lengthText
        ? {
            id: v.videoId,
            title: v.title?.runs?.map((x: any) => x.text).join('') ?? '',
            artist: v.ownerText?.runs?.[0]?.text ?? '',
            album: '',
            duration: v.lengthText?.simpleText ?? '',
            thumb: v.thumbnail?.thumbnails?.at(-1)?.url,
            kind: 'video',
          }
        : null,
    )
    .filter((x): x is YtResult => !!x)
    .slice(0, 10);
}

export const linkFor = (r: YtResult) => (r.kind === 'song' ? `https://music.youtube.com/watch?v=${r.id}` : `https://www.youtube.com/watch?v=${r.id}`);
