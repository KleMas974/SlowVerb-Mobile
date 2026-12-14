// "Coller un lien": add music from a pasted URL.
// - audius.co           → the track / playlist (streamed)
// - archive.org/details → the item's audio files (streamed)
// - direct audio file, Google Drive, Dropbox, iCloud/WeTransfer direct links → downloaded into the app
// Streaming-service links (YouTube, Spotify, Deezer, SoundCloud, Apple Music…) are refused:
// their audio is protected and can't be taken out of their apps.
import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { remember, resolveAudius } from './audius';
import { importAssets } from './importer';
import { addToLibrary, Track } from './library';

export type LinkResult = { added: number; title: string };

const PROTECTED: [RegExp, string][] = [
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$|music\.youtube\.com$/, 'YouTube'],
  [/(^|\.)spotify\.com$|spotify\.link$/, 'Spotify'],
  [/(^|\.)deezer\.com$|deezer\.page\.link$/, 'Deezer'],
  [/(^|\.)soundcloud\.com$|on\.soundcloud\.com$/, 'SoundCloud'],
  [/music\.apple\.com$/, 'Apple Music'],
  [/(^|\.)tiktok\.com$/, 'TikTok'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
];

const AUDIO_EXT = /\.(mp3|m4a|aac|wav|flac|ogg|opus|aiff?)$/i;

export async function addFromLink(raw: string): Promise<LinkResult> {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new Error('Ce n\'est pas un lien valide');
  }
  const host = url.hostname.replace(/^www\./, '').toLowerCase();

  const blocked = PROTECTED.find(([re]) => re.test(host));
  if (blocked) {
    throw new Error(`Les sons ${blocked[1]} sont protégés : l'app ne peut pas les récupérer. Importe le fichier audio à la place.`);
  }

  if (host === 'audius.co') return fromAudius(url.toString());
  if (host === 'archive.org') return fromArchive(url);
  return fromDirect(url);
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

async function fromDirect(url: URL): Promise<LinkResult> {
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
    throw new Error('Ce lien ne mène pas à un fichier audio (partage public activé ?)');
  }
  const r = await importAssets([{ uri: file.uri, name: nameFrom(url) }]);
  if (file.exists) file.delete();
  if (!r.added) throw new Error('Fichier téléchargé mais illisible');
  return { added: 1, title: nameFrom(url) };
}
