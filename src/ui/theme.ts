export const C = {
  bg: '#0b0b10',
  bgElevated: '#121219',
  card: '#17171f',
  cardHi: '#20202b',
  line: '#262636',
  text: '#f2f2f7',
  sub: '#a3a3b5',
  mute: '#6f6f84',
  accent: '#a78bfa', // SlowVerb violet
  accentDeep: '#6d4bd8',
  danger: '#ff7b8b',
};

// Stable pleasant colors for covers without artwork, from any string.
const PALETTE = [
  ['#7c3aed', '#1e1b4b'],
  ['#db2777', '#3b0a24'],
  ['#0ea5e9', '#0b2540'],
  ['#f59e0b', '#3a2405'],
  ['#10b981', '#06281f'],
  ['#ef4444', '#3a0d0d'],
  ['#6366f1', '#161a45'],
  ['#14b8a6', '#062b29'],
] as const;

export function colorsFor(key: string): readonly [string, string] {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}

export const fmtTime = (t: number) => {
  t = Math.max(0, t || 0);
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
};

export const fmtTotal = (sec: number) => {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
