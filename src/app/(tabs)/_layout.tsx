import { useRef } from 'react';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { MiniPlayer } from '../../ui/MiniPlayer';
import { C } from '../../ui/theme';

const TABS: { name: string; label: string; icon: keyof typeof Ionicons.glyphMap; iconOn: keyof typeof Ionicons.glyphMap }[] = [
  { name: 'index', label: 'Accueil', icon: 'home-outline', iconOn: 'home' },
  { name: 'search', label: 'Rechercher', icon: 'search-outline', iconOn: 'search' },
  { name: 'library', label: 'Bibliothèque', icon: 'library-outline', iconOn: 'library' },
  { name: 'stats', label: 'Stats', icon: 'stats-chart-outline', iconOn: 'stats-chart' },
];

function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index]?.name;
  // Hidden screens (playlist / album / artist) keep the tab they were opened from highlighted.
  const lastTab = useRef('index');
  if (TABS.some((t) => t.name === current)) lastTab.current = current;
  const activeName = lastTab.current;
  return (
    <LinearGradient colors={['rgba(11,11,16,0)', 'rgba(11,11,16,0.92)', C.bg]} locations={[0, 0.25, 0.5]} style={s.wrap}>
      <MiniPlayer />
      <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {TABS.map((t) => {
          const on = activeName === t.name;
          return (
            <Pressable
              key={t.name}
              style={s.tab}
              onPress={() => {
                const r = state.routes.find((x) => x.name === t.name);
                if (r) navigateToTab(r.key);
              }}
            >
              <Ionicons name={on ? t.iconOn : t.icon} size={24} color={on ? C.text : C.mute} />
              <Text style={[s.label, { color: on ? C.text : C.mute }]}>{t.label}</Text>
            </Pressable>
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
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.bg } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="library" />
      <Tabs.Screen name="stats" />
      <Tabs.Screen name="collection/[id]" options={{ href: null }} />
    </Tabs>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 24 },
  bar: { flexDirection: 'row', paddingTop: 6 },
  tab: { flex: 1, alignItems: 'center', gap: 3 },
  label: { fontSize: 10, fontWeight: '600' },
});
