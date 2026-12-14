// Her profile picture (or her initial), shown at the top of the main screens.
import { Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useLibrary } from '../lib/library';
import { themeImageUri } from './Background';
import { C } from './theme';

export function Avatar({ size = 36, onPress }: { size?: number; onPress?: () => void }) {
  const lib = useLibrary();
  const uri = themeImageUri(lib.profile?.avatar);
  const initial = (lib.profile?.name || 'S').trim()[0]?.toUpperCase() ?? 'S';
  const go = onPress ?? (() => router.navigate('/stats'));
  return (
    <Pressable onPress={go} hitSlop={6}>
      <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
        {uri ? (
          <Image source={{ uri }} style={{ width: size, height: size }} contentFit="cover" />
        ) : (
          <Text style={{ color: C.onAccent, fontWeight: '800', fontSize: size * 0.45 }}>{initial}</Text>
        )}
      </View>
    </Pressable>
  );
}
