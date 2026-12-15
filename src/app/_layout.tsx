import { useEffect, useState } from 'react';
import { pruneRemembered, repairNames } from '../lib/repair';
import { getPlayerQueue } from '../audio/player';
import { AppState, View } from 'react-native';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StreamHost } from '../audio/StreamHost';
import { Overlays } from '../ui/Overlays';
import { AppBackground, SceneBackground } from '../ui/Background';
import { applyTheme, C, themeVersion } from '../ui/theme';
import { getLibrary, useLibrary } from '../lib/library';
import { runPendingLinks, toast } from '../ui/useImport';
import { checkInbox, onNote, startAutoBackup } from '../lib/sync';
import { startJamLoop, startSharedSync, syncShared } from '../lib/together';
import { openNote } from '../ui/Sheets';

// Links pasted away from home are fetched when the app opens / comes back.
const retryPending = () => runPendingLinks(getLibrary().pendingLinks ?? []);
// Songs / playlists the other phone sent through the PC.
const inbox = () =>
  checkInbox()
    .then((m) => m && toast(m, 7000))
    .then(() => syncShared())
    .then((m) => m && toast(m, 7000))
    .catch(() => {});
onNote(openNote);

export default function RootLayout() {
  const lib = useLibrary();
  // A new theme rebuilds every screen with the new colors.
  applyTheme(lib.theme);
  const version = themeVersion();
  const [first] = useState(version);
  // Screens are see-through so her background (color or photo) shows behind them.
  const navTheme = {
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      background: 'transparent',
      card: C.bg,
      primary: C.accent,
    },
  };

  useEffect(() => {
    repairNames();
    pruneRemembered(getPlayerQueue());
    retryPending();
    inbox();
    const stopBackup = startAutoBackup();
    const stopShared = startSharedSync();
    const stopJam = startJamLoop();
    const poll = setInterval(inbox, 60_000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && (retryPending(), inbox()));
    return () => (sub.remove(), stopBackup(), stopShared(), stopJam(), clearInterval(poll));
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="light" />
      <AppBackground theme={lib.theme} />
      <ThemeProvider value={navTheme}>
        <Stack
          key={version === first ? 'app' : `app-${version}`}
          // The player draws its own background: it slides over the app, which stays visible behind it.
          screenLayout={({ children, route }) => (route.name === 'player' ? children : <SceneBackground>{children}</SceneBackground>)}
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: 'transparent' },
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="pc"
            options={{
              presentation: 'modal',
              animation: 'slide_from_bottom',
              contentStyle: { backgroundColor: C.bg },
            }}
          />
          <Stack.Screen
            name="theme"
            options={{
              presentation: 'modal',
              animation: 'slide_from_bottom',
              contentStyle: { backgroundColor: C.bg },
            }}
          />
          <Stack.Screen
            name="lyrics"
            options={{
              presentation: 'modal',
              animation: 'slide_from_bottom',
            }}
          />
          <Stack.Screen
            name="player"
            options={{
              // Its own animation: the sheet slides up while the cover grows out of the mini-player.
              presentation: 'transparentModal',
              animation: 'none',
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
        </Stack>
      </ThemeProvider>
      <StreamHost />
      <Overlays />
    </View>
  );
}
