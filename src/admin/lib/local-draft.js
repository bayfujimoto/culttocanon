// ── Local drafts ─────────────────────────────────────────────────────────────
// Whatever is being written is kept in this browser's localStorage as it is
// typed, so closing the tab or reloading loses nothing. A local draft is only
// a safety net: an entry reaches the repository (and other devices) when it is
// saved.
//
// A working draft is plain JSON:
//   { id, title, body, medium, visibility, history, subjects, links, series,
//     epigraph, slug, created: "YYYY-MM-DD", major: boolean }

const PREFIX = "ctc:draft:";

export function loadLocal(id) {
  try {
    const raw = localStorage.getItem(PREFIX + id);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function saveLocal(draft) {
  try { localStorage.setItem(PREFIX + draft.id, JSON.stringify(draft)); } catch { /* full or blocked */ }
}

export function clearLocal(id) {
  try { localStorage.removeItem(PREFIX + id); } catch { /* blocked */ }
}

/** Every local draft in this browser. */
export function allLocal() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(PREFIX)) continue;
      try {
        const d = JSON.parse(localStorage.getItem(key));
        if (d && d.id) out.push(d);
      } catch { /* skip a corrupt one */ }
    }
  } catch { /* blocked */ }
  return out;
}
