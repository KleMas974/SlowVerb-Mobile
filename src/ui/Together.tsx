// Screens bits for the "together" features: the Jam bar, "notre son du jour", the duo recap.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import { deviceId } from '../lib/library';
import { fromPC } from '../lib/importer';
import { Duo, DuoSong, fetchDuo, joinJam, playDuoSong, stopJam, useJam } from '../lib/together';
import { FadeIn, PressableScale } from './motion';
import { toast } from './useImport';
import { C, themed, withAlpha } from './theme';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Above the mini player: an invitation to join, or the Jam in progress. */
export function JamBar() {
  const { jam, joined } = useJam();
  const [busy, setBusy] = useState(false);
  if (!jam) return null;
  const host = jam.host === deviceId();
  const guests = Object.values(jam.guests);
  const label = host
    ? guests.length
      ? `🎧 Jam avec ${guests.join(', ')}`
      : '🎧 Ton Jam attend quelqu’un…'
    : joined
      ? `🎧 Jam avec ${jam.hostName}`
      : `🎧 ${jam.hostName} a lancé un Jam`;
  const act = async () => {
    setBusy(true);
    try {
      if (joined || host) await stopJam();
      else await joinJam();
    } catch (e) {
      toast(errText(e));
    }
    setBusy(false);
  };
  return (
    <FadeIn from={20}>
      <View style={s.jam}>
        <Text style={s.jamText} numberOfLines={1}>
          {label}
        </Text>
        <PressableScale style={[s.jamBtn, !(joined || host) && { backgroundColor: C.accent }]} onPress={act} disabled={busy}>
          {busy ? (
            <ActivityIndicator color={C.text} size="small" />
          ) : (
            <Text style={[s.jamBtnText, !(joined || host) && { color: C.onAccent }]}>{host ? 'Arrêter' : joined ? 'Quitter' : 'Rejoindre'}</Text>
          )}
        </PressableScale>
      </View>
    </FadeIn>
  );
}

function useDuo(period: 'day' | 'week' | 'month' | 'year') {
  const [d, setD] = useState<{ duo?: Duo; error?: string } | null>(null);
  useEffect(() => {
    let live = true;
    setD(null);
    fetchDuo(period).then(
      (duo) => live && setD({ duo }),
      (e) => live && setD({ error: errText(e) })
    );
    return () => {
      live = false;
    };
  }, [period]);
  return d;
}

const songArt = (x: DuoSong) => (x.art ? fromPC(x.art) : undefined);

/** Home: the song both of them listened to the most lately. */
export function SonDuJour() {
  const d = useDuo('day');
  const song = d?.duo?.common[0];
  if (!song || (d?.duo?.people.length ?? 0) < 2) return null;
  const names = d!.duo!.people.map((p) => p.name).join(' & ');
  return (
    <FadeIn>
      <PressableScale onPress={() => playDuoSong(song)} style={{ marginHorizontal: 16, marginTop: 18 }}>
        <LinearGradient colors={[withAlpha(C.accent, 0.55), withAlpha(C.accent, 0.12)]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.duoCard}>
          {songArt(song) ? <Image source={{ uri: songArt(song) }} style={s.duoArt} /> : <View style={[s.duoArt, { backgroundColor: C.cardHi }]} />}
          <View style={{ flex: 1 }}>
            <Text style={s.kicker}>💞 NOTRE SON DU JOUR</Text>
            <Text style={s.duoTitle} numberOfLines={1}>
              {song.title}
            </Text>
            <Text style={s.duoSub} numberOfLines={1}>
              {song.artist} · {names}
            </Text>
          </View>
          <View style={s.duoPlay}>
            <Ionicons name="play" size={20} color={C.onAccent} style={{ marginLeft: 2 }} />
          </View>
        </LinearGradient>
      </PressableScale>
    </FadeIn>
  );
}

const PERIODS = [
  ['week', 'Semaine'],
  ['month', 'Mois'],
  ['year', 'Année'],
] as const;

/** Profil: the recap of the two of them. */
export function DuoRecap() {
  const [period, setPeriod] = useState<'week' | 'month' | 'year'>('week');
  const d = useDuo(period);
  const me = deviceId();
  const people = d?.duo?.people ?? [];
  return (
    <View style={{ marginTop: 26 }}>
      <Text style={s.h2}>💞 Votre récap à deux</Text>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
        {PERIODS.map(([k, l]) => (
          <PressableScale key={k} onPress={() => setPeriod(k)} style={[s.pill, period === k && { backgroundColor: C.accent, borderColor: C.accent }]}>
            <Text style={[s.pillText, period === k && { color: C.onAccent }]}>{l}</Text>
          </PressableScale>
        ))}
      </View>
      {!d ? (
        <ActivityIndicator color={C.accent} style={{ marginTop: 18 }} />
      ) : d.error ? (
        <Text style={s.hint}>{d.error}</Text>
      ) : people.length < 2 ? (
        <Text style={s.hint}>Le récap à deux apparaît dès que MariRiRi est aussi sur l’autre iPhone, connectée au même PC (les stats passent par ses sauvegardes automatiques).</Text>
      ) : (
        <FadeIn key={period}>
          <View style={s.duoRow}>
            {people.slice(0, 2).map((p) => (
              <View key={p.device} style={s.person}>
                <Text style={s.personName} numberOfLines={1}>
                  {p.device === me ? `${p.name} (toi)` : p.name}
                </Text>
                <Text style={s.personMin}>{p.minutes}</Text>
                <Text style={s.personLabel}>minutes</Text>
                {p.topArtist && (
                  <Text style={s.personTop} numberOfLines={1}>
                    ⭐ {p.topArtist}
                  </Text>
                )}
                {p.top[0] && (
                  <PressableScale onPress={() => playDuoSong(p.top[0])}>
                    <Text style={s.personSong} numberOfLines={2}>
                      🔁 {p.top[0].title}
                    </Text>
                  </PressableScale>
                )}
              </View>
            ))}
          </View>
          <Text style={s.common}>
            {d.duo!.commonCount
              ? `🎶 ${d.duo!.commonCount} son${d.duo!.commonCount > 1 ? 's' : ''} écouté${d.duo!.commonCount > 1 ? 's' : ''} par vous deux`
              : 'Aucun son en commun sur cette période… envoyez-vous des sons ! 💌'}
          </Text>
          {d.duo!.common.slice(0, 5).map((x, i) => (
            <PressableScale key={i} style={s.cRow} onPress={() => playDuoSong(x)}>
              <Text style={s.rank}>{i + 1}</Text>
              {songArt(x) ? <Image source={{ uri: songArt(x) }} style={s.cArt} /> : <View style={[s.cArt, { backgroundColor: C.cardHi }]} />}
              <View style={{ flex: 1 }}>
                <Text style={s.cTitle} numberOfLines={1}>
                  {x.title}
                </Text>
                <Text style={s.cSub} numberOfLines={1}>
                  {x.artist} · {x.total} écoutes à deux
                </Text>
              </View>
            </PressableScale>
          ))}
        </FadeIn>
      )}
    </View>
  );
}

const s = themed(() => ({
  jam: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 10, marginBottom: 6, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, borderRadius: 14, backgroundColor: C.sheet, borderWidth: 1, borderColor: withAlpha(C.accent, 0.6) },
  jamText: { flex: 1, color: C.text, fontWeight: '700', fontSize: 13 },
  jamBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 12, backgroundColor: C.cardHi, minWidth: 84, alignItems: 'center' },
  jamBtnText: { color: C.text, fontWeight: '800', fontSize: 13 },
  duoCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16 },
  duoArt: { width: 62, height: 62, borderRadius: 10 },
  kicker: { color: C.text, fontSize: 11, fontWeight: '900', letterSpacing: 0.8 },
  duoTitle: { color: C.text, fontSize: 17, fontWeight: '800', marginTop: 3 },
  duoSub: { color: C.sub, fontSize: 13, marginTop: 2 },
  duoPlay: { width: 42, height: 42, borderRadius: 21, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  h2: { color: C.text, fontSize: 20, fontWeight: '800' },
  pill: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: C.cardHi, borderWidth: 1, borderColor: C.line },
  pillText: { color: C.text, fontWeight: '600', fontSize: 14 },
  hint: { color: C.sub, fontSize: 14, lineHeight: 20, marginTop: 12 },
  duoRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  person: { flex: 1, backgroundColor: C.card, borderRadius: 16, padding: 14 },
  personName: { color: C.text, fontWeight: '800', fontSize: 15 },
  personMin: { color: C.accent, fontSize: 30, fontWeight: '900', marginTop: 6 },
  personLabel: { color: C.sub, fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  personTop: { color: C.text, fontSize: 13, marginTop: 10 },
  personSong: { color: C.sub, fontSize: 13, marginTop: 4 },
  common: { color: C.text, fontWeight: '700', marginTop: 16, marginBottom: 6 },
  cRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  rank: { width: 18, color: C.sub, fontWeight: '700', textAlign: 'center' },
  cArt: { width: 48, height: 48, borderRadius: 8 },
  cTitle: { color: C.text, fontWeight: '700', fontSize: 15 },
  cSub: { color: C.sub, fontSize: 13, marginTop: 2 },
}));
