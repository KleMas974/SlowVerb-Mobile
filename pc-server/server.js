// SlowVerb PC — small home server that downloads music for the SlowVerb phone app.
// The phone sends a link (YouTube, YouTube Music, SoundCloud, Spotify, Deezer,
// Apple Music…); this PC downloads the audio with yt-dlp, keeps a copy in
// Documents\SlowVerb-PC, and the phone fetches the MP3 + cover over the home Wi-Fi.
//
// Run: node pc-server/server.js   (no npm dependencies)
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PORT = Number(process.env.SV_PORT) || 47800;
const VERSION = 1;
const BIN = path.join(__dirname, 'bin');
const YTDLP = path.join(BIN, 'yt-dlp.exe');
const FFMPEG = path.join(BIN, 'ffmpeg.exe');
const DATA = process.env.SV_DATA || path.join(os.homedir(), 'Documents', 'SlowVerb-PC');
const MUSIC = path.join(DATA, 'music');
const INDEX = path.join(DATA, 'index.json');
const MAX_ITEMS = 500;      // per link (big playlists)
const PARALLEL = 3;         // simultaneous downloads
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

fs.mkdirSync(MUSIC, { recursive: true });

// ---------- index of everything already downloaded ----------
// songs: ytId → { file, art, title, artist, album, duration }
// keys:  "spotify:<id>" / "deezer:<id>" / "apple:<id>" → ytId (avoid searching twice)
let index = { songs: {}, keys: {} };
try { index = { songs: {}, keys: {}, ...JSON.parse(fs.readFileSync(INDEX, 'utf8')) }; } catch {}
let saveTimer = null;
function saveIndex() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = INDEX + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(index));
    fs.renameSync(tmp, INDEX);
  }, 300);
}

// ---------- helpers ----------
function run(cmd, args, { onLine } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    const out = [];
    let err = '';
    let buf = '';
    p.stdout.on('data', (d) => {
      out.push(d);
      if (onLine) {
        buf += d.toString('utf8');
        const lines = buf.split(/\r?\n/);
        buf = lines.pop();
        lines.forEach(onLine);
      }
    });
    p.stderr.on('data', (d) => (err += d.toString('utf8')));
    p.on('error', reject);
    p.on('close', (code) => {
      if (code === 0) return resolve(Buffer.concat(out).toString('utf8'));
      const m = (err.match(/ERROR: .*/g) || []).pop() || err.trim().split('\n').pop() || `code ${code}`;
      reject(new Error(m.replace(/^ERROR:\s*(\[[^\]]+\]\s*)?/, '').slice(0, 300)));
    });
  });
}

const YT_BASE = ['--compat-options', 'no-certifi', '--js-runtimes', 'node:' + process.execPath, '--no-warnings'];

async function getJSON(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function getText(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8' }, redirect: 'follow' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { text: await r.text(), url: r.url };
}

async function finalUrl(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  r.body?.cancel?.();
  return new URL(r.url);
}

// "Artist - Title (Official Video)" → { artist, title }
function cleanYouTube(info) {
  let title = info.track || info.title || 'Sans titre';
  let artist = info.artist || info.creator || '';
  if (!info.track) {
    const m = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (m) { artist = artist || m[1]; title = m[2]; }
    title = title
      .replace(/\s*[([]\s*(official|officiel|music video|clip|lyrics?|paroles|audio|video|vidéo|visualizer|hd|4k|mv)[^)\]]*[)\]]/gi, '')
      .replace(/\s*(\/\/|\|).*$/, '')
      .replace(/\s+(clip officiel|official (music )?video|audio officiel)\s*$/i, '')
      .trim() || info.title;
  }
  artist = (artist || info.channel || info.uploader || '').replace(/\s*-\s*Topic$/i, '').trim() || 'Artiste inconnu';
  // yt-dlp gives "A, B, C" for multiple artists: keep the main one like most apps
  return { title, artist, album: info.album || '' };
}

// "A, B & C" → artist A, and "(feat. B & C)" added to the title (one artist per song keeps the stats clean)
function splitArtists(title, artists) {
  const parts = String(artists || "").split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b)\s*/i).map((x) => x.trim()).filter(Boolean);
  if (parts.length <= 1) return { title, artist: artists };
  const others = parts.slice(1);
  const hasFeat = /\b(feat|ft|with|avec)\b/i.test(title) || others.every((o) => title.toLowerCase().includes(o.toLowerCase()));
  return { title: hasFeat ? title : `${title} (feat. ${others.join(" & ")})`, artist: parts[0] };
}

// ---------- link → list of things to download ----------
// entry: { key?, url?, search?, meta?: {title, artist, album, duration, art} }
async function resolveLink(raw) {
  let url = new URL(raw);
  let host = url.hostname.replace(/^www\./, '').toLowerCase();

  if (/^(spotify\.link|link\.deezer\.com|deezer\.page\.link)$/.test(host)) {
    url = await finalUrl(url.toString());
    host = url.hostname.replace(/^www\./, '').toLowerCase();
  }
  if (host === 'open.spotify.com' || host === 'play.spotify.com') return resolveSpotify(url);
  if (host.endsWith('deezer.com')) return resolveDeezer(url);
  if (host === 'music.apple.com' || host === 'itunes.apple.com') return resolveApple(url);
  return resolveYtDlp(url);
}

async function resolveYtDlp(url) {
  const host = url.hostname.replace(/^www\./, '');
  const isYT = /(^|\.)youtube\.com$|youtu\.be$/.test(host);
  // A video opened from a playlist / radio mix ("watch?v=…&list=RD…") → just that video.
  const wantList = !isYT || url.pathname === '/playlist' || url.pathname.startsWith('/browse');
  const args = [...YT_BASE, '-J', '--flat-playlist', '--playlist-items', `1-${MAX_ITEMS}`];
  if (!wantList) args.push('--no-playlist');
  const j = JSON.parse(await run(YTDLP, [...args, '--', url.toString()]));
  if (j._type === 'playlist') {
    const entries = (j.entries || []).filter((e) => e && (e.url || e.id)).map((e) => ({
      url: e.url || `https://www.youtube.com/watch?v=${e.id}`,
      meta: { title: e.title, duration: e.duration, channel: e.channel || e.uploader || undefined },
    }));
    const thumbs = (j.thumbnails || []).filter((t) => t && t.url).sort((x, y) => (y.width || 0) - (x.width || 0));
    return { kind: 'playlist', title: j.title || 'Playlist', cover: thumbs[0]?.url || null, entries };
  }
  return { kind: 'track', title: j.title, entries: [{ url: j.webpage_url || url.toString(), info: j }] };
}

// Spotify: the public embed page carries the track list as JSON (no account / API key).
async function resolveSpotify(url) {
  const m = url.pathname.match(/(track|album|playlist)\/([A-Za-z0-9]+)/);
  if (!m) throw new Error('Lien Spotify non reconnu (il faut un titre, un album ou une playlist)');
  const [, type, id] = m;
  const { text } = await getText(`https://open.spotify.com/embed/${type}/${id}`);
  const nd = text.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nd) throw new Error('Spotify ne répond pas, réessaie');
  const e = JSON.parse(nd[1])?.props?.pageProps?.state?.data?.entity;
  if (!e) throw new Error('Contenu Spotify introuvable (playlist privée ?)');
  const cover = (e.coverArt?.sources?.sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url || e.visualIdentity?.image?.[0]?.url)?.replace("00001e02", "0000b273");
  const artistsOf = (t) => (t.artists?.map((a) => a.name).join(', ') || t.subtitle || '').trim();
  if (type === 'track') {
    return {
      kind: 'track', title: e.name || e.title,
      entries: [{ key: `spotify:${id}`, meta: { title: e.name || e.title, artist: artistsOf(e), album: '', duration: (e.duration || 0) / 1000, art: cover } }],
    };
  }
  // The embed page stops at 100 songs: with her own Spotify developer app (spotify.json), read the full list.
  if (type === 'playlist' && (e.trackList || []).length >= 100) {
    const full = await spotifyFullPlaylist(id).catch((err) => { console.log('  Spotify API:', err.message); return null; });
    if (full) return { kind: type, title: e.name || e.title, cover, entries: full };
  }
  const list = (e.trackList || []).slice(0, MAX_ITEMS);
  return {
    kind: type, title: e.name || e.title, cover,
    entries: list.map((t) => ({
      key: `spotify:${(t.uri || '').split(':').pop()}`,
      meta: {
        title: t.title, artist: t.subtitle || '', album: type === 'album' ? e.name || e.title : '',
        duration: (t.duration || 0) / 1000, art: type === 'album' ? cover : undefined,
      },
    })),
  };
}

// ---------- Spotify Web API (optional) ----------
// Documents/SlowVerb-PC/spotify.json = { "clientId": "…", "clientSecret": "…" } from her free app on developer.spotify.com.
const SPOTIFY_CFG = path.join(DATA, 'spotify.json');
let spotifyToken = { value: null, until: 0 };
async function spotifyApi(pathAndQuery) {
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(SPOTIFY_CFG, 'utf8')); } catch { return null; }
  if (!cfg.clientId || !cfg.clientSecret || /colle/i.test(cfg.clientId + cfg.clientSecret)) return null;
  if (!spotifyToken.value || Date.now() > spotifyToken.until) {
    const r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(cfg.clientId + ':' + cfg.clientSecret).toString('base64') },
      body: 'grant_type=client_credentials',
    });
    const j = await r.json();
    if (!r.ok) throw new Error('codes Spotify refusés (' + (j.error_description || j.error || r.status) + ')');
    spotifyToken = { value: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
  }
  const r = await fetch('https://api.spotify.com/v1/' + pathAndQuery, { headers: { Authorization: 'Bearer ' + spotifyToken.value } });
  if (!r.ok) throw new Error('API Spotify HTTP ' + r.status);
  return r.json();
}
async function spotifyFullPlaylist(id) {
  // (Spotify renamed /tracks to /items in 2025: the song is now under 'item')
  let page = await spotifyApi(`playlists/${id}/items?limit=50`);
  if (!page) return null;
  const out = [];
  while (page) {
    for (const it of page.items || []) {
      const t = it.item || it.track;
      if (!t || !t.id) continue;
      out.push({ key: `spotify:${t.id}`, meta: { title: t.name, artist: (t.artists || []).map((a) => a.name).join(', '), album: t.album?.name || '', duration: (t.duration_ms || 0) / 1000, art: t.album?.images?.[0]?.url } });
    }
    if (!page.next || out.length >= MAX_ITEMS) break;
    page = await spotifyApi(page.next.replace('https://api.spotify.com/v1/', ''));
  }
  return out.slice(0, MAX_ITEMS);
}

async function resolveDeezer(url) {
  const m = url.pathname.match(/(track|album|playlist)\/(\d+)/);
  if (!m) throw new Error('Lien Deezer non reconnu (il faut un titre, un album ou une playlist)');
  const [, type, id] = m;
  const j = await getJSON(`https://api.deezer.com/${type}/${id}`);
  if (j.error) throw new Error('Contenu Deezer introuvable (playlist privée ?)');
  const entry = (t, album) => ({
    key: `deezer:${t.id}`,
    meta: {
      title: t.title, artist: t.artist?.name || '', album: album?.title || t.album?.title || '',
      duration: t.duration, art: album?.cover_xl || t.album?.cover_xl,
    },
  });
  if (type === 'track') return { kind: 'track', title: j.title, entries: [entry(j, j.album)] };
  let tracks = j.tracks?.data || [];
  let next = j.tracks?.next;
  while (next && tracks.length < MAX_ITEMS) {
    const p = await getJSON(next);
    tracks = tracks.concat(p.data || []);
    next = p.next;
  }
  return {
    kind: type, title: j.title, cover: j.cover_xl || j.picture_xl,
    entries: tracks.slice(0, MAX_ITEMS).map((t) => entry(t, type === 'album' ? j : null)),
  };
}

async function resolveApple(url) {
  const country = url.pathname.split('/')[1] || 'fr';
  const songId = url.searchParams.get('i') || url.pathname.match(/\/song\/[^/]*\/(\d+)/)?.[1];
  const albumId = url.pathname.match(/\/album\/[^/]*\/(\d+)/)?.[1];
  if (url.pathname.includes('/playlist/')) {
    throw new Error('Les playlists Apple Music ne sont pas lisibles de l\'extérieur : envoie les titres ou les albums un par un');
  }
  const art = (r) => r.artworkUrl100?.replace(/\/\d+x\d+bb\./, '/600x600bb.');
  const entry = (r) => ({
    key: `apple:${r.trackId}`,
    meta: { title: r.trackName, artist: r.artistName, album: r.collectionName, duration: (r.trackTimeMillis || 0) / 1000, art: art(r) },
  });
  if (songId) {
    const j = await getJSON(`https://itunes.apple.com/lookup?id=${songId}&country=${country}`);
    const r = j.results?.find((x) => x.wrapperType === 'track');
    if (!r) throw new Error('Titre Apple Music introuvable');
    return { kind: 'track', title: r.trackName, entries: [entry(r)] };
  }
  if (albumId) {
    const j = await getJSON(`https://itunes.apple.com/lookup?id=${albumId}&entity=song&country=${country}`);
    const al = j.results?.find((x) => x.wrapperType === 'collection');
    const songs = (j.results || []).filter((x) => x.wrapperType === 'track');
    if (!songs.length) throw new Error('Album Apple Music introuvable');
    return { kind: 'album', title: al?.collectionName || songs[0].collectionName, cover: al && art(al), entries: songs.map(entry) };
  }
  throw new Error('Lien Apple Music non reconnu');
}

// Find the song on YouTube Music ("songs" tab = official audio, not clips).
// Find the right song on YouTube Music for a Spotify / Deezer / Apple entry.
// Score the 'Titres' results on title, artist and length, and avoid live / remix / sped-up
// versions unless the original is one. Falls back to yt-dlp's search.
const norm = (x) => (x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/\((feat|ft|with)[^)]*\)|\[(feat|ft|with)[^\]]*\]|\b(feat|ft)\.? .*$/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const words = (x) => new Set(norm(x).split(' ').filter(Boolean));
const overlap = (a, b) => { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.max(A.size, B.size); };
const VERSION_WORDS = /\b(live|remix|mix|sped|speed|slowed|reverb|nightcore|cover|karaoke|instrumental|acoustic|acapella|8d|edit|version|remaster(ed)?)\b/;
const toSec = (t) => (t || '').split(':').reduce((a, x) => a * 60 + Number(x), 0) || 0;
const collectKey = (o, key, out = []) => { if (o && typeof o === 'object') { if (o[key]) out.push(o[key]); for (const k in o) collectKey(o[k], key, out); } return out; };

async function ytMusicSongs(q) {
  const r = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA, Origin: 'https://music.youtube.com' },
    body: JSON.stringify({ context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20250101.01.00', hl: 'fr', gl: 'FR' } }, query: q, params: 'EgWKAQIIAWoQEAMQBBAJEAoQBRAREBAQFQ==' }),
  });
  if (!r.ok) throw new Error('YouTube Music HTTP ' + r.status);
  const runs = (col) => col?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];
  return collectKey(await r.json(), 'musicResponsiveListItemRenderer').map((it) => {
    const t = runs(it.flexColumns?.[0]);
    const id = it.playlistItemData?.videoId || t[0]?.navigationEndpoint?.watchEndpoint?.videoId;
    const m = runs(it.flexColumns?.[1]).map((x) => x.text).join('').split(' • ');
    return id && { id, title: t.map((x) => x.text).join(''), artist: m[0] || '', duration: toSec(m[m.length - 1]) };
  }).filter(Boolean).slice(0, 10);
}

function scoreMatch(meta, c) {
  const artist = (meta.artist || '').split(',')[0];
  const art = Math.max(overlap(artist, c.artist), norm(c.artist).includes(norm(artist)) && norm(artist) ? 1 : 0);
  let sc = overlap(meta.title, c.title) * 3 + art * 2;
  if (!art) sc -= 4; // another artist = another song, whatever its length
  if (overlap(meta.title, c.title) < 0.5) sc -= 4; // another title = another song
  const want = Number(meta.duration) || 0;
  if (want && c.duration) { const d = Math.abs(c.duration - want); sc += d <= 3 ? 2 : d <= 8 ? 1 : d <= 20 ? 0 : -2; }
  const vo = norm(meta.title).match(VERSION_WORDS)?.[0], vc = norm(c.title).match(VERSION_WORDS)?.[0];
  if (vc && vc !== vo) sc -= 2.5; // a live / remix / sped-up version the original isn't
  return sc;
}

const searchMemo = new Map(); // live play and the download ask for the same song at once
function searchYouTubeMusic(meta) {
  const k = JSON.stringify([meta.artist, meta.title]);
  if (!searchMemo.has(k)) {
    const p = searchYouTubeMusicNow(meta);
    searchMemo.set(k, p);
    p.catch(() => searchMemo.delete(k));
    if (searchMemo.size > 500) searchMemo.delete(searchMemo.keys().next().value);
  }
  return searchMemo.get(k);
}
async function searchYouTubeMusicNow(meta) {
  const artist = (meta.artist || '').split(',')[0].trim();
  const q = `${artist} ${meta.title}`.trim();
  try {
    const list = await ytMusicSongs(q);
    const best = list.map((c) => ({ c, s: scoreMatch(meta, c) })).sort((a, b) => b.s - a.s)[0];
    if (best && best.s >= 2) return best.c.id;
  } catch (e) { console.log('  recherche YT Music:', e.message); }
  const out = await run(YTDLP, [...YT_BASE, '-J', '--flat-playlist', '--playlist-items', '1-5',
    '--', `https://music.youtube.com/search?q=${encodeURIComponent(q)}#songs`]);
  const hit = (JSON.parse(out).entries || []).find((e) => e && e.id);
  if (!hit) throw new Error(`Introuvable : ${q}`);
  return hit.id;
}

// ---------- download one song ----------
const ytIdOf = (u) => {
  try {
    const url = new URL(u);
    if (url.hostname.endsWith('youtu.be')) return url.pathname.slice(1);
    if (/youtube\.com$/.test(url.hostname)) return url.searchParams.get('v') || url.pathname.match(/\/(shorts|live)\/([^/?]+)/)?.[2] || null;
  } catch {}
  return null;
};

const safeName = (s) => s.replace(/[^\w.-]+/g, '_').slice(0, 80);

async function downloadSong(entry) {
  if (entry.key && index.keys[entry.key] && index.songs[index.keys[entry.key]]) return index.songs[index.keys[entry.key]];
  let ytId = entry.url ? ytIdOf(entry.url) : null;
  let source = entry.url;
  if (!source) {
    ytId = await searchYouTubeMusic(entry.meta);
    source = `https://music.youtube.com/watch?v=${ytId}`;
  }
  const cacheId = ytId || 'x_' + crypto.createHash('sha1').update(source).digest('hex').slice(0, 16);
  if (index.songs[cacheId] && fs.existsSync(path.join(MUSIC, index.songs[cacheId].file))) {
    if (entry.key) { index.keys[entry.key] = cacheId; saveIndex(); }
    return index.songs[cacheId];
  }

  const base = safeName(cacheId);
  const printed = await run(YTDLP, [
    // m4a straight from YouTube (no re-encoding = several seconds faster); other formats get converted to m4a.
    ...YT_BASE, '-f', 'bestaudio[ext=m4a]/bestaudio/best', '-x', '--audio-format', 'm4a',
    '--no-playlist', '--embed-metadata', '--write-thumbnail', '--convert-thumbnails', 'jpg',
    '--ffmpeg-location', FFMPEG, '--no-progress', '-P', MUSIC, '-o', `${base}.%(ext)s`,
    '--print', 'after_move:%(.{title,track,artist,creator,album,duration,channel,uploader})j',
    '--', source,
  ]);
  const info = JSON.parse(printed.trim().split('\n').pop());
  const file = fs.existsSync(path.join(MUSIC, `${base}.m4a`)) ? `${base}.m4a` : `${base}.mp3`;
  if (!fs.existsSync(path.join(MUSIC, file))) throw new Error('Téléchargement incomplet');

  // Square cover: the given one (Spotify/Deezer/Apple) or the YouTube thumbnail cropped.
  let art = null;
  const thumb = path.join(MUSIC, `${base}.jpg`);
  const square = path.join(MUSIC, `${base}.cover.jpg`);
  try {
    let input = fs.existsSync(thumb) ? thumb : null;
    if (entry.meta?.art) {
      const r = await fetch(entry.meta.art, { headers: { 'User-Agent': UA } });
      if (r.ok) { fs.writeFileSync(square, Buffer.from(await r.arrayBuffer())); art = path.basename(square); input = null; }
    }
    if (input) {
      await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', input,
        '-vf', "crop='min(iw,ih)':'min(iw,ih)',scale=600:600", '-q:v', '3', square]);
      art = path.basename(square);
    }
  } catch (e) { console.warn('cover', e.message); }
  fs.rmSync(thumb, { force: true });

  const yt = cleanYouTube(info);
  const m = entry.meta || {};
  const main = splitArtists(m.artist ? m.title : yt.title, m.artist || yt.artist);
  const song = {
    file, art,
    title: main.title,                           // links from Spotify/Deezer/Apple: trust their names
    artist: main.artist,
    album: m.album || yt.album,
    duration: Math.round(info.duration || m.duration || 0),
  };
  index.songs[cacheId] = song;
  if (entry.key) index.keys[entry.key] = cacheId;
  saveIndex();
  return song;
}


// ---------- phones: backups, "send to the other one", uploads ----------
// Each phone has a random id + the name set in its Profil. Nothing here leaves the PC.
const BACKUPS = path.join(DATA, 'backups');
const INBOX = path.join(DATA, 'inbox');
const DEVICES = path.join(DATA, 'devices.json');
fs.mkdirSync(BACKUPS, { recursive: true });
fs.mkdirSync(INBOX, { recursive: true });
let devices = {};
try { devices = JSON.parse(fs.readFileSync(DEVICES, 'utf8')); } catch {}
const safeDevice = (d) => (typeof d === 'string' && /^[\w-]{6,64}$/.test(d) ? d : null);
function seeDevice(id, name, platform) {
  devices[id] = { name: String(name || 'iPhone').slice(0, 40), lastSeen: Date.now(), platform: ['ios', 'android', 'web'].includes(platform) ? platform : devices[id]?.platform };
  fs.writeFileSync(DEVICES, JSON.stringify(devices));
}
const deviceList = () => Object.entries(devices).map(([id, d]) => ({ id, ...d })).sort((a, b) => b.lastSeen - a.lastSeen);
const inboxFile = (d) => path.join(INBOX, d + '.json');
const readInbox = (d) => { try { return JSON.parse(fs.readFileSync(inboxFile(d), 'utf8')); } catch { return []; } };
const fileForKey = (key) => {
  const k = path.basename(String(key));
  const ext = ['.mp3', '.m4a'].find((e) => fs.existsSync(path.join(MUSIC, k + e)));
  if (!ext) return null;
  return { audio: `/files/${encodeURIComponent(k + ext)}`, art: fs.existsSync(path.join(MUSIC, k + '.cover.jpg')) ? `/files/${encodeURIComponent(k + '.cover.jpg')}` : null };
};
// ---------- together: shared playlists, Jam, duo stats ----------
const SHARED = path.join(DATA, 'shared.json');
let shared = {};
try { shared = JSON.parse(fs.readFileSync(SHARED, 'utf8')); } catch {}
const saveShared = () => fs.writeFileSync(SHARED, JSON.stringify(shared));
const cleanItem = (i) => ({ key: path.basename(String(i.key)), title: String(i.title || '').slice(0, 200), artist: String(i.artist || '').slice(0, 200), album: String(i.album || '').slice(0, 200), duration: Number(i.duration) || 0 });
const sharedForPhone = (p) => ({ ...p, items: p.items.map((i) => { const f = fileForKey(i.key); return f && { ...i, ...f }; }).filter(Boolean) });

// One Jam at a time (it's for the two of them). Kept in memory: a PC restart ends it.
let jam = null;

// Duo stats read the phones' latest backups (plays are in there). Cached per backup file.
const backupCache = new Map();
function latestState(d) {
  const dir = backupDir(d);
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  if (!files.length) return null;
  const file = path.join(dir, files[files.length - 1]);
  const c = backupCache.get(d);
  if (c && c.file === file) return c.doc;
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    backupCache.set(d, { file, doc });
    return doc;
  } catch { return null; }
}
const songKey = (t) => `${String(t.title || '').toLowerCase().replace(/\s*[([].*?[)\]]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}|${String(t.artist || '').toLowerCase().split(/[,&]| feat/)[0].trim()}`;
function periodStart(p) {
  const now = new Date();
  if (p === 'day') return Date.now() - 3 * 24 * 3600e3;
  if (p === 'week') return Date.now() - 7 * 24 * 3600e3;
  if (p === 'month') return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return new Date(now.getFullYear(), 0, 1).getTime();
}
function duo(period) {
  const from = periodStart(period);
  const people = [];
  // the two iPhones (not the app preview on the PC), most recently seen first
  for (const d of Object.keys(devices).filter((x) => devices[x].platform !== 'web').sort((a, b) => devices[b].lastSeen - devices[a].lastSeen)) {
    const doc = latestState(d);
    if (!doc?.state) continue;
    const st = doc.state;
    const songs = new Map();
    let seconds = 0;
    const artists = new Map();
    for (const p of st.plays || []) {
      if (p.at < from) continue;
      const t = st.tracks?.[p.trackId];
      if (!t) continue;
      const k = songKey(t);
      const cur = songs.get(k) || { n: 0, title: t.title, artist: t.artist, key: p.trackId.startsWith('pc:') ? p.trackId.slice(3) : t.upKey || null, duration: t.duration };
      cur.n++;
      songs.set(k, cur);
      seconds += p.seconds || 0;
      artists.set(t.artist, (artists.get(t.artist) || 0) + 1);
    }
    if (!songs.size) { people.push({ device: d, name: devices[d].name, minutes: 0, top: [], topArtist: null, songs }); continue; }
    people.push({
      device: d,
      name: devices[d].name,
      minutes: Math.round(seconds / 60),
      top: [...songs.values()].sort((a, b) => b.n - a.n).slice(0, 5),
      topArtist: [...artists.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null,
      songs,
    });
  }
  // songs both of them played, ranked by the smaller count (a song "we" both love)
  let common = [];
  if (people.length >= 2) {
    const [a, b] = people;
    for (const [k, x] of a.songs) {
      const y = b.songs.get(k);
      if (y) common.push({ ...x, n: Math.min(x.n, y.n), total: x.n + y.n, key: x.key || y.key });
    }
    common.sort((p, q) => q.n - p.n || q.total - p.total);
  }
  const withFile = (s) => s && { ...s, ...(s.key ? fileForKey(s.key) || {} : {}) };
  return {
    period,
    people: people.map(({ songs, ...p }) => ({ ...p, top: p.top.map(withFile) })),
    common: common.slice(0, 10).map(withFile),
    commonCount: common.length,
  };
}

function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (d) => { n += d.length; if (n > max) { req.destroy(); reject(new Error('trop gros')); } else chunks.push(d); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const backupDir = (d) => path.join(BACKUPS, d);
function listBackups() {
  return fs.readdirSync(BACKUPS).filter((d) => safeDevice(d)).map((d) => {
    const files = fs.readdirSync(backupDir(d)).filter((f) => f.endsWith('.json')).sort();
    if (!files.length) return null;
    try {
      const last = JSON.parse(fs.readFileSync(path.join(backupDir(d), files[files.length - 1]), 'utf8'));
      return { device: d, name: last.name, at: last.at, songs: last.songs, playlists: last.playlists };
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => b.at - a.at);
}

// ---------- instant import: list a link's songs now, download each one only when it's played ----------
const ytThumb = (u) => { const id = u && ytIdOf(u); return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null; };
function cleanForList(info) {
  const c = cleanYouTube({ ...info, channel: info.channel || info.uploader });
  let { title, artist } = c;
  const feat = artist.match(/\s*[([]?\s*\b(feat\.?|ft\.?)\s+([^)\]]+)[)\]]?\s*$/i);
  if (feat && feat.index) { artist = artist.slice(0, feat.index).trim(); title = `${title} (feat. ${feat[2].trim()})`; }
  return { title, artist: artist === 'Artiste inconnu' ? '' : artist };
}
async function resolveForPhone(url) {
  const r = await resolveLink(url);
  return {
    kind: r.kind, title: r.title, cover: r.cover || null,
    entries: r.entries.map((e) => ({
      entry: { key: e.key, url: e.url, meta: e.meta },
      // YouTube playlists: "Artist - Title (Clip Officiel)" → split, like a downloaded song.
      ...(e.meta?.artist ? { title: e.meta.title || '', artist: e.meta.artist } : (e.meta?.title || e.info?.title) ? cleanForList({ ...(e.info || {}), title: e.meta?.title || e.info.title, channel: e.meta?.channel || e.info?.channel }) : { title: '', artist: '' }),
      album: e.meta?.album || '',
      duration: e.meta?.duration || e.info?.duration || 0,
      art: e.meta?.art || ytThumb(e.url),
    })),
  };
}
const fetching = new Map(); // same song asked twice at once → one download
function fetchOne(entry) {
  const k = JSON.stringify([entry.key, entry.url, entry.meta?.title, entry.meta?.artist]);
  if (!fetching.has(k)) fetching.set(k, downloadSong(entry).finally(() => fetching.delete(k)));
  return fetching.get(k);
}
// After an instant import, the PC quietly fetches the whole playlist (2 at a time),
// so every song is ready before it's tapped. A song tapped meanwhile jumps ahead (fetchOne is shared).
const background = [];
let bgRunning = 0;
function fetchInBackground(entries) {
  background.push(...entries);
  while (bgRunning < 2 && background.length) {
    bgRunning++;
    (async () => {
      while (background.length) {
        const e = background.shift();
        try { await fetchOne(e); } catch (err) { console.log(`  ✗ ${e.meta?.title || e.url}: ${err.message}`); }
      }
      bgRunning--;
    })();
  }
}
const songForPhone = (song) => ({
  key: song.file.replace(/\.(mp3|m4a)$/, ''), audio: `/files/${encodeURIComponent(song.file)}`,
  art: song.art ? `/files/${encodeURIComponent(song.art)}` : null,
  title: song.title, artist: song.artist, album: song.album, duration: song.duration,
});

// ---------- jobs ----------
const jobs = new Map();
function newJob(url) {
  const id = crypto.randomBytes(6).toString('hex');
  const job = { id, url, status: 'resolving', kind: null, title: null, cover: null, items: [], error: null, createdAt: Date.now() };
  jobs.set(id, job);
  for (const [k, j] of jobs) if (Date.now() - j.createdAt > 6 * 3600e3) jobs.delete(k);
  work(job).catch((e) => { job.status = 'error'; job.error = e.message; });
  return job;
}

async function work(job) {
  console.log(`→ ${job.url}`);
  const r = await resolveLink(job.url);
  job.kind = r.kind;
  job.title = r.title;
  job.cover = r.cover || null;
  if (!r.entries.length) throw new Error('Aucun son trouvé sur ce lien');
  job.items = r.entries.map((e, i) => ({
    n: i, status: 'pending', title: e.meta?.title || e.info?.title || '', artist: e.meta?.artist || '', error: null, song: null, _e: e,
  }));
  job.status = 'running';
  let next = 0;
  const worker = async () => {
    while (next < job.items.length) {
      const it = job.items[next++];
      it.status = 'downloading';
      try {
        it.song = await downloadSong(it._e);
        it.status = 'done';
        console.log(`  ✓ ${it.song.artist} — ${it.song.title}`);
      } catch (e) {
        it.status = 'error';
        it.error = e.message;
        console.log(`  ✗ ${it.title}: ${e.message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  job.status = job.items.some((i) => i.status === 'done') ? 'done' : 'error';
  if (job.status === 'error') job.error = job.items[0]?.error || 'Échec du téléchargement';
}

const publicJob = (j) => ({
  id: j.id, status: j.status, kind: j.kind, title: j.title, error: j.error,
  cover: j.cover,
  total: j.items.length,
  done: j.items.filter((i) => i.status === 'done' || i.status === 'error').length,
  items: j.items.map((i) => ({
    n: i.n, status: i.status, title: i.song?.title || i.title, artist: i.song?.artist || i.artist, error: i.error,
    ...(i.song && {
      album: i.song.album, duration: i.song.duration,
      audio: `/files/${encodeURIComponent(i.song.file)}`,
      art: i.song.art ? `/files/${encodeURIComponent(i.song.art)}` : null,
      key: i.song.file.replace(/\.(mp3|m4a)$/, ''),
    }),
  })),
});

// ---------- live: a song not on the PC yet plays while the PC downloads it ----------
// yt-dlp only finds the audio's address (~3 s); the PC relays it to the phone right away,
// and keeps downloading its own copy alongside (next plays come from the PC's file).
const live = new Map();
const entryKey = (e) => JSON.stringify([e.key, e.url, e.meta?.title, e.meta?.artist]);
function cachedSong(entry) {
  const id = (entry.key && index.keys[entry.key]) || (entry.url && ytIdOf(entry.url));
  const song = id && index.songs[id];
  return song && fs.existsSync(path.join(MUSIC, song.file)) ? song : null;
}
function liveSource(entry) {
  const k = entryKey(entry);
  const c = live.get(k);
  if (c && Date.now() - c.at < 3 * 3600e3) return c.p;
  const p = (async () => {
    const source = entry.url || `https://music.youtube.com/watch?v=${await searchYouTubeMusic(entry.meta)}`;
    // The visionOS client gives addresses the PC can relay (the default TV one answers 403), and it's faster.
    const ask = (extra) => run(YTDLP, [...YT_BASE, ...extra, '-f', 'bestaudio[ext=m4a]/bestaudio', '--no-playlist',
      '--print', '%(url)s', '--print', '%(filesize,filesize_approx)s', '--print', '%(ext)s', '--print', '%(http_headers)j', '--', source]);
    const out = await ask(['--extractor-args', 'youtube:player_client=visionos']).catch(() => ask([]));
    const [url, size, ext, hj] = out.trim().split(/\r?\n/).slice(-4);
    // YouTube only answers with the same headers yt-dlp used (they depend on the client it picked).
    let headers = { 'User-Agent': UA };
    try { headers = { ...JSON.parse(hj) }; } catch {}
    delete headers['Sec-Fetch-Mode'];
    if (!/^https:/.test(url)) throw new Error('Son introuvable');
    let total = Number(size) || 0;
    if (!total) {
      const r = await fetch(url, { headers: { ...headers, Range: 'bytes=0-0' } });
      total = Number((r.headers.get('content-range') || '').split('/')[1]) || 0;
      r.body?.cancel?.();
      if (!total) throw new Error('Taille inconnue');
    }
    return { url, headers, size: total, type: ext === 'webm' ? 'audio/webm' : 'audio/mp4' };
  })();
  live.set(k, { p, at: Date.now() });
  p.catch(() => live.delete(k));
  for (const [x, v] of live) if (Date.now() - v.at > 3 * 3600e3) live.delete(x);
  return p;
}
// Phone asks for a byte range: relay it from YouTube in 8 MB pieces (big single requests get cut).
async function relay(req, res, src) {
  const { size } = src;
  const head = { 'Content-Type': src.type, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' };
  const rm = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0, end = size - 1;
  if (rm && (rm[1] || rm[2])) {
    start = rm[1] ? +rm[1] : Math.max(0, size - +rm[2]);
    end = rm[1] && rm[2] ? Math.min(+rm[2], size - 1) : size - 1;
    if (start >= size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}`, 'Access-Control-Allow-Origin': '*' });
      return res.end();
    }
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
  } else res.writeHead(200, { ...head, 'Content-Length': size });
  if (req.method === 'HEAD') return res.end();
  let closed = false;
  res.on('close', () => { closed = true; });
  const PIECE = 8 * 1024 * 1024;
  for (let at = start; at <= end && !closed; at += PIECE) {
    const r = await fetch(src.url, { headers: { ...src.headers, Range: `bytes=${at}-${Math.min(end, at + PIECE - 1)}` } });
    if (r.status !== 206 && r.status !== 200) throw new Error(`YouTube ${r.status} (${new URL(src.url).searchParams.get("c")} @${at})`);
    for await (const chunk of r.body) {
      if (closed) break;
      if (!res.write(chunk)) await new Promise((ok) => {
        const done = () => { res.off('drain', done); res.off('close', done); ok(); };
        res.on('drain', done); res.on('close', done);
      });
    }
  }
  res.end();
}
function serveFile(req, res, p) {
  const name = path.basename(p);
  const size = fs.statSync(p).size;
  const type = name.endsWith('.mp3') ? 'audio/mpeg' : name.endsWith('.m4a') ? 'audio/mp4' : 'image/jpeg';
  const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' };
  // Byte ranges: the phone streams the song (plays while it arrives, jumps anywhere).
  const rm = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (rm && (rm[1] || rm[2])) {
    let start = rm[1] ? +rm[1] : Math.max(0, size - +rm[2]);
    let end = rm[1] && rm[2] ? Math.min(+rm[2], size - 1) : size - 1;
    if (start >= size || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}`, 'Access-Control-Allow-Origin': '*' });
      return res.end();
    }
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(p, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...head, 'Content-Length': size });
  if (req.method === 'HEAD') return res.end();
  return fs.createReadStream(p).pipe(res);
}

// ---------- HTTP ----------
// Only answer devices on the home network, or her phone through Tailscale (100.64.0.0/10, private tunnel).
const isLocal = (ip) =>
  /^(::1|127\.|::ffff:127\.|10\.|::ffff:10\.|192\.168\.|::ffff:192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::ffff:172\.(1[6-9]|2\d|3[01])\.|fe80:|fd)/i.test(ip || '') ||
  /^(::ffff:)?100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip || '');

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function readBody(req, max = 2e5) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (d) => { s += d; if (s.length > max) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (!isLocal(req.socket.remoteAddress)) return send(res, 403, { error: 'réseau local uniquement' });
  if (req.method === 'OPTIONS') return send(res, 204, '', 'text/plain');
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/ping') {
      return send(res, 200, { app: 'slowverb-pc', version: VERSION, name: os.hostname(), songs: Object.keys(index.songs).length, features: ['live', 'radio'] });
    }
    if (u.pathname === '/api/resolve' && req.method === 'POST') {
      const { url } = await readBody(req);
      if (typeof url !== 'string' || !/^https?:\/\/[^\s]+$/i.test(url.trim())) return send(res, 400, { error: 'Lien invalide' });
      let r;
      try { r = await resolveForPhone(url.trim()); } catch (e) { return send(res, 502, { error: e.message }); }
      // Only the first songs are prepared ahead (they're the likely first listens); the rest
      // is fetched when played. Importing a playlist must not fill the PC with hundreds of songs.
      if (r.kind !== 'track') fetchInBackground(r.entries.slice(0, 6).map((x) => x.entry));
      return send(res, 200, r);
    }
    if (u.pathname === '/api/fetch' && req.method === 'POST') {
      const { entry, remap } = await readBody(req);
      if (!entry || (typeof entry.url !== 'string' && !entry.meta)) return send(res, 400, { error: 'Son inconnu' });
      try {
        const song = await fetchOne(entry);
        // She picked the right version by hand: use it from now on for this Spotify/Deezer song too.
        const id = entry.url && ytIdOf(entry.url);
        if (typeof remap === 'string' && remap && id && index.songs[id]) { index.keys[remap] = id; saveIndex(); }
        return send(res, 200, songForPhone(song));
      } catch (e) { return send(res, 502, { error: e.message }); }
    }
    if (u.pathname === '/api/jobs' && req.method === 'POST') {
      const { url } = await readBody(req);
      if (typeof url !== 'string' || !/^https?:\/\/[^\s]+$/i.test(url.trim())) return send(res, 400, { error: 'Lien invalide' });
      return send(res, 200, publicJob(newJob(url.trim())));
    }

    // --- phones ---
    if (u.pathname === '/api/hello' && req.method === 'POST') {
      const b = await readBody(req);
      const d = safeDevice(b.device);
      if (!d) return send(res, 400, { error: 'appareil inconnu' });
      seeDevice(d, b.name, b.platform);
      return send(res, 200, { devices: deviceList(), inbox: readInbox(d).length });
    }
    const bm = u.pathname.match(/^\/api\/backup\/([\w-]+)$/);
    if (bm && safeDevice(bm[1])) {
      const d = bm[1];
      if (req.method === 'PUT') {
        const raw = await readRaw(req, 50e6);
        const b = JSON.parse(raw.toString('utf8'));
        const dir = backupDir(d);
        fs.mkdirSync(dir, { recursive: true });
        const at = Date.now();
        const doc = { device: d, name: String(b.name || 'iPhone').slice(0, 40), at, songs: Object.keys(b.state?.tracks || {}).length, playlists: (b.state?.playlists || []).length, state: b.state };
        fs.writeFileSync(path.join(dir, `${at}.json`), JSON.stringify(doc));
        // keep the 15 most recent
        fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().slice(0, -15).forEach((f) => fs.rmSync(path.join(dir, f), { force: true }));
        seeDevice(d, doc.name);
        return send(res, 200, { at });
      }
      const files = fs.existsSync(backupDir(d)) ? fs.readdirSync(backupDir(d)).filter((f) => f.endsWith('.json')).sort() : [];
      if (!files.length) return send(res, 404, { error: 'aucune sauvegarde' });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      return fs.createReadStream(path.join(backupDir(d), files[files.length - 1])).pipe(res);
    }
    if (u.pathname === '/api/backups') return send(res, 200, { backups: listBackups() });
    if (u.pathname === '/api/has') {
      // which upload keys the PC already has (so phones only send what's missing)
      const keys = (u.searchParams.get('keys') || '').split(',').filter(Boolean);
      return send(res, 200, { have: keys.filter((k) => fileForKey(k)) });
    }
    if (u.pathname === '/api/upload' && req.method === 'POST') {
      const key = String(u.searchParams.get('key') || '');
      if (!/^up_[\w-]{4,80}$/.test(key)) return send(res, 400, { error: 'clé invalide' });
      const art = u.searchParams.get('kind') === 'art';
      const buf = await readRaw(req, art ? 10e6 : 300e6);
      if (buf.length < 64) return send(res, 400, { error: 'fichier vide' });
      fs.writeFileSync(path.join(MUSIC, key + (art ? '.cover.jpg' : '.mp3')), buf);
      return send(res, 200, { key });
    }
    if (u.pathname === '/api/send' && req.method === 'POST') {
      const b = await readBody(req, 5e6);
      const to = safeDevice(b.to);
      if (!to || !devices[to]) return send(res, 400, { error: 'destinataire inconnu' });
      const items = (Array.isArray(b.items) ? b.items : []).map((i) => {
        const f = fileForKey(i.key);
        return f && { key: path.basename(String(i.key)), title: String(i.title || ''), artist: String(i.artist || ''), album: String(i.album || ''), duration: Number(i.duration) || 0, ...f };
      }).filter(Boolean);
      if (!items.length) return send(res, 400, { error: 'aucun son disponible sur le PC' });
      const msg = { id: crypto.randomBytes(6).toString('hex'), from: String(b.fromName || 'Quelqu\'un').slice(0, 40), at: Date.now(), playlist: b.playlist ? String(b.playlist).slice(0, 80) : null, note: b.note ? String(b.note).slice(0, 300) : null, items };
      fs.writeFileSync(inboxFile(to), JSON.stringify([...readInbox(to), msg]));
      return send(res, 200, { sent: items.length });
    }
    const im = u.pathname.match(/^\/api\/inbox\/([\w-]+)$/);
    if (im && safeDevice(im[1])) {
      const d = im[1];
      if (req.method === 'POST') {
        const { ids } = await readBody(req);
        const keep = readInbox(d).filter((m) => !(ids || []).includes(m.id));
        fs.writeFileSync(inboxFile(d), JSON.stringify(keep));
        return send(res, 200, { left: keep.length });
      }
      return send(res, 200, { messages: readInbox(d) });
    }
    // --- together ---
    const sm = u.pathname.match(/^\/api\/shared\/([\w-]+)$/);
    if (sm && safeDevice(sm[1])) {
      const d = sm[1];
      if (req.method === 'POST') {
        const b = await readBody(req, 5e6);
        const id = /^[\w-]{4,40}$/.test(b.id || '') ? b.id : crypto.randomBytes(6).toString('hex');
        const old = shared[id];
        if (old && !old.members.includes(d)) return send(res, 403, { error: 'playlist d\'un autre téléphone' });
        const members = [...new Set([d, ...(old?.members || []), ...(Array.isArray(b.members) ? b.members.filter(safeDevice) : [])])].slice(0, 4);
        shared[id] = { id, name: String(b.name || old?.name || 'Notre playlist').slice(0, 80), members, items: (Array.isArray(b.items) ? b.items : []).map(cleanItem).slice(0, 2000), at: Date.now(), by: devices[d]?.name || 'iPhone' };
        saveShared();
        return send(res, 200, { id, at: shared[id].at });
      }
      return send(res, 200, { playlists: Object.values(shared).filter((p) => p.members.includes(d)).map(sharedForPhone) });
    }
    if (u.pathname === '/api/jam') {
      if (req.method === 'POST') {
        const b = await readBody(req);
        const d = safeDevice(b.device);
        if (!d) return send(res, 400, { error: 'appareil inconnu' });
        if (b.action === 'stop') { if (jam && jam.host === d) jam = null; return send(res, 200, { jam: null, now: Date.now() }); }
        if (b.action === 'leave') { if (jam) delete jam.guests[d]; return send(res, 200, { jam, now: Date.now() }); }
        if (b.action === 'join') {
          if (!jam) return send(res, 404, { error: 'plus de Jam en cours' });
          jam.guests[d] = devices[d]?.name || 'iPhone';
          return send(res, 200, { jam, now: Date.now() });
        }
        // start / update: the host says what's playing
        const t = b.track && cleanItem(b.track);
        const f = t && fileForKey(t.key);
        if (!f) return send(res, 400, { error: 'ce son n\'est pas sur le PC' });
        if (b.action === 'start' || !jam || jam.host !== d) jam = { id: crypto.randomBytes(4).toString('hex'), host: d, hostName: devices[d]?.name || 'iPhone', guests: {} };
        Object.assign(jam, { track: { ...t, ...f }, pos: Math.max(0, Number(b.pos) || 0), playing: !!b.playing, speed: Number(b.speed) || 1, at: Date.now() });
        return send(res, 200, { jam, now: Date.now() });
      }
      // a host that went silent for 2 minutes has left
      if (jam && Date.now() - jam.at > 120e3 && !jam.playing) jam = null;
      return send(res, 200, { jam, now: Date.now() });
    }
    if (u.pathname === '/api/duo') {
      const p = ['day', 'week', 'month', 'year'].includes(u.searchParams.get('period')) ? u.searchParams.get('period') : 'week';
      return send(res, 200, duo(p));
    }

    // Search relay for the app's web preview only (browsers can't call YouTube directly). Fixed targets.
    const ym = u.pathname.match(/^\/api\/yt\/(music|web|music-browse|music-next)$/);
    if (ym && req.method === 'POST') {
      const target = {
        music: 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
        'music-browse': 'https://music.youtube.com/youtubei/v1/browse?prettyPrint=false',
        'music-next': 'https://music.youtube.com/youtubei/v1/next?prettyPrint=false',
        web: 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
      }[ym[1]];
      const body = await readBody(req);
      const r = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA, Origin: ym[1] === 'web' ? 'https://www.youtube.com' : 'https://music.youtube.com' },
        body: JSON.stringify(body),
      });
      return send(res, r.status, await r.json());
    }
    const jm = u.pathname.match(/^\/api\/jobs\/([a-f0-9]+)$/);
    if (jm) {
      const j = jobs.get(jm[1]);
      return j ? send(res, 200, publicJob(j)) : send(res, 404, { error: 'Tâche inconnue (PC redémarré ?)' });
    }
    const fm = u.pathname.match(/^\/files\/([^/]+)$/);
    if (fm) {
      let name = path.basename(decodeURIComponent(fm[1]));
      // Phones build '<key>.mp3' links: serve the .m4a when that's what the PC has.
      if (name.endsWith('.mp3') && !fs.existsSync(path.join(MUSIC, name))) name = name.slice(0, -4) + '.m4a';
      const p = path.join(MUSIC, name);
      if (!fs.existsSync(p)) return send(res, 404, { error: 'fichier absent' });
      return serveFile(req, res, p);
    }
    // /api/live/<entry as base64url JSON>: plays a song the PC hasn't downloaded yet.
    const lm = u.pathname.match(/^\/api\/live\/([\w-]+)$/);
    if (lm && (req.method === 'GET' || req.method === 'HEAD')) {
      let entry;
      try { entry = JSON.parse(Buffer.from(lm[1], 'base64url').toString('utf8')); } catch {}
      if (!entry || (typeof entry.url !== 'string' && !entry.meta)) return send(res, 400, { error: 'Son inconnu' });
      const have = cachedSong(entry);
      if (have) return serveFile(req, res, path.join(MUSIC, have.file));
      fetchOne(entry).catch(() => {}); // the PC's own copy, for next time
      let src;
      try { src = await liveSource(entry); } catch (e) { return send(res, 502, { error: e.message }); }
      const now = cachedSong(entry);
      if (now) return serveFile(req, res, path.join(MUSIC, now.file));
      try { return await relay(req, res, src); } catch (e) {
        console.log('  ✗ lecture directe:', e.message);
        live.delete(entryKey(entry));
        if (!res.headersSent) return send(res, 502, { error: e.message });
        return res.destroy();
      }
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 500, { error: e.message });
  }
});

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal && isLocal(a.address)).map((a) => a.address);
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('SlowVerb PC est prêt.');
  console.log(`Musique gardée dans : ${MUSIC}`);
  for (const ip of lanAddresses()) console.log(`  Adresse pour l'app : ${ip}:${PORT}`);
  console.log('Laisse cette fenêtre ouverte (tu peux la réduire).\n');
});

// Sites change often: keep yt-dlp up to date (at start, then every 12 h).
const updateYtDlp = () => spawn(YTDLP, ['--compat-options', 'no-certifi', '-U'], { windowsHide: true }).on('error', () => {});
updateYtDlp();
setInterval(updateYtDlp, 12 * 3600e3);

module.exports = { resolveLink, downloadSong };
