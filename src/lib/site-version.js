// ── Site version ─────────────────────────────────────────────────────────────
// The number in the topbar reads `era.count`.
//
//   era    set by hand in src/content/site.json (or `:era <n>` in the admin).
//          It marks a change in what the site is.
//   count  the number of public entries written since the era began.
//
// Era 2 began on 2026-11-27 with a count of zero, so the site read v2.0 that
// day and moves to v2.1 with the first public entry.

import site from "../content/site.json" with { type: "json" };

export function getSite() {
  return { era: Number(site.era) || 1, since: String(site.since || "") };
}

/**
 * @param {Array} posts   entries (any visibility; only public ones count)
 * @param {Object} [cfg]  { era, since } — defaults to site.json
 */
export function siteVersion(posts, cfg = getSite()) {
  const count = (posts || []).filter(p =>
    p.visibility === "public" && isoDate(p.created) >= cfg.since
  ).length;
  return `${cfg.era}.${count}`;
}

function isoDate(d) {
  if (d instanceof Date && !Number.isNaN(+d)) return d.toISOString().slice(0, 10);
  if (typeof d === "string") return d.slice(0, 10);
  return "";
}
