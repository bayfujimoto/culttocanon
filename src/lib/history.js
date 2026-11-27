// ── Revision history ─────────────────────────────────────────────────────────
// Each entry that has been revised while public gets a sidecar history file:
//
//   src/content/history/<ID>.json
//   {
//     "id": "ENT-2026-007",
//     "versions": [
//       { "version": "1.0.0", "category": "initial", "revised": "2026-11-27",
//         "words": 120, "body": "…prior markdown…" }
//     ]
//   }
//
// `versions` is append-only, oldest first. Each entry is the body *as it was
// before* the revision that produced the next state. The current live text is
// always the .md file itself — it is never duplicated into history.
//
//   - `version`   the semver the body was at when this snapshot was taken
//   - `category`  the bump that produced that version: "patch" | "minor" |
//                 "major" | "initial"
//
// History is private by default. This module holds no data of its own — it is
// an in-memory cache that each site fills from a different place:
//
//   public  →  `virtual:public-history` (build/vite-plugin-public-history.js),
//              which contains only entries marked `history: public`
//   admin   →  /api/history?id=<ID>, behind the passkey session
//
// Snapshots are written by the admin's save flow (src/admin/lib/save.js).

const BY_ID = new Map();

/**
 * Shared word counter. Single implementation so the loader's `length` and a
 * version snapshot's `words` always agree.
 */
export function wordCount(text) {
  return String(text ?? "").split(/\s+/).filter(Boolean).length;
}

/** Repo-relative path for an entry's history sidecar. Keyed on id only. */
export function historyPathFor(id) {
  return `src/content/history/${id}.json`;
}

/**
 * Return the cached history for an id, or an empty shell when none is loaded.
 * Always shaped { id, versions: [] } so callers never branch on absence.
 */
export function getHistoryById(id) {
  return BY_ID.get(id) || { id, versions: [] };
}

/** True once a history (even an empty one) has been cached for this id. */
export function hasHistory(id) {
  return BY_ID.has(id);
}

/** Put a history object into the cache. */
export function setHistory(id, history) {
  BY_ID.set(id, normalizeHistory(id, history));
}

/** Drop an id from the cache (after its entry is deleted). */
export function dropHistory(id) {
  BY_ID.delete(id);
}

/**
 * Pure: return a new history object with `entry` appended (oldest first).
 * `entry` = { version, category, revised, words, body }. Does not mutate
 * `existing`.
 */
export function appendVersion(existing, entry) {
  const base = normalizeHistory(entry.id || existing?.id, existing);
  return {
    id: base.id,
    versions: [...base.versions, {
      version:  entry.version,
      category: entry.category,
      revised:  entry.revised,
      words:    entry.words,
      body:     entry.body,
    }],
  };
}

function normalizeHistory(id, obj) {
  return {
    id: obj?.id || id,
    versions: Array.isArray(obj?.versions) ? obj.versions : [],
  };
}
