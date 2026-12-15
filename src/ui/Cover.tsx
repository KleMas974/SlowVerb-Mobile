// Artwork for a track or a collection; generated gradient when there's none.
import { View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { artUri, playlistImageUri } from '../lib/importer';
import { Collection, LibraryState, Track, UNKNOWN_ALBUM } from '../lib/library';
import { C, themed, colorsFor } from './theme';

type Props = { size: number; radius?: number };

export function TrackCover({ track, size, radius = 6 }: Props & { track?: Track | null }) {
  const uri = artUri(track);
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: radius }} contentFit="cover" transition={150} />;
  return <Placeholder seed={coverSeed(track)} size={size} radius={radius} icon="musical-note" />;
}

/** Same album → same color; songs without an album each get their own. */
export function coverSeed(t?: Track | null) {
  if (!t) return '?';
  return t.album && t.album !== UNKNOWN_ALBUM ? t.album : t.title;
}

function Placeholder({ seed, size, radius, icon }: { seed: string; size: number; radius: number; icon: keyof typeof Ionicons.glyphMap }) {
  const [a, b] = colorsFor(seed);
  return (
    <LinearGradient colors={[a, b]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: radius, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={size * 0.38} color="rgba(255,255,255,0.85)" />
    </LinearGradient>
  );
}

export function CollectionCover({ col, lib, size, radius = 6 }: Props & { col: Collection; lib: LibraryState }) {
  if (col.kind === 'liked') {
    return (
      <LinearGradient colors={['#8b5cf6', '#3b1d8f']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: size, height: size, borderRadius: radius, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="heart" size={size * 0.4} color="#fff" />
      </LinearGradient>
    );
  }
  const img = playlistImageUri(col.image);
  if (img) return <Image source={{ uri: img }} style={{ width: size, height: size, borderRadius: radius }} contentFit="cover" transition={150} />;
  const withArt = col.trackIds.map((id) => lib.tracks[id]).filter((t) => t?.art);
  // Up to 4 distinct covers → mosaic, like a streaming app.
  const seen = new Set<string>();
  const distinct = withArt.filter((t) => {
    const k = t.album + '|' + t.artist;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (col.kind === 'artist') {
    return distinct[0] ? <TrackCover track={distinct[0]} size={size} radius={size / 2} /> : <Placeholder seed={col.title} size={size} radius={size / 2} icon="person" />;
  }
  if (distinct.length >= 4) {
    const h = size / 2;
    return (
      <View style={[s.mosaic, { width: size, height: size, borderRadius: radius }]}>
        {distinct.slice(0, 4).map((t) => (
          <TrackCover key={t.id} track={t} size={h} radius={0} />
        ))}
      </View>
    );
  }
  if (distinct[0]) return <TrackCover track={distinct[0]} size={size} radius={radius} />;
  return <Placeholder seed={col.title} size={size} radius={radius} icon={col.kind === 'album' ? 'disc' : 'musical-notes'} />;
}

const s = themed(() => ({
  mosaic: { flexDirection: 'row', flexWrap: 'wrap', overflow: 'hidden', backgroundColor: C.card },
}));
