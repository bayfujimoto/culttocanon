// ── Entry ID generation and parsing ──────────────────────────────────────────
// IDs follow the form:   <PREFIX>-YYYY-NNN
//   <PREFIX> — ENT for every new entry. Entries from the first version of the
//              site keep the prefix they were minted with (ESS, FRG, …).
//   YYYY     — four-digit year the ID was minted
//   NNN      — zero-padded sequence number within that year, starting at 001
//
// The sequence is per-year and shared across all prefixes, so an old FRG-2026-006
// and a new ENT-2026-007 sit on one numbering line. Once an entry exists its ID
// is frozen.

import { ID_PREFIX, LEGACY_ID_PREFIXES } from "./vocabularies.js";

const PREFIXES = [ID_PREFIX, ...LEGACY_ID_PREFIXES];
const ID_RE = new RegExp(`^(${PREFIXES.join("|")})-(\\d{4})-(\\d{3})$`);

export function isPostId(s) {
  return typeof s === "string" && ID_RE.test(s);
}

export function parseId(s) {
  const m = ID_RE.exec(s);
  if (!m) return null;
  return { prefix: m[1], year: Number(m[2]), n: Number(m[3]) };
}

export function formatId(year, n) {
  return `${ID_PREFIX}-${String(year).padStart(4, "0")}-${String(n).padStart(3, "0")}`;
}

/**
 * Given the current year and a list of existing IDs, return the next ID for
 * that year: one past the highest sequence number in use, so a deleted entry's
 * number is never handed out again.
 */
export function nextId(year, existingIds) {
  const used = existingIds
    .map(parseId)
    .filter(p => p && p.year === year)
    .map(p => p.n);
  const n = used.length ? Math.max(...used) + 1 : 1;
  return formatId(year, n);
}
