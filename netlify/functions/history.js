// ── Netlify Function: /api/history (production) ──────────────────────────────
// Returns one entry's version history to the admin. History files live in the
// repository under src/content/history/ but are not built into the public
// site, so the admin asks for them here, one entry at a time.
//
//   GET /api/history?id=ENT-2026-007
//   → { ok: true, history: { id, versions: [...] } | null }
//
// Access: gated by the same passkey session cookie as /admin and
// /api/commit-all. Uses the same GITHUB_* environment variables as commit-all.

import { readCookie, verifySession } from "../lib/session.js";

const ID_RE = /^[A-Z]{3}-\d{4}-\d{3}$/;

export async function handler(event) {
  if (event.httpMethod !== "GET") {
    return resp(405, { ok: false, error: "Method not allowed" });
  }

  const session = await verifySession(
    readCookie(event.headers?.cookie || event.headers?.Cookie)
  );
  if (!session) {
    return resp(401, { ok: false, error: "unauthorized" });
  }

  const id = event.queryStringParameters?.id || "";
  if (!ID_RE.test(id)) {
    return resp(400, { ok: false, error: "Bad or missing id" });
  }

  const token  = process.env.GITHUB_TOKEN;
  const owner  = process.env.GITHUB_OWNER;
  const repo   = process.env.GITHUB_REPO;
  const branch = process.env.GITHUB_BRANCH || "main";
  if (!token || !owner || !repo) {
    return resp(500, { ok: false, error: "GitHub environment not configured" });
  }

  try {
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/src/content/history/${id}.json?ref=${encodeURIComponent(branch)}`;
    const res = await fetch(url, {
      headers: {
        Authorization:          `Bearer ${token}`,
        Accept:                 "application/vnd.github.raw+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (res.status === 404) return resp(200, { ok: true, history: null });
    if (!res.ok) throw new Error(`Get history: ${res.status}`);
    const history = JSON.parse(await res.text());
    return resp(200, { ok: true, history });
  } catch (e) {
    return resp(500, { ok: false, error: e.message });
  }
}

function resp(status, body) {
  return {
    statusCode: status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    body: JSON.stringify(body),
  };
}
