// Colors of the app. They come from the theme she picks (accent + background color
// or photo), so they're computed, not constants: styles are built with `themed()`,
// which rebuilds them whenever the theme changes.
import { StyleSheet } from 'react-native';
import { getLibrary, ThemeSettings } from '../lib/library';

export const ACCENTS = [
  { name: 'Violet', color: '#a78bfa' },
  { name: 'Vert', color: '#1ed760' },
  { name: 'Rose', color: '#f472b6' },
  { name: 'Bleu', color: '#60a5fa' },
  { name: 'Cyan', color: '#22d3ee' },
  { name: 'Corail', color: '#fb7185' },
  { name: 'Orange', color: '#fb923c' },
  { name: 'Jaune', color: '#facc15' },
  { name: 'Lilas', color: '#e9d5ff' },
  { name: 'Blanc', color: '#f5f5f5' },
] as const;

export const BACKGROUNDS = [
  { name: 'Nuit', color: '#0b0e14' },
  { name: 'Noir', color: '#000000' },
  { name: 'Violet', color: '#140c24' },
  { name: 'Prune', color: '#1f0b1a' },
  { name: 'Océan', color: '#061a26' },
  { name: 'Forêt', color: '#08170f' },
  { name: 'Brun', color: '#1a120b' },
] as const;

/** Ready-made looks: one tap sets the main color and the background together. */
export const READY_THEMES = [
  { name: 'Barbie', emoji: '💖', accent: '#ff4fb8', bg: '#22081a' },
  { name: 'Lavande', emoji: '💜', accent: '#c4b5fd', bg: '#15112a' },
  { name: 'Pêche', emoji: '🍑', accent: '#ffb38a', bg: '#21130d' },
  { name: 'Cerise', emoji: '🍒', accent: '#ff5470', bg: '#1d060b' },
  { name: 'Bonbon', emoji: '🍬', accent: '#f9a8d4', bg: '#1b1028' },
  { name: 'Menthe', emoji: '🌿', accent: '#6ee7b7', bg: '#06191a' },
  { name: 'Océan', emoji: '🌊', accent: '#60a5fa', bg: '#061a26' },
  { name: 'Minuit', emoji: '🌙', accent: '#a78bfa', bg: '#0b0e14' },
] as const;

export const DEFAULT_THEME = {
  accent: '#a78bfa',
  bg: '#0b0e14',
  dim: 0.45,
  blur: 0,
  image: undefined as string | undefined,
};

const hexToRgb = (hex: string) => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
};
export const withAlpha = (hex: string, a: number) => {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
};
export const mix = (hex: string, other: string, t: number) => {
  const a = hexToRgb(hex);
  const b = hexToRgb(other);
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
const luminance = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export function hsl(h: number, s: number, l: number) {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
export function hexToHsl(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
export const isHex = (s: string) => /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s.trim());

export const C = {
  bg: DEFAULT_THEME.bg, // screen background color (behind the optional photo)
  card: 'rgba(255,255,255,0.07)',
  cardHi: 'rgba(255,255,255,0.13)',
  sheet: '#171a22', // opaque surfaces (bottom sheets, menus)
  line: 'rgba(255,255,255,0.10)',
  text: '#f5f6f8',
  sub: '#a7abb6',
  mute: '#717684',
  accent: DEFAULT_THEME.accent,
  accentDeep: '#5b4a8a',
  onAccent: '#0b0b10', // text / icons drawn on the accent color
  danger: '#ff7b8b',
  hasImage: false,
};

let version = 0;
let applied = '';

export function applyTheme(t?: ThemeSettings) {
  const th = { ...DEFAULT_THEME, ...(t ?? {}) };
  const key = JSON.stringify(th);
  if (key === applied) return false;
  applied = key;
  C.accent = th.accent;
  C.accentDeep = mix(th.accent, '#000000', 0.45);
  C.onAccent = luminance(th.accent) > 0.35 ? '#0b0b10' : '#ffffff';
  C.bg = th.bg;
  C.sheet = mix(th.bg, '#ffffff', 0.08);
  C.hasImage = !!th.image;
  version++;
  return true;
}

export const themeVersion = () => version;

/** Like StyleSheet.create, but rebuilt with the current colors after a theme change. */
type Styles = Parameters<typeof StyleSheet.create>[0];
export function themed<S extends Styles>(make: () => S & Styles): Readonly<S> {
  let v = -1;
  let cache = {} as Readonly<S>;
  return new Proxy({} as Readonly<S>, {
    get(_, key) {
      if (v !== version) {
        cache = StyleSheet.create(make());
        v = version;
      }
      return cache[key as keyof S];
    },
  });
}

applyTheme(getLibrary().theme);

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
