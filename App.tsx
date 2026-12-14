// Phase 0 prototype: import one song, play it with live SlowVerb effects.
import { useEffect, useReducer, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Slider from '@react-native-community/slider';
import * as DocumentPicker from 'expo-document-picker';
import { engine } from './src/audio/engine';
import { FxParams, PRESETS } from './src/audio/presets';

const C = {
  bg: '#0b0b10',
  panel: '#14141c',
  panel2: '#1b1b26',
  line: '#262636',
  text: '#ececf4',
  mute: '#8a8aa0',
  accent: '#a78bfa',
};

function useEngine() {
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    const unsub = engine.subscribe(force);
    const id = setInterval(() => engine.playing && force(), 250);
    return () => {
      unsub();
      clearInterval(id);
    };
  }, []);
  return engine;
}

const fmt = (t: number) => {
  t = Math.max(0, t);
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
};

const SLIDERS: { key: keyof FxParams; label: string; min: number; max: number; step: number; show: (v: number) => string }[] = [
  { key: 'speed', label: 'Vitesse', min: 0.5, max: 1.5, step: 0.01, show: (v) => `${Math.round(v * 100)} %` },
  { key: 'pitch', label: 'Tonalité', min: -12, max: 12, step: 1, show: (v) => (v > 0 ? `+${v}` : `${v}`) },
  { key: 'mix', label: 'Reverb', min: 0, max: 1, step: 0.01, show: (v) => `${Math.round(v * 100)} %` },
  { key: 'room', label: 'Taille de la salle', min: 0.5, max: 8, step: 0.1, show: (v) => `${v.toFixed(1)} s` },
  { key: 'bass', label: 'Basses', min: 0, max: 12, step: 0.5, show: (v) => `+${v} dB` },
  { key: 'tone', label: 'Douceur', min: 0, max: 1, step: 0.01, show: (v) => `${Math.round(v * 100)} %` },
];

export default function App() {
  const e = useEngine();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seeking, setSeeking] = useState<number | null>(null);

  async function pick() {
    setError(null);
    const res = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true });
    if (res.canceled) return;
    const f = res.assets[0];
    setLoading(true);
    try {
      await e.load({ uri: f.uri, title: f.name.replace(/\.[^.]+$/, '') });
      await e.play();
    } catch (err) {
      setError(`Impossible de lire ce fichier : ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  const pos = seeking ?? e.position;

  return (
    <View style={s.root}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={s.scroll}>
        <Text style={s.h1}>SlowVerb</Text>
        <Text style={s.sub}>slowed · reverb · speed up</Text>

        <View style={s.card}>
          <Text style={s.title} numberOfLines={2}>
            {e.track ? e.track.title : 'Aucun morceau'}
          </Text>
          {loading && <Text style={s.mute}>Chargement…</Text>}
          {error && <Text style={s.err}>{error}</Text>}

          <Slider
            style={{ marginTop: 12 }}
            minimumValue={0}
            maximumValue={Math.max(e.duration, 0.01)}
            value={pos}
            disabled={!e.duration}
            minimumTrackTintColor={C.accent}
            maximumTrackTintColor={C.line}
            thumbTintColor={C.text}
            onValueChange={setSeeking}
            onSlidingComplete={(v) => {
              e.seek(v);
              setSeeking(null);
            }}
          />
          <View style={s.row}>
            <Text style={s.mute}>{fmt(pos)}</Text>
            <Text style={s.mute}>{fmt(e.duration)}</Text>
          </View>

          <View style={[s.row, { marginTop: 12, gap: 10 }]}>
            <Pressable style={[s.btn, s.ghost]} onPress={pick}>
              <Text style={s.btnText}>Importer</Text>
            </Pressable>
            <Pressable style={[s.btn, !e.duration && { opacity: 0.4 }]} disabled={!e.duration} onPress={() => e.toggle()}>
              <Text style={[s.btnText, { color: C.bg }]}>{e.playing ? 'Pause' : 'Lecture'}</Text>
            </Pressable>
          </View>
        </View>

        <View style={s.card}>
          <View style={s.grid}>
            {PRESETS.map((p) => (
              <Pressable key={p.name} style={s.preset} onPress={() => e.setFx(p.fx)}>
                <Text style={s.presetName}>{p.name}</Text>
                <Text style={s.presetSub}>{p.sub}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={s.card}>
          {SLIDERS.map((sl) => (
            <View key={sl.key} style={{ marginBottom: 10 }}>
              <View style={s.row}>
                <Text style={s.label}>{sl.label}</Text>
                <Text style={s.mute}>{sl.show(e.fx[sl.key] as number)}</Text>
              </View>
              <Slider
                minimumValue={sl.min}
                maximumValue={sl.max}
                step={sl.step}
                value={e.fx[sl.key] as number}
                minimumTrackTintColor={C.accent}
                maximumTrackTintColor={C.line}
                thumbTintColor={C.text}
                onValueChange={(v) => e.setFx({ [sl.key]: v })}
              />
            </View>
          ))}
          <View style={[s.row, { alignItems: 'center' }]}>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>Garder la voix normale</Text>
              <Text style={s.presetSub}>change la vitesse sans rendre la voix grave ou aiguë</Text>
            </View>
            <Switch
              value={e.fx.keepVoice}
              onValueChange={(v) => e.setFx({ keepVoice: v })}
              trackColor={{ true: C.accent, false: C.line }}
            />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: 18, paddingTop: 64, paddingBottom: 48 },
  h1: { color: C.text, fontSize: 30, fontWeight: '800' },
  sub: { color: C.mute, marginBottom: 18 },
  card: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 18, padding: 18, marginBottom: 14 },
  title: { color: C.text, fontSize: 18, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  mute: { color: C.mute, fontSize: 13 },
  err: { color: '#ff7b8b', marginTop: 6 },
  label: { color: C.text, fontSize: 14, fontWeight: '600' },
  btn: { flex: 1, backgroundColor: C.accent, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  ghost: { backgroundColor: C.panel2, borderWidth: 1, borderColor: C.line },
  btnText: { color: C.text, fontWeight: '700', fontSize: 15 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  preset: { width: '48%', backgroundColor: C.panel2, borderColor: C.line, borderWidth: 1, borderRadius: 12, padding: 11 },
  presetName: { color: C.text, fontWeight: '700', fontSize: 13 },
  presetSub: { color: C.mute, fontSize: 11, marginTop: 2 },
});
