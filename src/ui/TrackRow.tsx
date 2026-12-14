import { memo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { FadeIn, PressableScale } from './motion';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Track } from '../lib/library';
import { TrackCover } from './Cover';
import { openTrackMenu } from './Sheets';
import { C, themed } from './theme';

type Props = {
  track: Track;
  active?: boolean;
  liked?: boolean;
  playlistId?: string;
  index?: number; // show a number instead of the cover (albums)
  onPress: () => void;
  onMenu?: () => void; // default: open the track menu
};

export const TrackRow = memo(function TrackRow({ track, active, liked, playlistId, index, onPress, onMenu }: Props) {
  const menu = onMenu ?? (() => openTrackMenu(track.id, playlistId));
  return (
    <FadeIn from={8}>
    <PressableScale scaleTo={0.97} style={s.row} onPress={onPress} onLongPress={menu}>
      {index !== undefined ? <Text style={[s.num, active && { color: C.accent }]}>{index + 1}</Text> : <TrackCover track={track} size={48} radius={4} />}
      <View style={{ flex: 1 }}>
        <Text style={[s.title, active && { color: C.accent }]} numberOfLines={1}>
          {track.title}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
          {liked && <Ionicons name="heart" size={11} color={C.accent} />}
          {track.source === 'pc' && <Ionicons name="cloud-outline" size={12} color={C.sub} />}
          {track.id.startsWith('pc:') && !track.source && <Ionicons name="arrow-down-circle" size={12} color={C.accent} />}
          <Text style={s.sub} numberOfLines={1}>
            {track.artist}
          </Text>
        </View>
      </View>
      <Pressable hitSlop={12} onPress={menu}>
        <Ionicons name="ellipsis-horizontal" size={20} color={C.sub} />
      </Pressable>
    </PressableScale>
    </FadeIn>
  );
});

const s = themed(() => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  num: { width: 28, textAlign: 'center', color: C.sub, fontSize: 15 },
  title: { color: C.text, fontSize: 15, fontWeight: '500' },
  sub: { color: C.sub, fontSize: 13, flexShrink: 1 },
}));
