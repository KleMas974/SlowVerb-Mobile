// Plays songs from the PC while they arrive (instead of waiting for the whole file).
// Mounted once in the root layout; the engine says what to play and drives it through the handle.
import { memo, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { Audio, useAudioTagContext } from 'react-native-audio-api';
import type { AudioTagHandle } from 'react-native-audio-api';
import { engine } from './engine';

const snapshot = () => `${engine.stream?.id ?? ''}|${engine.fading?.id ?? ''}|${engine.fx.speed}|${engine.fx.keepVoice}`;

// memo: the root layout re-renders on every library change, and a re-render must never
// reload the stream (a new source object makes <Audio> start a second copy of the song).
export const StreamHost = memo(function StreamHost() {
  useSyncExternalStore((cb) => engine.subscribe(cb) as () => void, snapshot);
  const list = [engine.fading, engine.stream].filter((x): x is { uri: string; id: number } => !!x);
  if (!list.length || !engine.context) return null;
  // The song fading out stays mounted (same key) so it keeps playing until its fade ends.
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}>
      {list.map((st) => (
        <Stream key={st.id} id={st.id} uri={st.uri} speed={engine.fx.speed} keepVoice={engine.fx.keepVoice} />
      ))}
    </View>
  );
});

const Stream = memo(function Stream({ id, uri, speed, keepVoice }: { id: number; uri: string; speed: number; keepVoice: boolean }) {
  const ref = useRef<AudioTagHandle>(null);
  const source = useMemo(() => ({ uri }), [uri]);
  return (
    <Audio
      ref={ref}
      source={source}
      context={engine.context ?? undefined}
      preload="auto"
      playbackRate={speed}
      preservesPitch={keepVoice}
      onLoad={() => ref.current && engine.streamReady(id, ref.current)}
      onError={(e) => engine.streamFailed(id, e)}
      onPositionChange={(t) => engine.streamTime(id, t)}
      onEnded={() => engine.streamEnded(id)}
    >
      <Duration id={id} />
    </Audio>
  );
});

function Duration({ id }: { id: number }) {
  const { duration } = useAudioTagContext();
  useEffect(() => engine.streamDuration(id, duration), [id, duration]);
  return null;
}
