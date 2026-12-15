// Global "import songs" action with progress, usable from any screen.
import { useSyncExternalStore } from 'react';
import { pickAndImport } from '../lib/importer';

type ImportState = { busy: boolean; done: number; total: number; message: string | null; label: string | null };
let st: ImportState = { busy: false, done: 0, total: 0, message: null, label: null };
const subs = new Set<() => void>();
const set = (p: Partial<ImportState>) => {
  st = { ...st, ...p };
  subs.forEach((f) => f());
};

export async function runImport() {
  if (st.busy) return;
  set({ busy: true, done: 0, total: 0, message: null, label: null });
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
  set({ busy: true, done: 0, total: 1, message: null, label: 'Ajout depuis le lien…' });
  try {
    const { addFromLink } = await import('../lib/links');
    const r = await addFromLink(url, (done, total, label) => set({ done, total, label }));
    set({
      busy: false,
      label: null,
      message: r.queued
        ? 'PC introuvable : le lien est gardé, il sera téléchargé dès que tu seras sur le Wi-Fi avec le PC allumé'
        : `Ajouté : ${r.title}`,
    });
  } catch (e) {
    set({ busy: false, label: null, message: e instanceof Error ? e.message : String(e) });
  }
  setTimeout(() => set({ message: null }), 6000);
}

/** Fetch the links that were waiting for the PC (called at start / when the app comes back). */
export async function runPendingLinks(pending: string[]) {
  if (st.busy || !pending.length) return;
  const { retryPendingLinks } = await import('../lib/links');
  set({ busy: true, done: 0, total: 0, message: null, label: 'Liens en attente…' });
  let n = 0;
  try {
    n = await retryPendingLinks(pending, (done, total, label) => set({ done, total, label }));
  } catch {}
  set({ busy: false, label: null, message: n ? `${n} titre${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} depuis tes liens en attente` : null });
  if (n) setTimeout(() => set({ message: null }), 5000);
}

/** Copy streamed songs (from the PC) onto the phone so they play offline. */
export async function runPhoneDownload(ids: string[]) {
  if (st.busy) return;
  set({ busy: true, done: 0, total: ids.length, message: null, label: 'Téléchargement sur l’iPhone…' });
  try {
    const { downloadToPhone } = await import('../lib/pc');
    const n = await downloadToPhone(ids, (done, total, label) => set({ done, total, label }));
    set({ busy: false, label: null, message: n ? `${n} titre${n > 1 ? 's' : ''} disponible${n > 1 ? 's' : ''} hors ligne` : 'Rien à télécharger' });
  } catch (e) {
    set({ busy: false, label: null, message: e instanceof Error ? e.message : String(e) });
  }
  setTimeout(() => set({ message: null }), 4000);
}

export const looksLikeLink = (s: string) => /^(https?:\/\/|www\.)\S+$/i.test(s.trim()) || /^[\w-]+(\.[\w-]+)+\/\S*$/.test(s.trim());

/** Show a short message in the toast (when nothing else is running). */
export function toast(message: string, ms = 4500) {
  if (st.busy) return;
  set({ message });
  setTimeout(() => {
    if (st.message === message) set({ message: null });
  }, ms);
}

/** Send songs / a playlist to the other phone through the PC. */
export async function runSend(to: { id: string; name: string; lastSeen: number }, trackIds: string[], playlist?: string, note?: string) {
  if (st.busy) return;
  set({ busy: true, done: 0, total: trackIds.length, message: null, label: `Envoi à ${to.name}…` });
  try {
    const { sendToPhone } = await import('../lib/sync');
    const r = await sendToPhone(to, trackIds, playlist, (done, total, label) => set({ done, total, label: `Copie sur le PC : ${label}` }), note);
    set({
      busy: false,
      label: null,
      message: `Envoyé à ${to.name} : ${r.sent} son${r.sent > 1 ? 's' : ''}` + (r.skipped ? ` · ${r.skipped} non envoyable${r.skipped > 1 ? 's' : ''}` : ''),
    });
  } catch (e) {
    set({ busy: false, label: null, message: e instanceof Error ? e.message : String(e) });
  }
  setTimeout(() => set({ message: null }), 5000);
}
