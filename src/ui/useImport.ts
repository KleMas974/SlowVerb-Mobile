// Global "import songs" action with progress, usable from any screen.
import { useSyncExternalStore } from 'react';
import { pickAndImport } from '../lib/importer';

type ImportState = { busy: boolean; done: number; total: number; message: string | null };
let st: ImportState = { busy: false, done: 0, total: 0, message: null };
const subs = new Set<() => void>();
const set = (p: Partial<ImportState>) => {
  st = { ...st, ...p };
  subs.forEach((f) => f());
};

export async function runImport() {
  if (st.busy) return;
  set({ busy: true, done: 0, total: 0, message: null });
  try {
    const r = await pickAndImport((done, total) => set({ done, total }));
    const msg =
      r.added || r.failed.length
        ? `${r.added} titre${r.added > 1 ? 's' : ''} ajouté${r.added > 1 ? 's' : ''}` + (r.failed.length ? ` · ${r.failed.length} illisible${r.failed.length > 1 ? 's' : ''}` : '')
        : null;
    set({ busy: false, message: msg });
  } catch (e) {
    set({ busy: false, message: `Import impossible : ${String(e)}` });
  }
  if (st.message) setTimeout(() => set({ message: null }), 3500);
}

export function useImportState() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => {
        subs.delete(cb);
      };
    },
    () => st,
  );
}

/** Add music from a pasted link (shares the same busy flag / toast as file import). */
export async function runLinkImport(url: string) {
  if (st.busy) return;
  set({ busy: true, done: 0, total: 1, message: null });
  try {
    const { addFromLink } = await import('../lib/links');
    const r = await addFromLink(url);
    set({ busy: false, message: `Ajouté : ${r.title}` });
  } catch (e) {
    set({ busy: false, message: e instanceof Error ? e.message : String(e) });
  }
  setTimeout(() => set({ message: null }), 5000);
}

export const looksLikeLink = (s: string) => /^(https?:\/\/|www\.)\S+$/i.test(s.trim()) || /^[\w-]+(\.[\w-]+)+\/\S*$/.test(s.trim());
