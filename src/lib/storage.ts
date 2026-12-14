// Persists the library as one JSON document.
// Native: <app documents>/library.json. Web (dev preview): localStorage.
import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';

const KEY = 'slowverb-library-v1';

export function loadJSON<T>(): T | null {
  try {
    if (Platform.OS === 'web') {
      const raw = globalThis.localStorage?.getItem(KEY);
      return raw ? (JSON.parse(raw) as T) : null;
    }
    const f = new File(Paths.document, 'library.json');
    if (!f.exists) return null;
    return JSON.parse(f.textSync()) as T;
  } catch (e) {
    console.warn('loadJSON', e);
    return null;
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
let pending: unknown = null;

export function saveJSON(data: unknown) {
  pending = data;
  if (timer) return;
  timer = setTimeout(flush, 400);
}

function flush() {
  timer = null;
  const data = pending;
  try {
    const raw = JSON.stringify(data);
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(KEY, raw);
      return;
    }
    // Write to a temp file then swap, so a crash mid-write can't corrupt the library.
    const tmp = new File(Paths.document, 'library.tmp.json');
    if (tmp.exists) tmp.delete();
    tmp.create();
    tmp.writeSync(raw);
    tmp.moveSync(new File(Paths.document, 'library.json'), { overwrite: true });
  } catch (e) {
    console.warn('saveJSON', e);
  }
}
