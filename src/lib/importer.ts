// Import audio files into the app: copy them into the app's documents folder,
// read their tags and cover, and add them to the library.
import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { getAudioDuration } from 'react-native-audio-api';
import { addTracks, getLibrary, isOnline, newId, Track, UNKNOWN_ALBUM, UNKNOWN_ARTIST } from './library';

// Songs streamed from SlowVerb PC keep a path (/files/…): the PC address can change (home Wi-Fi / Tailscale).
export const fromPC = (p: string) => `http://${getLibrary().pc?.address ?? 'localhost:47800'}${p}`;
import { guessFromFileName, readTags, Tags } from './tags';

export const musicDir = () => new Directory(Paths.document, 'music');
export const artDir = () => new Directory(Paths.document, 'art');

// Paths are stored relative to <documents>, because the absolute app folder
// path on iOS can change between installs / re-signs.
export function trackUri(t: Track) {
  if (t.source === 'pc') return fromPC(t.file);
  if (Platform.OS === 'web' || isOnline(t)) return t.file;
  return new File(musicDir(), t.file).uri;
}

export function artUri(t?: Track | null) {
  if (!t?.art) return undefined;
  if (t.source === 'pc') return /^https?:/.test(t.art) ? t.art : fromPC(t.art);
  if (Platform.OS === 'web' || isOnline(t)) return t.art;
  return new File(artDir(), t.art).uri;
}

/** Playlist picture (see Playlist.image). */
export function playlistImageUri(img?: string) {
  if (!img) return undefined;
  if (Platform.OS === 'web' || /^(https?:|data:|blob:|file:)/.test(img)) return img;
  return new File(artDir(), img).uri;
}

export type ImportResult = { added: number; failed: string[] };

export async function pickAndImport(onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  const res = await DocumentPicker.getDocumentAsync({ type: 'audio/*', multiple: true, copyToCacheDirectory: true });
  if (res.canceled) return { added: 0, failed: [] };
  return importAssets(
    res.assets.map((a) => ({ uri: a.uri, name: a.name, file: (a as { file?: Blob }).file })),
    onProgress,
  );
}

type Incoming = { uri: string; name: string; file?: Blob };

export async function importAssets(assets: Incoming[], onProgress?: (done: number, total: number) => void): Promise<ImportResult> {
  const added: Track[] = [];
  const failed: string[] = [];
  for (let i = 0; i < assets.length; i++) {
    try {
      added.push(Platform.OS === 'web' ? await importWeb(assets[i]) : await importNative(assets[i]));
    } catch (e) {
      console.warn('import', assets[i].name, e);
      failed.push(assets[i].name);
    }
    onProgress?.(i + 1, assets.length);
  }
  if (added.length) addTracks(added);
  return { added: added.length, failed };
}

function makeTrack(id: string, name: string, tags: Tags, duration: number, file: string, art?: string): Track {
  const guess = guessFromFileName(name);
  return {
    id,
    title: tags.title || guess.title || name,
    artist: tags.artist || guess.artist || UNKNOWN_ARTIST,
    album: tags.album || UNKNOWN_ALBUM,
    duration,
    file,
    art,
    addedAt: Date.now(),
  };
}

async function importNative(a: Incoming): Promise<Track> {
  const id = newId();
  const ext = (a.name.match(/\.([a-z0-9]+)$/i)?.[1] ?? 'mp3').toLowerCase();
  const md = musicDir();
  if (!md.exists) md.create({ intermediates: true });
  const dest = new File(md, `${id}.${ext}`);
  new File(a.uri).copySync(dest);

  const bytes = await dest.bytes();
  const tags = readTags(bytes);
  let art: string | undefined;
  if (tags.picture?.data.length) {
    const ad = artDir();
    if (!ad.exists) ad.create({ intermediates: true });
    art = `${id}.${tags.picture.mime.includes('png') ? 'png' : 'jpg'}`;
    const af = new File(ad, art);
    af.create({ overwrite: true });
    af.writeSync(tags.picture.data);
  }
  let duration = 0;
  try {
    duration = await getAudioDuration(dest.uri);
  } catch {}
  return makeTrack(id, a.name, tags, duration, `${id}.${ext}`, art);
}

// Dev preview only: files live as blob URLs for the session, covers as data URLs.
async function importWeb(a: Incoming): Promise<Track> {
  const id = newId();
  const blob: Blob = a.file ?? ((await fetch(a.uri).then((r) => r.blob())) as Blob);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const tags = readTags(bytes);
  const url = URL.createObjectURL(blob);
  let art: string | undefined;
  if (tags.picture?.data.length) {
    let bin = '';
    const d = tags.picture.data;
    for (let i = 0; i < d.length; i += 0x8000) bin += String.fromCharCode(...d.subarray(i, i + 0x8000));
    art = `data:${tags.picture.mime};base64,${btoa(bin)}`;
  }
  const duration = await new Promise<number>((resolve) => {
    const el = new Audio();
    el.preload = 'metadata';
    el.onloadedmetadata = () => resolve(isFinite(el.duration) ? el.duration : 0);
    el.onerror = () => resolve(0);
    el.src = url;
  });
  return makeTrack(id, a.name, tags, duration, url, art);
}

/** Save a song downloaded elsewhere (the home PC, or the phone itself) into the app:
 *  audio + cover go to <documents>/music and /art, so it plays offline for good. */
export async function saveDownloadedTrack(
  id: string,
  audioUrl: string,
  artUrl: string | null | undefined,
  meta: { title: string; artist: string; album?: string; duration?: number },
): Promise<Track> {
  const base = id.replace(/[^\w-]+/g, '_');
  let file = audioUrl;
  let art = artUrl || undefined;
  if (Platform.OS !== 'web') {
    const md = musicDir();
    if (!md.exists) md.create({ intermediates: true });
    const dest = new File(md, `${base}.mp3`);
    await File.downloadFileAsync(audioUrl, dest, { idempotent: true });
    if ((dest.info().size ?? 0) < 1024) {
      dest.delete();
      throw new Error('fichier vide');
    }
    file = dest.name;
    art = undefined;
    if (artUrl) {
      try {
        const ad = artDir();
        if (!ad.exists) ad.create({ intermediates: true });
        const af = await File.downloadFileAsync(artUrl, new File(ad, `${base}.jpg`), { idempotent: true });
        art = af.name;
      } catch {}
    }
  }
  let duration = meta.duration || 0;
  if (!duration && Platform.OS !== 'web') {
    try {
      duration = await getAudioDuration(new File(musicDir(), file).uri);
    } catch {}
  }
  return {
    id,
    title: meta.title || 'Sans titre',
    artist: meta.artist || UNKNOWN_ARTIST,
    album: meta.album || UNKNOWN_ALBUM,
    duration,
    file,
    art,
    addedAt: Date.now(),
  };
}

export function deleteTrackFiles(t: Track) {
  if (Platform.OS === 'web' || isOnline(t)) return;
  try {
    const f = new File(musicDir(), t.file);
    if (f.exists) f.delete();
    if (t.art) {
      const a = new File(artDir(), t.art);
      if (a.exists) a.delete();
    }
  } catch (e) {
    console.warn('deleteTrackFiles', e);
  }
}

// Dev-only (web): window.postMessage({ svImport: [{ uri, name }] }) imports files
// without the system picker, to exercise the UI in a browser.
if (__DEV__ && Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('message', (ev: MessageEvent) => {
    if (Array.isArray(ev.data?.svImport)) importAssets(ev.data.svImport);
  });
}
