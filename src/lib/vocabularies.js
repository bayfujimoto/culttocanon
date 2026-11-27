// ── Field vocabularies — single source of truth ──────────────────────────────
// An entry carries very little: a medium and whether it is public. The admin
// reads these to build its controls; the loader reads them to validate.
//
// To add a medium: add it to the array. Nothing else needs to change.

// What the entry is about. Optional — an entry may have none.
export const MEDIUM = [
  "film",
  "tv",
  "book",
  "game",
  "other",
];

// `draft` entries are saved to the repository but never shown on the public
// site. Older files may say `private` or `unlisted`; the loader reads both as
// `draft`.
export const VISIBILITY = [
  "draft",
  "public",
];

// ID prefix for new entries. Older entries keep the prefixes they were minted
// with (ESS, FRG, NOT, REV, FIC); ids never change once they exist.
export const ID_PREFIX = "ENT";
export const LEGACY_ID_PREFIXES = ["ESS", "FRG", "NOT", "REV", "FIC"];

// Convenience map for validators: every enum field by name.
export const ENUMS = {
  medium:     MEDIUM,
  visibility: VISIBILITY,
};
