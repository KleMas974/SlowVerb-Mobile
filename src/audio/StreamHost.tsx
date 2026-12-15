// Plays songs from the PC while they arrive (instead of waiting for the whole file).
// Mounted once in the root layout; the engine says what to play and drives it through the handle.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { Audio, useAudioTagContext } from 'react-native-audio-api';
import type { AudioTagHandle } from 'react-native-audio-api';
import { engine } from './engine';

const snapshot = () => `${engine.stream?.id ?? ''}|${engine.fx.speed}|${engine.fx.keepVoice}`;

export function StreamHost() {
  useSyncExternalStore((cb) => engine.subscribe(cb) as () => void, snapshot);
  const st = engine.stream;
  if (!st || !engine.context) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
      <Stream key={st.id} id={st.id} uri={st.uri} />
    </View>
  );
}

function Stream({ id, uri }: { id: number; uri: string }) {
  const ref = useRef<AudioTagHandle>(null);
  return (
    <Audio
      ref={ref}
      source={{ uri }}
      context={engine.context ?? undefined}
      preload="auto"
      playbackRate={engine.fx.speed}
      preservesPitch={engine.fx.keepVoice}
      onLoad={() => ref.current && engine.streamReady(id, ref.current)}
      onError={(e) => engine.streamFailed(id, e)}
      onPositionChange={(t) => engine.streamTime(id, t)}
      onEnded={() => engine.streamEnded(id)}
    >
      <Duration id={id} />
    </Audio>
  );
}

function Duration({ id }: { id: number }) {
  const { duration } = useAudioTagContext();
  useEffect(() => engine.streamDuration(id, duration), [id, duration]);
  return null;
}
