import { STORAGE, CACHE_VERSION } from "../shared/constants";
import { dbAll, dbRestoreAll } from "../shared/db";
import { downloadTextFile } from "../shared/utils";
import { state } from "./state";

const MIRROR_PREFIX = "unfold_mirror_";

function mirrorKey(username: string): string {
  return MIRROR_PREFIX + username;
}

function localStorageAvailable(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage !== null;
  } catch {
    return false;
  }
}

// ─── Page-localStorage mirror (survives extension uninstall) ───────────────

export async function writePersistentMirror(username: string): Promise<boolean> {
  if (!state.settings.persistentStorage || !username || !localStorageAvailable()) return false;
  try {
    const data = await dbAll();
    if (!Object.keys(data).length) return false;
    localStorage.setItem(mirrorKey(username), JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function readPersistentMirror(username: string): Record<string, any> | null {
  if (!username || !localStorageAvailable()) return null;
  try {
    const raw = localStorage.getItem(mirrorKey(username));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearPersistentMirror(username: string): void {
  if (!username || !localStorageAvailable()) return;
  try {
    localStorage.removeItem(mirrorKey(username));
  } catch { /* ignore */ }
}

// ─── File backup (downloads folder — survives uninstall) ────────────────────

export async function downloadFullBackup(): Promise<boolean> {
  try {
    const data = await dbAll();
    const payload = {
      app: "unfold",
      version: CACHE_VERSION,
      exportedAt: new Date().toISOString(),
      data,
    };
    const filename = `unfold-backup-${new Date().toISOString().slice(0, 10)}.json`;
    downloadTextFile(filename, JSON.stringify(payload, null, 2));
    return true;
  } catch {
    return false;
  }
}

export async function restoreFromFile(file: File): Promise<{ ok: boolean; message: string }> {
  try {
    const text = await file.text();
    const payload = JSON.parse(text);
    if (payload?.app !== "unfold" || !payload?.data || typeof payload.data !== "object") {
      return { ok: false, message: "Not a valid Unfold backup file." };
    }
    await dbRestoreAll(payload.data);
    return { ok: true, message: `Restored ${Object.keys(payload.data).length} entries.` };
  } catch (err: any) {
    return { ok: false, message: err?.message || "Could not read backup file." };
  }
}

// ─── Toggle-driven auto-save ────────────────────────────────────────────────

export async function persistAfterAnalysis(username: string): Promise<void> {
  if (!state.settings.persistentStorage || !username) return;
  const mirrored = await writePersistentMirror(username);
  await downloadFullBackup();
  if (mirrored && state.open && state.modalRefs) {
    // toast handled by caller to avoid double-notify during analysis
  }
}
