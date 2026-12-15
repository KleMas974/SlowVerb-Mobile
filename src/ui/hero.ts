// Where the mini-player's cover sits on screen, so the full player can grow out of it
// (and shrink back into it when closing), like Apple Music / Spotify.
import { router } from 'expo-router';
type Measurable = { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void };

export type Rect = { x: number; y: number; size: number };

let from: Rect | null = null;
let opening = false;

export const heroFrom = () => from;

/** Measures the mini cover, then opens the player. */
export function openPlayerFrom(cover: Measurable | null) {
  if (opening) return;
  opening = true;
  setTimeout(() => (opening = false), 600);
  const go = () => router.push('/player');
  if (!cover?.measureInWindow) return go();
  let done = false;
  // If measuring hangs for any reason, still open (just without the cover flying).
  const safety = setTimeout(() => !done && ((done = true), (from = null), go()), 120);
  cover.measureInWindow((x, y, w) => {
    if (done) return;
    done = true;
    clearTimeout(safety);
    from = w > 0 ? { x, y, size: w } : null;
    go();
  });
}
