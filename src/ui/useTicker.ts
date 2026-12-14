import { useEffect, useReducer } from 'react';

/** Re-render every `ms` while `active` (for progress bars). */
export function useTicker(active: boolean, ms = 500) {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(tick, ms);
    return () => clearInterval(id);
  }, [active, ms]);
}
