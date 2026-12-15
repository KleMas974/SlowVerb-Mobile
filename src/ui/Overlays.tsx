// Bottom sheets, toasts and flying hearts must be drawn by the screen on top.
// On iPhone the player (and the PC / theme / lyrics screens) are native modals that cover the
// app: anything the root draws ends up BEHIND them (that's why ⋯ and the moon did nothing
// in the player). Each of those screens mounts <Overlays />; only the topmost one draws.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Sheets } from './Sheets';
import { ImportToast } from './common';
import { HeartsLayer } from './Girly';

let stack: number[] = [];
let nextId = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function Overlays() {
  const [id] = useState(() => nextId++);
  useEffect(() => {
    stack = [...stack, id];
    emit();
    return () => {
      stack = stack.filter((x) => x !== id);
      emit();
    };
  }, [id]);
  const top = useSyncExternalStore(
    (cb) => (subs.add(cb), () => void subs.delete(cb)),
    () => stack[stack.length - 1]
  );
  if (top !== id) return null;
  return (
    <>
      <Sheets />
      <ImportToast />
      <HeartsLayer />
    </>
  );
}
