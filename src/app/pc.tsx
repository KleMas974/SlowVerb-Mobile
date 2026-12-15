// "Mon PC": connection to SlowVerb PC (the home computer that downloads links).
import { useEffect, useState } from 'react';
import { Overlays } from '../ui/Overlays';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { removePendingLink, setCrossfade, setInstantPlay, setKeepOnPhone, setPC, useLibrary } from '../lib/library';
import { connectPC, findPC, PCInfo } from '../lib/pc';
import { backupNow, BackupInfo, listBackups, restoreBackup } from '../lib/sync';
import { openConfirm } from '../ui/Sheets';
import { runPendingLinks, useImportState } from '../ui/useImport';
import { IconButton } from '../ui/common';
import { C, themed } from '../ui/theme';

type Status = 'checking' | 'online' | 'offline';

function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'à l’instant';
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  return new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
}

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function PCScreen() {
  const insets = useSafeAreaInsets();
  const lib = useLibrary();
  const imp = useImportState();
  const [status, setStatus] = useState<Status>('checking');
  const [found, setFound] = useState<PCInfo | null>(null);
  const [manual, setManual] = useState('');
  const [error, setError] = useState<string | null>(null);
  const pending = lib.pendingLinks ?? [];
  const [backingUp, setBackingUp] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [backups, setBackups] = useState<BackupInfo[] | null>(null);

  const saveNow = async () => {
    setBackingUp(true);
    setBackupMsg(null);
    try {
      const at = await backupNow();
      setBackupMsg(at ? 'Sauvegarde faite ✓' : 'PC introuvable');
    } catch (e) {
      setBackupMsg(e instanceof Error ? e.message : String(e));
    }
    setBackingUp(false);
  };
  const showBackups = async () => {
    try {
      setBackups(await listBackups());
    } catch (e) {
      setBackupMsg(e instanceof Error ? e.message : String(e));
    }
  };
  const askRestore = (b: BackupInfo) =>
    openConfirm(
      'Restaurer cette sauvegarde ?',
      `La bibliothèque de ce téléphone sera remplacée par celle de « ${b.name} » (${b.songs} sons, ${b.playlists} playlists, ${ago(b.at)}). Les sons absents du téléphone s’écouteront depuis le PC.`,
      'Restaurer',
      async () => {
        try {
          const n = await restoreBackup(b.device);
          setBackupMsg(`Restauré : ${n} sons ✓`);
          setBackups(null);
        } catch (e) {
          setBackupMsg(e instanceof Error ? e.message : String(e));
        }
      },
    );

  const search = async () => {
    setStatus('checking');
    setError(null);
    const r = await findPC();
    setFound(r);
    setStatus(r ? 'online' : 'offline');
  };

  useEffect(() => {
    search();
  }, []);

  const connect = async () => {
    setStatus('checking');
    setError(null);
    try {
      setFound(await connectPC(manual));
      setStatus('online');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus('offline');
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top + 8 }}>
      <View style={s.head}>
        <IconButton icon="chevron-down" size={28} onPress={() => leave()} />
        <Text style={s.h1}>Mon PC</Text>
        <View style={{ width: 28 }} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 40, gap: 18 }}>
        <Text style={s.p}>
          Ton PC télécharge les liens YouTube, Spotify, Deezer, Apple Music, SoundCloud… puis les sons arrivent dans l’app. Une fois
          ajoutés, ils restent sur ton téléphone et marchent sans internet.
        </Text>

        <View style={s.card}>
          <View style={s.row}>
            {status === 'checking' ? (
              <ActivityIndicator color={C.accent} />
            ) : (
              <Ionicons name={status === 'online' ? 'checkmark-circle' : 'alert-circle'} size={26} color={status === 'online' ? '#4ade80' : C.danger} />
            )}
            <View style={{ flex: 1 }}>
              <Text style={s.title}>
                {status === 'checking' ? 'Recherche du PC…' : status === 'online' ? `Connecté à ${found?.name}` : 'PC introuvable'}
              </Text>
              <Text style={s.sub}>
                {status === 'online'
                  ? found?.address
                  : status === 'offline'
                    ? 'Le PC doit être allumé avec SlowVerb PC ouvert, et toi sur le même Wi-Fi.'
                    : lib.pc?.address ?? ''}
              </Text>
            </View>
          </View>
          <Pressable style={s.btn} onPress={search} disabled={status === 'checking'}>
            <Text style={s.btnText}>Chercher à nouveau</Text>
          </Pressable>
        </View>

        <View style={s.card}>
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Garder les sons sur l’iPhone</Text>
              <Text style={s.sub}>
                {lib.keepOnPhone !== true
                  ? 'Désactivé : les nouveaux sons restent sur le PC et s’écoutent en streaming (Wi-Fi, ou 4G avec Tailscale). Ça ne prend pas de place sur le téléphone, mais il faut du réseau et le PC allumé.'
                  : 'Activé : chaque son ajouté seul est copié sur le téléphone et marche sans réseau. Les playlists collées s’affichent en liste sans rien télécharger : appuie sur ⬇ dans une playlist pour la garder sur l’iPhone.'}
              </Text>
            </View>
            <Switch
              value={lib.keepOnPhone === true}
              onValueChange={setKeepOnPhone}
              trackColor={{ true: C.accent, false: C.cardHi }}
              thumbColor="#fff"
            />
          </View>
          <Text style={s.sub}>Tu peux aussi choisir son par son (menu « ⋯ ») ou toute une playlist (bouton ⬇).</Text>
        </View>

        <View style={s.card}>
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Lecture instantanée</Text>
              <Text style={s.sub}>
                {lib.instantPlay !== false
                  ? 'Activée : le son démarre pendant qu’il arrive du PC. Vitesse, reverb, basses et douceur marchent direct ; la Tonalité charge le son entier (quelques secondes, sans couper la musique).'
                  : 'Désactivée : le son entier est chargé avant de démarrer (plus lent). À utiliser seulement si la lecture instantanée bug.'}
              </Text>
            </View>
            <Switch
              value={lib.instantPlay !== false}
              onValueChange={setInstantPlay}
              trackColor={{ true: C.accent, false: C.cardHi }}
              thumbColor="#fff"
            />
          </View>
        </View>

        <View style={s.card}>
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>Fondu enchaîné</Text>
              <Text style={s.sub}>
                {(lib.crossfade ?? 2) > 0
                  ? 'Activé : les 2 dernières secondes d’un son se mélangent avec le début du suivant, sans blanc.'
                  : 'Désactivé : chaque son va jusqu’au bout, puis le suivant démarre.'}
              </Text>
            </View>
            <Switch
              value={(lib.crossfade ?? 2) > 0}
              onValueChange={(on) => setCrossfade(on ? 2 : 0)}
              trackColor={{ true: C.accent, false: C.cardHi }}
              thumbColor="#fff"
            />
          </View>
        </View>

        <View style={s.card}>
          <Text style={s.title}>Adresse à la main</Text>
          <Text style={s.sub}>Elle s’affiche dans la fenêtre SlowVerb PC (ex. 192.168.1.73:47800).</Text>
          <Text style={s.sub}>
            Pour ajouter des sons depuis l’extérieur (4G) : installe Tailscale sur le PC et sur l’iPhone (même compte), puis mets ici
            l’adresse Tailscale du PC (elle commence par 100.). Ça marche alors partout, tant que le PC est allumé.
          </Text>
          <TextInput
            value={manual}
            onChangeText={setManual}
            placeholder="192.168.1.…"
            placeholderTextColor={C.mute}
            style={s.input}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="numbers-and-punctuation"
            onSubmitEditing={connect}
          />
          {error && <Text style={[s.sub, { color: C.danger }]}>{error}</Text>}
          <Pressable style={s.btn} onPress={connect} disabled={!manual.trim()}>
            <Text style={s.btnText}>Se connecter</Text>
          </Pressable>
          {lib.pc && (
            <Pressable onPress={() => (setPC(undefined), setFound(null), setStatus('offline'))}>
              <Text style={[s.sub, { textAlign: 'center', marginTop: 4 }]}>Oublier ce PC</Text>
            </Pressable>
          )}
        </View>

        <View style={s.card}>
          <Text style={s.title}>Sauvegarde sur le PC</Text>
          <Text style={s.sub}>
            Tes playlists, likes, stats, réglages et les sons importés depuis Fichiers sont copiés sur le PC automatiquement, dès qu’il est
            joignable. Si tu changes d’iPhone ou supprimes l’app, tu récupères tout ici.
          </Text>
          <Text style={s.sub}>{lib.lastBackup ? `Dernière sauvegarde : ${ago(lib.lastBackup)}` : 'Pas encore de sauvegarde.'}</Text>
          {backupMsg && <Text style={s.sub}>{backupMsg}</Text>}
          <Pressable style={s.btn} onPress={saveNow} disabled={status !== 'online' || backingUp}>
            <Text style={s.btnText}>{backingUp ? 'Sauvegarde…' : 'Sauvegarder maintenant'}</Text>
          </Pressable>
          <Pressable style={s.btn} onPress={showBackups} disabled={status !== 'online'}>
            <Text style={s.btnText}>Restaurer une sauvegarde…</Text>
          </Pressable>
          {backups?.map((b) => (
            <Pressable key={b.device} style={s.row} onPress={() => askRestore(b)}>
              <Ionicons name="phone-portrait-outline" size={22} color={C.accent} />
              <View style={{ flex: 1 }}>
                <Text style={s.title}>
                  {b.name}
                  {b.device === lib.device ? ' (ce téléphone)' : ''}
                </Text>
                <Text style={s.sub}>
                  {b.songs} sons · {b.playlists} playlists · {ago(b.at)}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={C.sub} />
            </Pressable>
          ))}
          {backups && !backups.length && <Text style={s.sub}>Aucune sauvegarde sur ce PC.</Text>}
        </View>

        <View style={s.card}>
          <Text style={s.title}>Liens en attente ({pending.length})</Text>
          <Text style={s.sub}>Collés quand le PC n’était pas joignable : ils se téléchargent tout seuls dès qu’il répond.</Text>
          {pending.map((u) => (
            <View key={u} style={s.row}>
              <Ionicons name="time-outline" size={18} color={C.sub} />
              <Text style={[s.sub, { flex: 1 }]} numberOfLines={1}>
                {u}
              </Text>
              <IconButton icon="close" size={20} color={C.sub} onPress={() => removePendingLink(u)} />
            </View>
          ))}
          {pending.length > 0 && (
            <Pressable style={s.btn} onPress={() => runPendingLinks(pending)} disabled={imp.busy || status !== 'online'}>
              <Text style={s.btnText}>{imp.busy ? 'Téléchargement…' : 'Télécharger maintenant'}</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
      <Overlays />
    </View>
  );
}

const s = themed(() => ({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  h1: { color: C.text, fontSize: 18, fontWeight: '800' },
  p: { color: C.sub, lineHeight: 20 },
  card: { backgroundColor: C.card, borderRadius: 16, padding: 16, gap: 12, borderWidth: 1, borderColor: C.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: C.text, fontSize: 16, fontWeight: '700' },
  sub: { color: C.sub, fontSize: 13, lineHeight: 18 },
  input: { backgroundColor: C.cardHi, color: C.text, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16 },
  btn: { backgroundColor: C.cardHi, borderRadius: 22, paddingVertical: 11, alignItems: 'center' },
  btnText: { color: C.text, fontWeight: '700' },
}));
