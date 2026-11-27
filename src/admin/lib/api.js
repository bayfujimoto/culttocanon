// ── Admin API client ─────────────────────────────────────────────────────────
// Thin fetch wrappers around the admin's two endpoints:
//
//   POST /api/commit-all        writes a set of files as one commit
//   GET  /api/history?id=<ID>   one entry's (private) version history
//
// Both are served by the Vite dev plugin in development (reading and writing
// the working tree directly) and by Netlify Functions in production (through
// the GitHub API, behind the passkey session).

export async function commitAll(payload) {
  const res = await fetch("/api/commit-all", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return res.json();
}

/** Resolves to { id, versions } or null when the entry has no history yet. */
export async function fetchHistory(id) {
  const res  = await fetch(`/api/history?id=${encodeURIComponent(id)}`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || `history: ${res.status}`);
  return data.history;
}
