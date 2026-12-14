// Behind every screen: the theme color, or her own photo (darkened / blurred so text stays readable).
import { Platform, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Directory, File, Paths } from 'expo-file-system';
import type { ReactNode } from 'react';
import { getLibrary, ThemeSettings, useLibrary } from '../lib/library';
import { C, DEFAULT_THEME } from './theme';

export const themeDir = () => new Directory(Paths.document, 'theme');

/** Stored name → displayable URI (native: file in <documents>/theme ; web: data URL as is). */
export function themeImageUri(name?: string) {
  if (!name) return undefined;
  if (Platform.OS === 'web' || /^(data:|https?:|file:|blob:)/.test(name)) return name;
  return new File(themeDir(), name).uri;
}

/** Copy a picked image into the app (the picker's copy is temporary). */
export function keepImage(uri: string, prefix: string): string {
  if (Platform.OS === 'web') return uri;
  const d = themeDir();
  if (!d.exists) d.create({ intermediates: true });
  const ext = uri.match(/\.(png|jpe?g|heic|webp)$/i)?.[1]?.toLowerCase() ?? 'jpg';
  const name = `${prefix}-${Date.now()}.${ext}`;
  new File(uri).copySync(new File(d, name));
  return name;
}

export function removeImage(name?: string) {
  if (!name || Platform.OS === 'web') return;
  try {
    const f = new File(themeDir(), name);
    if (f.exists) f.delete();
  } catch {}
}

export function AppBackground({ theme }: { theme?: ThemeSettings }) {
  const th = { ...DEFAULT_THEME, ...(theme ?? {}) };
  const uri = themeImageUri(th.image);
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: C.bg }]} pointerEvents="none">
      {uri && (
        <>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={th.blur} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${th.dim})` }]} />
        </>
      )}
    </View>
  );
}

/** Wraps each screen: it paints its own background, so screens kept open behind it never show through. */
export function SceneBackground({ children }: { children: ReactNode }) {
  const lib = useLibrary();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <AppBackground theme={lib.theme ?? getLibrary().theme} />
      {children}
    </View>
  );
}
