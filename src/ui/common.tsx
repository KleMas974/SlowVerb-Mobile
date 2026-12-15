// Small shared building blocks for the screens.
import { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View, GestureResponderEvent } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { C, themed } from './theme';
import { FadeIn, PressableScale } from './motion';
import { runImport, useImportState } from './useImport';

// Room for the floating mini player + tab bar.
export const BOTTOM_SPACE = 170;

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** Every typed word appears somewhere in `text` (accents and case ignored). */
export function matches(q: string, text: string) {
  const words = fold(q.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const t = fold(text);
  return words.every((w) => t.includes(w));
}

/** Small search field that filters as she types. */
export function FilterBar({ value, onChange, placeholder }: { value: string; onChange: (s: string) => void; placeholder: string }) {
  return (
    <View style={s.filter}>
      <Ionicons name="search" size={17} color={C.sub} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={C.sub}
        style={s.filterInput}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
      />
      {!!value && (
        <Pressable onPress={() => onChange('')} hitSlop={10}>
          <Ionicons name="close-circle" size={18} color={C.sub} />
        </Pressable>
      )}
    </View>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionText}>{children}</Text>
      {right}
    </View>
  );
}

export function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <PressableScale scaleTo={0.92} onPress={onPress} style={[s.chip, on && { backgroundColor: C.accent, borderColor: C.accent }]}>
      <Text style={[s.chipText, on && { color: C.onAccent }]}>{label}</Text>
    </PressableScale>
  );
}

export function IconButton({ icon, onPress, size = 24, color = C.text }: { icon: keyof typeof Ionicons.glyphMap; onPress: (e: GestureResponderEvent) => void; size?: number; color?: string }) {
  return (
    <PressableScale hitSlop={10} scaleTo={0.8} onPress={onPress}>
      <Ionicons name={icon} size={size} color={color} />
    </PressableScale>
  );
}

export function ImportButton({ compact }: { compact?: boolean }) {
  const st = useImportState();
  if (compact) return st.busy ? <ActivityIndicator color={C.text} /> : <IconButton icon="add" size={28} onPress={runImport} />;
  return (
    <PressableScale style={s.cta} onPress={runImport} disabled={st.busy}>
      {st.busy ? <ActivityIndicator color={C.onAccent} /> : <Ionicons name="add" size={20} color={C.onAccent} />}
      <Text style={s.ctaText}>{st.busy ? `Import… ${st.done}/${st.total || '?'}` : 'Importer des musiques'}</Text>
    </PressableScale>
  );
}

/** Toast shown after an import finishes. */
export function ImportToast() {
  const st = useImportState();
  if (!st.message && !st.busy) return null;
  return (
    <FadeIn from={-12} style={s.toast}>
    <View pointerEvents="none">
      <Text style={s.toastText} numberOfLines={3}>{st.busy
          ? st.label
            ? st.total > 1
              ? `${st.done}/${st.total} · ${st.label}`
              : st.label
            : `Import en cours… ${st.done}/${st.total || '?'}`
          : st.message}</Text>
    </View>
    </FadeIn>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; action?: ReactNode }) {
  return (
    <FadeIn style={s.empty}>
      <Ionicons name={icon} size={48} color={C.mute} />
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptyText}>{text}</Text>
      {action}
    </FadeIn>
  );
}

const s = themed(() => ({
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26, marginBottom: 12 },
  sectionText: { color: C.text, fontSize: 21, fontWeight: '800' },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: C.line, backgroundColor: C.card },
  chipText: { color: C.text, fontSize: 13, fontWeight: '600' },
  cta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.accent, borderRadius: 24, paddingVertical: 13, paddingHorizontal: 22, alignSelf: 'center' },
  ctaText: { color: C.onAccent, fontWeight: '800', fontSize: 15 },
  // Solid (not see-through) so the text under it never shows through and looks mixed up.
  toast: { position: 'absolute', top: 60, alignSelf: 'center', maxWidth: '90%', backgroundColor: C.sheet, shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 10, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, borderWidth: 1, borderColor: C.line },
  toastText: { color: C.text, fontWeight: '600', textAlign: 'center' },
  empty: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24, gap: 10 },
  emptyTitle: { color: C.text, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: C.sub, textAlign: 'center', marginBottom: 12, lineHeight: 20 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.cardHi, borderRadius: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: C.line },
  filterInput: { flex: 1, paddingVertical: 9, fontSize: 15, color: C.text },
}));
