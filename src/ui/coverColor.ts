// The main color of a cover (like Spotify), used to tint the player and the mini player.
// Computed once per song in JS (jpeg-js) and kept on the track (`color`, '' = none found).
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { decode } from 'jpeg-js';
import { artUri } from '../lib/importer';
import { getLibrary, patchTrack, Track } from '../lib/library';

async function coverBytes(t: Track): Promise<Uint8Array | null> {
  const uri = artUri(t);
  if (!uri) return null;
  if (Platform.OS !== 'web' && uri.startsWith('file:')) return new File(uri).bytes();
  const r = await fetch(uri);
  return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
}

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number) {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Dominant vivid color: pixels grouped by hue, the heaviest group (saturated, not too dark/bright) wins. */
export function dominantColor(rgba: Uint8Array, width: number, height: number): string {
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 3000)));
  const buckets = Array.from({ length: 13 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      const [h, s, l] = rgbToHsl(r, g, b);
      const grey = s < 0.18 || l < 0.08 || l > 0.93;
      const k = grey ? 12 : Math.floor(h * 12) % 12;
      const w = grey ? 0.15 : s * (1 - Math.abs(l - 0.5) * 1.4);
      const bk = buckets[k];
      bk.w += w; bk.r += r * w; bk.g += g * w; bk.b += b * w;
    }
  }
  const best = buckets.reduce((a, b) => (b.w > a.w ? b : a));
  if (!best.w) return '';
  const [h, s, l] = rgbToHsl(best.r / best.w, best.g / best.w, best.b / best.w);
  // Readable behind white text: keep the hue, tame saturation, medium-dark lightness.
  return hslToHex(h, Math.min(s, 0.7), Math.min(Math.max(l, 0.28), 0.42));
}

const busy = new Set<string>();

async function compute(t: Track) {
  if (busy.has(t.id)) return;
  busy.add(t.id);
  let color = '';
  try {
    const bytes = await coverBytes(t);
    if (bytes && bytes[0] === 0xff && bytes[1] === 0xd8) {
      const img = decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 12, maxMemoryUsageInMB: 256 });
      color = dominantColor(img.data, img.width, img.height);
    } else if (Platform.OS === 'web' && bytes) {
      color = await webColor(bytes);
    }
  } catch (e) {
    console.warn('cover color', t.title, e);
  }
  busy.delete(t.id);
  if (getLibrary().tracks[t.id]) patchTrack(t.id, { color });
  return color;
}

// Web preview: PNG covers etc. go through a canvas.
async function webColor(bytes: Uint8Array): Promise<string> {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
  const c = new OffscreenCanvas(64, 64);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, 64, 64);
  return dominantColor(new Uint8Array(ctx.getImageData(0, 0, 64, 64).data.buffer), 64, 64);
}

/** The cover color of this song (computed the first time), or null while unknown / none. */
export function useCoverColor(t?: Track | null): string | null {
  const [, force] = useState(0);
  const known = t?.color;
  useEffect(() => {
    if (!t || known !== undefined || !t.art) return;
    let alive = true;
    compute(t).then(() => alive && force((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [t, known]);
  return known || null;
}
