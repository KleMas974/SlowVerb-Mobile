import { useEffect } from 'react';
import { AppState } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { Sheets } from '../ui/Sheets';
import { ImportToast } from '../ui/common';
import { C } from '../ui/theme';
import { getLibrary } from '../lib/library';
import { runPendingLinks } from '../ui/useImport';

// Links pasted away from home are fetched when the app opens / comes back.
const retryPending = () => runPendingLinks(getLibrary().pendingLinks ?? []);

export default function RootLayout() {
  useEffect(() => {
    retryPending();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && retryPending());
    return () => sub.remove();
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="pc" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="player" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
      </Stack>
      <Sheets />
      <ImportToast />
    </View>
  );
}
