// Sleep timer: the music fades out gently over the last 30 seconds, then stops.
import { useSyncExternalStore } from 'react';
import { engine } from './engine';

type Sleep = { at: number | null; endOfSong: boolean };
let s: Sleep = { at: null, endOfSong: false };
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const FADE = 30;

export function useSleep() {
  return useSyncExternalStore(
    (cb) => (subs.add(cb), () => void subs.delete(cb)),
    () => s
  );
}

/** minutes > 0: stop after that long ; 0: at the end of this song ; null: cancel. */
export function setSleep(minutes: number | null) {
  engine.setMasterVolume(1);
  s = minutes === null ? { at: null, endOfSong: false } : minutes === 0 ? { at: null, endOfSong: true } : { at: Date.now() + minutes * 60_000, endOfSong: false };
  emit();
}

export const sleepLeft = () => (s.at ? Math.max(0, (s.at - Date.now()) / 1000) : s.endOfSong ? Math.max(0, engine.duration - engine.position) / engine.fx.speed : 0);

function stop() {
  engine.pause();
  engine.setMasterVolume(1);
  s = { at: null, endOfSong: false };
  emit();
}

setInterval(() => {
  if (!s.at && !s.endOfSong) return;
  if (!engine.playing) return;
  const left = sleepLeft();
  if (left <= 0.4) return stop();
  engine.setMasterVolume(left < FADE ? Math.max(0, left / FADE) : 1);
}, 250);
