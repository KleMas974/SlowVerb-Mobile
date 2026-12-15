// "Coller un lien": add music from a pasted URL.
// - YouTube, Spotify, Deezer, Apple Music, SoundCloud, TikTok… → downloaded by the
//   home PC (SlowVerb PC), then copied into the app; if the PC can't be reached
//   the link waits in a list and is fetched as soon as the PC answers again.
// - audius.co           → the track / playlist (streamed)
// - archive.org/details → the item's audio files (streamed)
// - direct audio file, Google Drive, Dropbox links → downloaded into the app
import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { remember, resolveAudius } from './audius';
import { importAssets } from './importer';
import { addPendingLink, addToLibrary, getLibrary, removePendingLink, Track } from './library';
import { downloadViaPC, findPC, importInstant, Progress } from './pc';

export type LinkResult = { added: number; title: string; queued?: boolean };

// Sites the PC downloads from (yt-dlp, or a YouTube Music match for Spotify / Deezer / Apple).
const VIA_PC = /(^|\.)(youtube\.com|youtu\.be|spotify\.com|spotify\.link|deezer\.com|deezer\.page\.link|soundcloud\.com|music\.apple\.com|tiktok\.com|instagram\.com|bandcamp\.com|mixcloud\.com|vimeo\.com|dailymotion\.com|twitter\.com|x\.com)$/;

const AUDIO_EXT = /\.(mp3|m4a|aac|wav|flac|ogg|opus|aiff?)$/i;

export async function addFromLink(raw: string, onProgress?: Progress): Promise<LinkResult> {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new Error('Ce n\'est pas un lien valide');
  }
  const host = url.hostname.replace(/^www\./, '').toLowerCase();

  if (VIA_PC.test(host)) return viaPC(url.toString(), onProgress);
  if (host === 'audius.co') return fromAudius(url.toString());
  if (host === 'archive.org') return fromArchive(url);
  return fromDirect(url, onProgress);
}

async function viaPC(link: string, onProgress?: Progress): Promise<LinkResult> {
  onProgress?.(0, 0, 'Recherche du PC…');
  const pc = await findPC();
  if (!pc) {
    addPendingLink(link);
    return { added: 0, title: '', queued: true };
  }
  // Streaming mode: playlists / albums show up at once, each song is fetched when played.
  // (Even with "keep on the iPhone": importing a playlist never downloads it all — the ⬇ button does.)
  const instant = await importInstant(pc, link, onProgress);
  const r = instant ?? (await downloadViaPC(pc, link, onProgress));
  removePendingLink(link);
  return r;
}

/** Retry the links pasted while the PC was away. Returns how many were fetched. */
export async function retryPendingLinks(pending: string[], onProgress?: Progress): Promise<number> {
  if (!pending.length) return 0;
  const pc = await findPC();
  if (!pc) return 0;
  let n = 0;
  for (const link of pending) {
    try {
      n += ((await importInstant(pc, link, onProgress)) ?? (await downloadViaPC(pc, link, onProgress))).added;
      removePendingLink(link);
    } catch (e) {
      console.warn('pending', link, e);
    }
  }
  return n;
}

async function fromAudius(url: string): Promise<LinkResult> {
  const tracks = await resolveAudius(url);
  if (!tracks.length) throw new Error('Rien d\'écoutable sur ce lien Audius');
  remember(tracks).forEach(addToLibrary);
  return { added: tracks.length, title: tracks.length === 1 ? tracks[0].title : `${tracks.length} titres` };
}

// ---------- Internet Archive ----------
type IAFile = { name: string; format?: string; title?: string; artist?: string; creator?: string; album?: string; length?: string; source?: string };

async function fromArchive(url: URL): Promise<LinkResult> {
  const m = url.pathname.match(/^\/(?:details|download)\/([^/]+)(?:\/(.+))?/);
  if (!m) throw new Error('Lien archive.org non reconnu (il faut une page /details/…)');
  const id = m[1];
  const only = m[2] ? decodeURIComponent(m[2]) : null;
  const r = await fetch(`https://archive.org/metadata/${id}`);
  if (!r.ok) throw new Error('Élément archive.org introuvable');
  const j = (await r.json()) as { metadata?: { title?: string | string[]; creator?: string | string[] }; files?: IAFile[] };
  const first = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);
  const itemTitle = first(j.metadata?.title) || id;
  const creator = first(j.metadata?.creator);

  // archive.org keeps the uploaded file ("original") plus converted copies
  // ("derivative": VBR MP3, 64kb MP3, Ogg…). One entry per song: the original,
  // or its MP3 copy when the original isn't MP3 (FLAC/WAV are heavy to stream).
  const audio = (j.files ?? []).filter((f) => AUDIO_EXT.test(f.name));
  const originals = audio.filter((f) => f.source === 'original');
  let files: IAFile[];
  if (originals.length) {
    files = originals.map((o) => {
      if (/mp3$/i.test(o.name)) return o;
      const mp3 = audio.find((d) => d.source === 'derivative' && (d as IAFile & { original?: string }).original === o.name && /mp3$/i.test(d.name));
      return mp3 ? { ...mp3, title: mp3.title || o.title, artist: mp3.artist || o.artist, album: mp3.album || o.album } : o;
    });
  } else {
    files = audio;
  }
  if (only) files = files.filter((f) => f.name === only || (f as IAFile & { original?: string }).original === only);
  files = files.slice(0, 200);
  if (!files.length) throw new Error('Aucun fichier audio dans cet élément archive.org');

  const art = `https://archive.org/services/img/${id}`;
  const tracks: Track[] = files.map((f) => ({
    id: `ia:${id}/${f.name}`,
    title: f.title || f.name.replace(AUDIO_EXT, '').replace(/^\d+[\s._-]+/, '').replace(/_/g, ' '),
    artist: f.artist || f.creator || creator || 'Internet Archive',
    album: f.album || itemTitle,
    duration: parseLength(f.length),
    file: `https://archive.org/download/${id}/${f.name.split('/').map(encodeURIComponent).join('/')}`,
    art,
    addedAt: Date.now(),
    source: 'web',
  }));
  remember(tracks).forEach(addToLibrary);
  return { added: tracks.length, title: tracks.length === 1 ? tracks[0].title : itemTitle };
}

function parseLength(v?: string) {
  if (!v) return 0;
  if (v.includes(':')) return v.split(':').reduce((acc, x) => acc * 60 + Number(x), 0);
  return Number(v) || 0;
}

// ---------- direct files (Drive, Dropbox, any .mp3 link) ----------
function directUrl(url: URL): string {
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'drive.google.com') {
    const id = url.pathname.match(/\/file\/d\/([^/]+)/)?.[1] ?? url.searchParams.get('id');
    if (id) return `https://drive.google.com/uc?export=download&id=${id}`;
  }
  if (host.endsWith('dropbox.com')) {
    url.searchParams.set('dl', '1');
    return url.toString();
  }
  return url.toString();
}

function nameFrom(url: URL, disposition?: string | null) {
  const m = disposition?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  if (m) return decodeURIComponent(m[1]);
  const last = decodeURIComponent(url.pathname.split('/').pop() || '');
  return AUDIO_EXT.test(last) ? last : `${last || 'son'}.mp3`;
}

async function fromDirect(url: URL, onProgress?: Progress): Promise<LinkResult> {
  const target = directUrl(url);
  if (Platform.OS === 'web') {
    const r = await importAssets([{ uri: target, name: nameFrom(url) }]);
    if (!r.added) throw new Error('Ce lien ne mène pas à un fichier audio lisible');
    return { added: 1, title: nameFrom(url) };
  }
  // Native: download into the cache, then import like a picked file (tags, cover, offline).
  const tmp = new File(Paths.cache, `link-${Date.now()}`);
  let file: File;
  try {
    file = await File.downloadFileAsync(target, tmp);
  } catch {
    throw new Error('Téléchargement impossible (le lien est-il public ?)');
  }
  const size = file.info().size ?? 0;
  const head = size ? file.bytesSync().subarray(0, 16) : new Uint8Array();
  // Google Drive / Dropbox answer with an HTML page when the file isn't shared publicly.
  if (size < 1024 || String.fromCharCode(...head).trimStart().startsWith('<')) {
    file.delete();
    // A web page, not a file: the PC (yt-dlp) knows thousands of sites, let it try.
    if (!/drive\.google\.com|dropbox\.com/.test(url.hostname)) return viaPC(url.toString(), onProgress);
    throw new Error('Ce lien ne mène pas à un fichier audio (partage public activé ?)');
  }
  const r = await importAssets([{ uri: file.uri, name: nameFrom(url) }]);
  if (file.exists) file.delete();
  if (!r.added) throw new Error('Fichier téléchargé mais illisible');
  return { added: 1, title: nameFrom(url) };
}
