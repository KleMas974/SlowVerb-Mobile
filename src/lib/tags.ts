// Minimal tag reader: title / artist / album / cover from the start of a file.
// Supports ID3v2 (MP3), MP4/M4A (iTunes atoms) and FLAC (Vorbis comments + PICTURE).
export type Tags = {
  title?: string;
  artist?: string;
  album?: string;
  picture?: { mime: string; data: Uint8Array };
};

export function readTags(b: Uint8Array): Tags {
  try {
    if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return readID3(b);
    if (b[0] === 0x66 && b[1] === 0x4c && b[2] === 0x61 && b[3] === 0x43) return readFLAC(b);
    if (str(b, 4, 4) === 'ftyp') return readMP4(b);
  } catch (e) {
    console.warn('readTags', e);
  }
  return {};
}

// ---------- text helpers ----------
const str = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u24 = (b: Uint8Array, o: number) => (b[o] << 16) | (b[o + 1] << 8) | b[o + 2];
const syncsafe = (b: Uint8Array, o: number) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function latin1(b: Uint8Array) {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

function utf8(b: Uint8Array) {
  let s = '';
  for (let i = 0; i < b.length; ) {
    const c = b[i++];
    let cp = c;
    if (c >= 0xf0) cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else if (c >= 0xe0) cp = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else if (c >= 0xc0) cp = ((c & 31) << 6) | (b[i++] & 63);
    s += String.fromCodePoint(cp);
  }
  return s;
}

function utf16(b: Uint8Array, bigEndian: boolean) {
  let i = 0;
  if (b[0] === 0xff && b[1] === 0xfe) (bigEndian = false), (i = 2);
  else if (b[0] === 0xfe && b[1] === 0xff) (bigEndian = true), (i = 2);
  let s = '';
  for (; i + 1 < b.length; i += 2) s += String.fromCharCode(bigEndian ? (b[i] << 8) | b[i + 1] : b[i] | (b[i + 1] << 8));
  return s;
}

const clean = (s: string) => s.replace(/\0+$/g, '').split('\0')[0].trim() || undefined;

function decodeText(enc: number, b: Uint8Array) {
  if (enc === 1) return utf16(b, false);
  if (enc === 2) return utf16(b, true);
  if (enc === 3) return utf8(b);
  return latin1(b);
}

// Index just after a text terminator for the given ID3 encoding.
function skipTerminated(b: Uint8Array, o: number, enc: number) {
  if (enc === 1 || enc === 2) {
    while (o + 1 < b.length && !(b[o] === 0 && b[o + 1] === 0)) o += 2;
    return o + 2;
  }
  while (o < b.length && b[o] !== 0) o++;
  return o + 1;
}

// ---------- ID3v2 ----------
function readID3(b: Uint8Array): Tags {
  const ver = b[3];
  const flags = b[5];
  const size = syncsafe(b, 6);
  const end = Math.min(10 + size, b.length);
  let o = 10;
  if (flags & 0x40) o += ver === 4 ? syncsafe(b, o) : u32(b, o) + 4; // extended header
  const t: Tags = {};
  const idLen = ver === 2 ? 3 : 4;
  const hdrLen = ver === 2 ? 6 : 10;
  while (o + hdrLen <= end) {
    const id = str(b, o, idLen);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const len = ver === 2 ? u24(b, o + 3) : ver === 4 ? syncsafe(b, o + 4) : u32(b, o + 4);
    const d = b.subarray(o + hdrLen, Math.min(o + hdrLen + len, b.length));
    o += hdrLen + len;
    if (!d.length) continue;
    const enc = d[0];
    switch (id) {
      case 'TIT2':
      case 'TT2':
        t.title = clean(decodeText(enc, d.subarray(1)));
        break;
      case 'TPE1':
      case 'TP1':
        t.artist = clean(decodeText(enc, d.subarray(1)));
        break;
      case 'TALB':
      case 'TAL':
        t.album = clean(decodeText(enc, d.subarray(1)));
        break;
      case 'APIC': {
        if (t.picture) break;
        let p = 1;
        const mimeEnd = d.indexOf(0, p);
        const mime = latin1(d.subarray(p, mimeEnd)) || 'image/jpeg';
        p = mimeEnd + 2; // + picture type byte
        p = skipTerminated(d, p, enc); // description
        t.picture = { mime: mime.includes('/') ? mime : `image/${mime.toLowerCase()}`, data: d.slice(p) };
        break;
      }
      case 'PIC': {
        if (t.picture) break;
        const fmt = str(d, 1, 3).toLowerCase();
        const p = skipTerminated(d, 5, enc);
        t.picture = { mime: fmt === 'png' ? 'image/png' : 'image/jpeg', data: d.slice(p) };
        break;
      }
    }
  }
  return t;
}

// ---------- MP4 / M4A ----------
function readMP4(b: Uint8Array): Tags {
  const t: Tags = {};
  const walk = (start: number, end: number, path: string) => {
    let o = start;
    while (o + 8 <= end) {
      let size = u32(b, o);
      const type = str(b, o + 4, 4);
      let hdr = 8;
      if (size === 1) (size = u32(b, o + 12)), (hdr = 16);
      if (size === 0) size = end - o;
      if (size < 8) return;
      const next = Math.min(o + size, end);
      const p = `${path}/${type}`;
      if (type === 'moov' || type === 'udta' || type === 'ilst' || type === 'trak' || type === 'mdia') walk(o + hdr, next, p);
      else if (type === 'meta') walk(o + hdr + 4, next, p); // meta is a full box
      else if (path.endsWith('/ilst')) {
        // child "data" box: size(4) 'data'(4) type(4) locale(4) payload
        const dOff = o + hdr;
        if (str(b, dOff + 4, 4) === 'data') {
          const dataType = u32(b, dOff + 8) & 0xffffff;
          const payload = b.subarray(dOff + 16, next);
          if (type === '©nam') t.title = clean(utf8(payload));
          else if (type === '©ART' || (type === 'aART' && !t.artist)) t.artist = clean(utf8(payload));
          else if (type === '©alb') t.album = clean(utf8(payload));
          else if (type === 'covr' && !t.picture) t.picture = { mime: dataType === 14 ? 'image/png' : 'image/jpeg', data: payload.slice() };
        }
      }
      o = next;
    }
  };
  walk(0, b.length, '');
  return t;
}

// ---------- FLAC ----------
function readFLAC(b: Uint8Array): Tags {
  const t: Tags = {};
  let o = 4;
  for (;;) {
    if (o + 4 > b.length) break;
    const last = b[o] & 0x80;
    const type = b[o] & 0x7f;
    const len = u24(b, o + 1);
    const d = b.subarray(o + 4, Math.min(o + 4 + len, b.length));
    if (type === 4) {
      let p = 4 + u32le(d, 0); // vendor string
      const count = u32le(d, p);
      p += 4;
      for (let i = 0; i < count && p + 4 <= d.length; i++) {
        const l = u32le(d, p);
        const kv = utf8(d.subarray(p + 4, p + 4 + l));
        p += 4 + l;
        const eq = kv.indexOf('=');
        const k = kv.slice(0, eq).toUpperCase();
        const v = kv.slice(eq + 1).trim();
        if (k === 'TITLE') t.title = v || undefined;
        else if (k === 'ARTIST') t.artist = v || undefined;
        else if (k === 'ALBUM') t.album = v || undefined;
      }
    } else if (type === 6 && !t.picture) {
      let p = 4;
      const ml = u32(d, p);
      const mime = latin1(d.subarray(p + 4, p + 4 + ml));
      p += 4 + ml;
      p += 4 + u32(d, p); // description
      p += 16; // width, height, depth, colors
      const dl = u32(d, p);
      t.picture = { mime, data: d.slice(p + 4, p + 4 + dl) };
    }
    o += 4 + len;
    if (last) break;
  }
  return t;
}

// Best guess when a file has no tags: "Artist - Title.mp3"
export function guessFromFileName(name: string): Tags {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = base.match(/^(.+?)\s+[-–]\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { title: base };
}
