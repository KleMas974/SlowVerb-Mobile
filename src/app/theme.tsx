// "Personnaliser": her photo + name, the app's main color, the background (color or photo).
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import Slider from '@react-native-community/slider';
import { Ionicons } from '@expo/vector-icons';
import { setTheme, ThemeSettings, useLibrary } from '../lib/library';
import { keepImage, removeImage, themeImageUri } from '../ui/Background';
import { IconButton } from '../ui/common';
import { ACCENTS, BACKGROUNDS, C, DEFAULT_THEME, isHex, mix, themed } from '../ui/theme';

async function pickImage(): Promise<string | null> {
  const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
  if (r.canceled || !r.assets[0]) return null;
  return r.assets[0].uri;
}

const onColor = (hex: string) => {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  const l = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? '#0b0b10' : '#ffffff';
};

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function ThemeScreen() {
  const insets = useSafeAreaInsets();
  const lib = useLibrary();
  const [t, setT] = useState<Required<Omit<ThemeSettings, 'image'>> & { image?: string }>({ ...DEFAULT_THEME, ...(lib.theme ?? {}) });
  const [name, setName] = useState(lib.profile?.name ?? '');
  const [avatar, setAvatar] = useState(lib.profile?.avatar);
  const [accentHex, setAccentHex] = useState('');
  const [bgHex, setBgHex] = useState('');
  const created = useState<string[]>([])[0]; // images picked here, deleted again if not kept
  const patch = (p: Partial<typeof t>) => setT((x) => ({ ...x, ...p }));

  const chooseBg = async () => {
    const uri = await pickImage();
    if (!uri) return;
    const kept = keepImage(uri, 'bg');
    created.push(kept);
    patch({ image: kept });
  };
  const chooseAvatar = async () => {
    const uri = await pickImage();
    if (!uri) return;
    const kept = keepImage(uri, 'avatar');
    created.push(kept);
    setAvatar(kept);
  };

  const close = () => {
    created.forEach(removeImage);
    leave();
  };
  const apply = () => {
    // delete pictures that were replaced or picked then dropped
    const keep = new Set([t.image, avatar]);
    [...created, lib.theme?.image, lib.profile?.avatar].forEach((n) => n && !keep.has(n) && removeImage(n));
    leave();
    setTheme({ ...t }, { name: name.trim() || undefined, avatar });
  };

  const bgUri = themeImageUri(t.image);
  const avatarUri = themeImageUri(avatar);
  const sheet = mix(t.bg, '#ffffff', 0.1);

  return (
    <View style={{ flex: 1, paddingTop: insets.top + 8 }}>
      <View style={s.head}>
        <IconButton icon="close" size={26} onPress={close} />
        <Text style={s.h1}>Personnaliser</Text>
        <Pressable onPress={apply} hitSlop={10}>
          <Text style={[s.apply, { color: t.accent }]}>Appliquer</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 40, gap: 22 }}>
        {/* live preview */}
        <View style={[s.preview, { backgroundColor: t.bg }]}>
          {bgUri && (
            <>
              <Image source={{ uri: bgUri }} style={s.fill} contentFit="cover" blurRadius={t.blur} />
              <View style={[s.fill, { backgroundColor: `rgba(0,0,0,${t.dim})` }]} />
            </>
          )}
          <View style={s.previewTop}>
            <View style={[s.avatar, { width: 34, height: 34, backgroundColor: t.accent }]}>
              {avatarUri ? <Image source={{ uri: avatarUri }} style={{ width: 34, height: 34 }} /> : <Text style={{ color: onColor(t.accent), fontWeight: '800' }}>{(name || 'S')[0].toUpperCase()}</Text>}
            </View>
            <View style={[s.pill, { backgroundColor: t.accent }]}>
              <Text style={{ color: onColor(t.accent), fontWeight: '700', fontSize: 12 }}>Tout</Text>
            </View>
            <View style={[s.pill, { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
              <Text style={{ color: C.text, fontWeight: '600', fontSize: 12 }}>Playlists</Text>
            </View>
          </View>
          <View style={[s.previewMini, { backgroundColor: sheet }]}>
            <View style={[s.previewCover, { backgroundColor: t.accent, opacity: 0.6 }]} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontWeight: '700' }}>Ton son préféré</Text>
              <Text style={{ color: C.sub, fontSize: 12 }}>Artiste</Text>
            </View>
            <View style={[s.play, { backgroundColor: t.accent }]}>
              <Ionicons name="play" size={18} color={onColor(t.accent)} style={{ marginLeft: 2 }} />
            </View>
          </View>
        </View>

        {/* profile */}
        <Section title="Profil">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Pressable onPress={chooseAvatar} style={[s.avatar, { width: 64, height: 64, backgroundColor: C.cardHi }]}>
              {avatarUri ? <Image source={{ uri: avatarUri }} style={{ width: 64, height: 64 }} /> : <Ionicons name="camera-outline" size={26} color={C.sub} />}
            </Pressable>
            <TextInput value={name} onChangeText={setName} placeholder="Ton prénom" placeholderTextColor={C.mute} style={[s.input, { flex: 1 }]} />
          </View>
          {avatar && (
            <Pressable onPress={() => setAvatar(undefined)}>
              <Text style={s.link}>Retirer la photo de profil</Text>
            </Pressable>
          )}
        </Section>

        {/* accent */}
        <Section title="Couleur principale">
          <View style={s.swatches}>
            {ACCENTS.map((a) => (
              <Swatch key={a.color} color={a.color} on={t.accent.toLowerCase() === a.color} onPress={() => patch({ accent: a.color })} />
            ))}
          </View>
          <HexInput value={accentHex} onChange={setAccentHex} onValid={(h) => patch({ accent: h })} />
        </Section>

        {/* background */}
        <Section title="Fond">
          <View style={s.swatches}>
            {BACKGROUNDS.map((b) => (
              <Swatch key={b.color} color={b.color} ring on={!t.image && t.bg.toLowerCase() === b.color} onPress={() => patch({ bg: b.color, image: undefined })} />
            ))}
          </View>
          <HexInput value={bgHex} onChange={setBgHex} onValid={(h) => patch({ bg: h })} />
          <Pressable style={s.btn} onPress={chooseBg}>
            <Ionicons name="image-outline" size={18} color={C.text} />
            <Text style={s.btnText}>{t.image ? 'Changer la photo de fond' : 'Mettre une photo en fond'}</Text>
          </Pressable>
          {t.image && (
            <>
              <Text style={s.label}>Assombrir</Text>
              <Slider minimumValue={0} maximumValue={0.9} value={t.dim} onValueChange={(v) => patch({ dim: v })} minimumTrackTintColor={t.accent} maximumTrackTintColor={C.cardHi} thumbTintColor="#fff" />
              <Text style={s.label}>Flou</Text>
              <Slider minimumValue={0} maximumValue={30} step={1} value={t.blur} onValueChange={(v) => patch({ blur: v })} minimumTrackTintColor={t.accent} maximumTrackTintColor={C.cardHi} thumbTintColor="#fff" />
              <Pressable onPress={() => patch({ image: undefined })}>
                <Text style={s.link}>Retirer la photo de fond</Text>
              </Pressable>
            </>
          )}
        </Section>

        <Pressable onPress={() => setT({ ...DEFAULT_THEME })}>
          <Text style={s.link}>Revenir aux couleurs de base</Text>
        </Pressable>
        <Pressable style={[s.cta, { backgroundColor: t.accent }]} onPress={apply}>
          <Text style={[s.ctaText, { color: onColor(t.accent) }]}>Appliquer</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 12 }}>
      <Text style={s.section}>{title}</Text>
      {children}
    </View>
  );
}

function Swatch({ color, on, ring, onPress }: { color: string; on: boolean; ring?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.swatch, { borderColor: on ? C.text : ring ? C.line : 'transparent' }]}>
      <View style={[s.swatchIn, { backgroundColor: color }]}>{on && <Ionicons name="checkmark" size={18} color={onColor(color)} />}</View>
    </Pressable>
  );
}

function HexInput({ value, onChange, onValid }: { value: string; onChange: (v: string) => void; onValid: (hex: string) => void }) {
  return (
    <TextInput
      value={value}
      onChangeText={(v) => {
        onChange(v);
        if (isHex(v)) onValid(('#' + v.trim().replace('#', '')).toLowerCase());
      }}
      placeholder="Autre couleur : code #ff66cc"
      placeholderTextColor={C.mute}
      autoCapitalize="none"
      autoCorrect={false}
      style={s.input}
    />
  );
}

const s = themed(() => ({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  h1: { color: C.text, fontSize: 18, fontWeight: '800' },
  apply: { fontSize: 16, fontWeight: '800' },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  preview: { height: 190, borderRadius: 18, overflow: 'hidden', padding: 14, justifyContent: 'space-between', borderWidth: 1, borderColor: C.line },
  previewTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  previewMini: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, borderRadius: 12 },
  previewCover: { width: 40, height: 40, borderRadius: 6 },
  play: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16 },
  avatar: { borderRadius: 999, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  section: { color: C.text, fontSize: 18, fontWeight: '800' },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  swatch: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, padding: 3 },
  swatchIn: { flex: 1, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  input: { backgroundColor: C.card, color: C.text, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15 },
  btn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: C.cardHi, borderRadius: 22, paddingVertical: 12 },
  btnText: { color: C.text, fontWeight: '700' },
  label: { color: C.sub, fontSize: 13, marginTop: 4 },
  link: { color: C.sub, textAlign: 'center', textDecorationLine: 'underline' },
  cta: { borderRadius: 26, paddingVertical: 14, alignItems: 'center' },
  ctaText: { fontWeight: '800', fontSize: 16 },
}));
