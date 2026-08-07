import { STORAGE } from "../shared/constants";
import { dbAll, dbSet } from "../shared/db";
import { state } from "./state";
import { writePersistentMirror } from "./persistence";

const MIGRATION_FLAG = "unfold_migration_v3";

export async function runOneTimeMigration(username: string | undefined): Promise<void> {
  if (!username) return;
  try {
    if (localStorage.getItem(MIGRATION_FLAG) === "1") return;
  } catch {
    return;
  }

  // One-time pass over legacy IndexedDB data: ensure every cached analysis
  // carries the shape current code expects, and every history entry is an array.
  const all = await dbAll();
  let changed = false;

  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith("analysis_") && value && typeof value === "object") {
      if (!Array.isArray(value.followers)) value.followers = [];
      if (!Array.isArray(value.followings)) value.followings = [];
      if (!value.analyzedAt) value.analyzedAt = new Date().toISOString();
      if (!value.version) value.version = 2;
      if (!value.account) value.account = { username: key.slice("analysis_".length) };
      changed = true;
      await dbSet(key, value);
    } else if (key.startsWith("history_") && Array.isArray(value)) {
      // A diff computed against a truncated baseline (interrupted/resumed scan)
      // produces a huge one-sided change set that dwarfs the entry's own counts.
      // Reset any such bogus diff to "no changes" — real scans never show >50%
      // of followers/following changing in a single run.
      let dirty = false;
      for (const entry of value) {
        const counts = entry?.counts;
        const diff = entry?.diff;
        if (!counts || !diff) continue;
        const fCount = counts.followers || 0;
        const gCount = counts.followings || 0;
        const fChanged = (diff.gainedFollowers?.length || 0) + (diff.lostFollowers?.length || 0);
        const gChanged = (diff.gainedFollowing?.length || 0) + (diff.lostFollowing?.length || 0);
        if ((fChanged > fCount * 0.5 && fCount > 10) || (gChanged > gCount * 0.5 && gCount > 10)) {
          entry.diff = { gainedFollowers: [], lostFollowers: [], gainedFollowing: [], lostFollowing: [] };
          dirty = true;
        }
      }
      if (dirty) {
        changed = true;
        await dbSet(key, value);
      }
    } else if (key.startsWith("history_") && !Array.isArray(value)) {
      await dbSet(key, []);
      changed = true;
    }
  }

  // Seed the persistent mirror from existing data once.
  if (state.settings.persistentStorage) {
    await writePersistentMirror(username);
  }

  try {
    localStorage.setItem(MIGRATION_FLAG, "1");
  } catch { /* ignore */ }
}
