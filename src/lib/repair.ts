// One-time fixes on the saved library, run at start (cheap: does nothing once fixed).
import { forgetTracks, getLibrary, patchTrack, UNKNOWN_ARTIST } from './library';
import { cleanVideo } from './ytsearch';

/**
 * Songs imported from a YouTube playlist before the names were cleaned show
 * "Artiste inconnu" and a title like "Jul - Tié fou // Clip Officiel": split them.
 */
export function repairNames() {
  const { tracks } = getLibrary();
  for (const t of Object.values(tracks)) {
    if (t.artist !== UNKNOWN_ARTIST || !/\s[-–—|]\s/.test(t.title)) continue;
    if (t.source !== 'lazy' && t.source !== 'pc') continue; // her own files: leave their tags alone
    const c = cleanVideo(t.title, '');
    if (c.artist) patchTrack(t.id, { title: c.title, artist: c.artist });
  }
}

/**
 * Songs only heard once from Recherche or the radio are remembered (so they can play),
 * but never kept: after 3 days, forget the ones in no list, not liked and never really listened to.
 */
export function pruneRemembered(queue: string[]) {
  const s = getLibrary();
  const keep = new Set<string>([...s.trackOrder, ...s.liked, ...queue, ...s.plays.map((p) => p.trackId)]);
  s.playlists.forEach((p) => p.trackIds.forEach((id) => keep.add(id)));
  const old = Date.now() - 3 * 86400e3;
  forgetTracks(Object.values(s.tracks).filter((t) => t.id.startsWith('lz:') && !keep.has(t.id) && t.addedAt < old).map((t) => t.id));
}
