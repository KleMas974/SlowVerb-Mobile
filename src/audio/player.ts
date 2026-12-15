// Queue on top of the SlowVerb engine: what's playing, what's next,
// shuffle / repeat, and counting listens for the stats.
import { useSyncExternalStore } from 'react';
import { engine } from './engine';
import { finishPlay, getLibrary, recordPlay, Track } from '../lib/library';
import { artUri, trackUri } from '../lib/importer';
import { ensureFetched, liveUri } from '../lib/pc';

export type Repeat = 'off' | 'all' | 'one';

type PlayerState = {
  queue: string[]; // track ids in play order
  index: number;
  sourceId: string | null; // collection the queue came from ("liked", "pl:x"…)
  shuffle: boolean;
  repeat: Repeat;
  error: string | null;
  version: number; // bumps on every change so React re-renders
};

let s: PlayerState = { queue: [], index: -1, sourceId: null, shuffle: false, repeat: 'off', error: null, version: 0 };
let original: string[] = []; // queue order before shuffle
const listeners = new Set<() => void>();

function update(patch: Partial<PlayerState>) {
  s = { ...s, ...patch, version: s.version + 1 };
  listeners.forEach((l) => l());
}
engine.subscribe(() => update({}));

export function usePlayer() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => s,
  );
}

export const getPlayerQueue = () => s.queue;

export function currentTrack(): Track | null {
  const id = s.queue[s.index];
  return (id && getLibrary().tracks[id]) || null;
}

// ---------- listen counting ----------
let counted = false;
setInterval(() => {
  const t = currentTrack();
  if (!t || counted || !engine.playing) return;
  const need = Math.min(30, (engine.duration || t.duration || 60) / 2);
  if (engine.position >= need) {
    counted = true;
    recordPlay(t.id, Math.round(engine.position));
  }
}, 1000);

// Safety net: if a streamed song reached its end but the "ended" signal never came, move on.
let stuckAtEnd = 0;
setInterval(() => {
  engine.cutLateFade(); // a crossfade never lasts longer than planned
  if (!engine.streaming || !engine.playing || !(engine.duration > 0) || engine.position < engine.duration - 0.6) {
    stuckAtEnd = 0;
    return;
  }
  if (++stuckAtEnd >= 3) {
    stuckAtEnd = 0;
    engine.forceEnded();
  }
}, 1000);

// Furthest point reached in the current song, saved as listened time.
let furthest = 0;
setInterval(() => {
  if (engine.playing) furthest = Math.max(furthest, engine.position);
}, 1000);

function closeCurrentPlay(ended = false) {
  const t = currentTrack();
  if (t && counted) finishPlay(t.id, ended ? engine.duration : Math.max(furthest, engine.position));
}

// ---------- crossfade ----------
// A little before the end, the next song starts and the two overlap (one fades out, the other in).
setInterval(() => {
  const xf = getLibrary().crossfade ?? 2;
  if (!xf || !engine.canCrossfade() || s.repeat === 'one') return;
  const dur = engine.duration;
  if (!dur || dur < 20) return;
  const left = (dur - engine.position) / (engine.fx.speed || 1);
  if (left > xf || left < 0.4) return;
  if (s.index + 1 >= s.queue.length && s.repeat !== 'all') return; // last song: just let it end
  closeCurrentPlay(true);
  if (!engine.beginCrossfade(left)) return;
  counted = false; // already saved above
  next(true);
}, 150);

// ---------- loading ----------
async function loadIndex(i: number, autoplay = true) {
  const id = s.queue[i];
  const t = id ? getLibrary().tracks[id] : null;
  if (!t) return;
  closeCurrentPlay();
  counted = false;
  furthest = 0;
  update({ index: i, error: null });
  try {
    // A song listed from an imported playlist: the PC fetches it first (the first time only).
    // Streaming on: it plays while the PC fetches it; otherwise wait for the PC's copy.
    let ready = t;
    let uri = '';
    if (t.source === 'lazy') {
      engine.showLoading({ uri: '', title: t.title, artist: t.artist, album: t.album, artwork: artUri(t) });
      const live = canStream('http://pc') ? await liveUri(t).catch(() => null) : null;
      if (live) {
        uri = live;
        ensureFetched(t).catch(() => {}); // next plays come from the PC's file
      } else ready = await ensureFetched(t);
    }
    if (s.queue[s.index] !== id) return; // she skipped to another song meanwhile
    prefetchNext(i);
    radioCheck(i);
    const info = { uri: uri || trackUri(ready), title: ready.title, artist: ready.artist, album: ready.album, artwork: artUri(ready) };
    let ok = false;
    if (canStream(info.uri)) {
      // Plays while it arrives. If streaming fails, fall back to loading the whole file.
      ok = await engine.loadStream(info, ready.duration).catch((e) => {
        console.warn('stream failed', e);
        return null;
      }) ?? false;
      if (!ok && s.queue[s.index] === id) {
        if (uri) {
          // The PC couldn't relay it live: wait for its own copy, then stream that.
          engine.showLoading({ ...info, uri: '' });
          const got = await ensureFetched(t);
          if (s.queue[s.index] !== id) return;
          const file = { ...info, uri: trackUri(got) };
          ok = (await engine.loadStream(file, got.duration).catch(() => null)) ?? (s.queue[s.index] === id && (await engine.load(file)));
        } else ok = await engine.load(info);
      }
    } else ok = await engine.load(info);
    if (ok && autoplay) await engine.play();
  } catch (e) {
    if (s.queue[s.index] === id) engine.clearLoading();
    const why = String((e as Error)?.message ?? e).slice(0, 90);
    update({ error: `Lecture impossible : ${t.title}${why ? ` (${why})` : ""}` });
    console.warn('load', e);
  }
}

/** Songs on the PC (or the web) start right away; the Tonalité effect needs the whole file. */
function canStream(uri: string) {
  return /^https?:/.test(uri) && getLibrary().instantPlay !== false && engine.fx.pitch === 0;
}

/** Have the PC fetch the next listed song while this one plays, so it starts right away. */
function prefetchNext(i: number) {
  const nextId = s.queue[i + 1];
  const n = nextId ? getLibrary().tracks[nextId] : null;
  if (n?.source === 'lazy') ensureFetched(n).catch(() => {});
}

function shuffled(ids: string[], first?: string) {
  const a = ids.filter((x) => x !== first);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return first ? [first, ...a] : a;
}

// ---------- public API ----------
/** Play a list of tracks starting at startIndex (or a random one when shuffling). */
export function playList(ids: string[], startIndex = 0, opts: { sourceId?: string; shuffle?: boolean } = {}) {
  if (!ids.length) return;
  const shuffle = opts.shuffle ?? s.shuffle;
  original = ids;
  const start = opts.shuffle && startIndex === 0 ? ids[Math.floor(Math.random() * ids.length)] : ids[startIndex];
  const queue = shuffle ? shuffled(ids, start) : ids;
  update({ queue, sourceId: opts.sourceId ?? null, shuffle });
  loadIndex(queue.indexOf(start));
}

export function togglePlay() {
  if (!currentTrack()) return;
  if (!engine.track && s.index >= 0) return loadIndex(s.index);
  engine.toggle();
}

export function next(auto = false) {
  if (!s.queue.length) return;
  if (auto && s.repeat === 'one') return loadIndex(s.index);
  let i = s.index + 1;
  if (i >= s.queue.length) {
    if (s.repeat === 'off' && auto) return; // end of the queue
    i = 0;
  }
  loadIndex(i);
}

export function previous() {
  if (!s.queue.length) return;
  if (engine.position > 3 || s.index === 0) return engine.seek(0);
  loadIndex(s.index - 1);
}

export function playAt(i: number) {
  if (i >= 0 && i < s.queue.length) loadIndex(i);
}

export function toggleShuffle() {
  const cur = s.queue[s.index];
  if (!s.shuffle) {
    original = s.queue;
    const q = shuffled(s.queue, cur);
    update({ shuffle: true, queue: q, index: cur ? 0 : -1 });
  } else {
    const q = original.length ? original : s.queue;
    update({ shuffle: false, queue: q, index: cur ? q.indexOf(cur) : -1 });
  }
}

export function cycleRepeat() {
  update({ repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off' });
}

// ---------- radio ----------
let radioMore: ((lastId: string) => Promise<void>) | null = null;
let radioAsking = false;
/** The radio: `seed` keeps playing (or starts), followed by `ids`. `more` is asked when the queue runs low. */
export function radioQueue(seed: string, ids: string[], more: (lastId: string) => Promise<void>) {
  radioMore = more;
  const queue = [seed, ...ids.filter((x) => x !== seed)];
  original = queue;
  if (s.queue[s.index] === seed && engine.track) return update({ queue, index: 0, sourceId: 'radio:' + seed, shuffle: false });
  update({ queue, sourceId: 'radio:' + seed, shuffle: false });
  loadIndex(0);
}
export function extendQueue(ids: string[]) {
  const fresh = ids.filter((x) => !s.queue.includes(x));
  if (fresh.length) {
    original = [...original, ...fresh];
    update({ queue: [...s.queue, ...fresh] });
  }
}
function radioCheck(i: number) {
  if (!radioMore || radioAsking || !s.sourceId?.startsWith('radio:') || s.queue.length - i > 4) return;
  radioAsking = true;
  radioMore(s.queue[s.queue.length - 1])
    .catch((e) => console.warn('radio', e))
    .finally(() => (radioAsking = false));
}

/** Insert right after the current song. */
export function playNext(id: string) {
  if (s.index < 0) return playList([id], 0);
  const q = s.queue.filter((x, i) => x !== id || i === s.index);
  const at = q.indexOf(s.queue[s.index]) + 1;
  q.splice(at, 0, id);
  update({ queue: q, index: at - 1 });
}

export function addToQueue(id: string) {
  if (s.index < 0) return playList([id], 0);
  update({ queue: [...s.queue, id] });
}

/** Call after a track is deleted from the library. */
export function forgetTrack(id: string) {
  const cur = s.queue[s.index];
  const q = s.queue.filter((x) => x !== id);
  original = original.filter((x) => x !== id);
  if (cur !== id) return update({ queue: q, index: cur ? q.indexOf(cur) : -1 });
  // The song playing was deleted: move on to the next one, paused.
  engine.pause();
  const i = Math.min(s.index, q.length - 1);
  update({ queue: q, index: i });
  if (i >= 0) loadIndex(i, false);
}

engine.onEnded = () => {
  closeCurrentPlay(true);
  next(true);
};
engine.onNext = () => next();
engine.onPrevious = () => previous();
