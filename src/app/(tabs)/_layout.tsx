import { useRef } from 'react';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { MiniPlayer } from '../../ui/MiniPlayer';
import { JamBar } from '../../ui/Together';
import { SceneBackground } from '../../ui/Background';
import { Pop, PressableScale } from '../../ui/motion';
import { C, themed, withAlpha } from '../../ui/theme';

const TABS: { name: string; label: string; icon: keyof typeof Ionicons.glyphMap; iconOn: keyof typeof Ionicons.glyphMap }[] = [
  { name: 'index', label: 'Accueil', icon: 'home-outline', iconOn: 'home' },
  { name: 'search', label: 'Recherche', icon: 'search-outline', iconOn: 'search' },
  { name: 'library', label: 'Bibliothèque', icon: 'albums-outline', iconOn: 'albums' },
  { name: 'stats', label: 'Profil', icon: 'person-circle-outline', iconOn: 'person-circle' },
];

function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index]?.name;
  // Hidden screens (playlist / album / artist) keep the tab they were opened from highlighted.
  const lastTab = useRef('index');
  if (TABS.some((t) => t.name === current)) lastTab.current = current;
  const activeName = lastTab.current;
  return (
    <LinearGradient colors={[withAlpha(C.bg, 0), withAlpha(C.bg, 0.9), C.bg]} locations={[0, 0.3, 0.55]} style={s.wrap}>
      <JamBar />
      <MiniPlayer />
      <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {TABS.map((t) => {
          const on = activeName === t.name;
          return (
            <PressableScale
              scaleTo={0.85}
              key={t.name}
              style={s.tab}
              onPress={() => {
                const r = state.routes.find((x) => x.name === t.name);
                if (r) navigateToTab(r.key);
              }}
            >
              <Pop trigger={on}>
                <Ionicons name={on ? t.iconOn : t.icon} size={25} color={on ? C.accent : C.sub} />
              </Pop>
              <Text style={[s.label, { color: on ? C.accent : C.sub }]}>{t.label}</Text>
            </PressableScale>
          );
        })}
      </View>
    </LinearGradient>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(p) => <TabBar {...p} />}
      backBehavior="history"
      screenLayout={({ children }) => <SceneBackground>{children}</SceneBackground>} screenOptions={{ headerShown: false, animation: 'shift', sceneStyle: { backgroundColor: 'transparent' } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="library" />
      <Tabs.Screen name="stats" />
      <Tabs.Screen name="collection/[id]" options={{ href: null }} />
    </Tabs>
  );
}

const s = themed(() => ({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 28 },
  bar: { flexDirection: 'row', paddingTop: 6 },
  tab: { flex: 1, alignItems: 'center', gap: 3 },
  label: { fontSize: 11, fontWeight: '700' },
}));
