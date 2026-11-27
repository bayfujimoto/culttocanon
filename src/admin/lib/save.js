// ── Saving ───────────────────────────────────────────────────────────────────
// One action writes an entry to the repository. Everything the old admin asked
// the author to decide at this point is decided here instead:
//
//   id, slug     minted on the first save, then frozen
//   version      1.0.0 on the first save. After that it moves only when the
//                text of a PUBLIC entry changes:
//                  under a tenth of the words changed → patch (1.0.0 → 1.0.1)
//                  more than that                     → minor (1.0.1 → 1.1.0)
//                  "major revision" ticked by hand    → major (1.1.0 → 2.0.0)
//   history      when the version moves, the previous text is appended to the
//                entry's history file as a snapshot
//   same day     a second edit on the day of the last one does not move the
//                version or add a snapshot — typo fixes fold into the day
//   drafts       are not versioned at all
//
// `planSave` is pure (no network, no clock unless asked) so the rules above
// can be tested; `saveEntry` wraps it with the commit.

import { commitAll, fetchHistory } from "./api.js";
import { serializePost, filePathFor, folderNameFor } from "./serializer.js";
import {
  getHistoryById, hasHistory, setHistory, dropHistory,
  appendVersion, historyPathFor, wordCount,
} from "../../lib/history.js";
import { bumpVersion, bumpCategoryBetween, autoBump } from "./version.js";
import { getQueueAsFiles, clearQueue } from "./image-queue.js";
import { extractParatext } from "../../markdown/paratext.js";
import { slugify } from "../../lib/slug.js";

// ── Dates ────────────────────────────────────────────────────────────────────
// Dates are stored date-only. "Today" is the author's local day.
export function todayISO(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function dateFromISO(s) {
  if (!s) return null;
  const d = new Date(String(s).slice(0, 10) + "T00:00:00Z");
  return Number.isNaN(+d) ? null : d;
}

export function isoOf(d) {
  if (d instanceof Date && !Number.isNaN(+d)) return d.toISOString().slice(0, 10);
  if (typeof d === "string" && d) return d.slice(0, 10);
  return "";
}

// ── Working drafts ───────────────────────────────────────────────────────────
/** A blank working draft for a new entry. */
export function blankDraft(id, today = todayISO()) {
  return {
    id, title: "", body: "", medium: null, visibility: "draft", history: null,
    subjects: [], links: [], series: null, epigraph: null, slug: "",
    created: today, major: false,
  };
}

/** The working draft that corresponds exactly to a saved post. */
export function draftFromPost(post) {
  return {
    id:         post.id,
    title:      post.title || "",
    body:       post.body || "",
    medium:     post.medium || null,
    visibility: post.visibility === "public" ? "public" : "draft",
    history:    post.history === "public" ? "public" : null,
    subjects:   (post.subjects || []).slice(),
    links:      (post.links || []).slice(),
    series:     post.series || null,
    epigraph:   post.epigraph || null,
    slug:       post.slug || "",
    created:    isoOf(post.created),
    major:      false,
  };
}

/** True when the working draft differs from what is saved. */
export function isDirty(draft, saved) {
  if (!saved) return !!(draft.title.trim() || draft.body.trim());
  const norm = (d) => JSON.stringify({ ...d, body: d.body.trim(), title: d.title.trim(), major: false });
  return norm(draft) !== norm(draftFromPost(saved));
}

/** A slug not already in use: "the-thing", then "the-thing-2", … */
export function uniqueSlug(base, taken) {
  if (!base) return "";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) {
    if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
  }
}

// ── The plan ─────────────────────────────────────────────────────────────────
/**
 * Work out what saving `draft` over `saved` means.
 *
 * @param {Object} draft            the working draft
 * @param {Object|null} saved       the post as it is in the repository (null = new)
 * @param {Object} opts
 * @param {Object} [opts.history]   the entry's history { id, versions } (existing entries)
 * @param {string} [opts.today]     YYYY-MM-DD
 * @param {string[]} [opts.takenSlugs]
 * @returns {{ error: string } | {
 *   data: Object, files: Array, label: string, message: string,
 *   history: Object|null, versionMoved: boolean }}
 */
export function planSave(draft, saved, opts = {}) {
  const today = opts.today || todayISO();
  const title = (draft.title || "").trim();
  const body  = (draft.body  || "").replace(/\s+$/, "");
  if (!title) return { error: "add a title first" };

  const isPublic = draft.visibility === "public";
  let slug, version, revised, published, label;
  let nextHistory = null;
  let versionMoved = false;

  if (!saved) {
    slug = draft.slug || uniqueSlug(slugify(title), opts.takenSlugs || []);
    if (!slug) return { error: "the title needs a letter or a number" };
    version   = "1.0.0";
    revised   = null;
    published = isPublic ? today : null;
    label     = isPublic ? "initial" : "draft";
  } else {
    slug      = saved.slug;
    version   = saved.version || "1.0.0";
    revised   = isoOf(saved.revised)   || null;
    published = isoOf(saved.published) || null;

    const wasPublic   = saved.visibility === "public";
    const bodyChanged = (saved.body || "").trim() !== body.trim();
    if (isPublic && !wasPublic && !published) published = today;

    if (wasPublic && isPublic && bodyChanged) {
      const lastStamp = revised || published || isoOf(saved.created);
      if (lastStamp === today && !draft.major) {
        label = "same day";
      } else {
        const category = draft.major ? "major" : autoBump(saved.body || "", body);
        const history  = opts.history || { id: saved.id, versions: [] };
        // The category that produced the version being superseded.
        let priorCategory = "initial";
        if (history.versions.length > 0) {
          const last = history.versions[history.versions.length - 1].version;
          try { priorCategory = bumpCategoryBetween(last, version); }
          catch { priorCategory = "patch"; }
        }
        nextHistory = appendVersion(history, {
          id:       saved.id,
          version,
          category: priorCategory,
          revised:  lastStamp,
          words:    wordCount(saved.body),
          body:     saved.body,
        });
        version      = bumpVersion(version, category);
        revised      = today;
        label        = category;
        versionMoved = true;
      }
    } else if (!wasPublic && isPublic) label = "published";
    else if (wasPublic && !isPublic)   label = "unpublished";
    else if (bodyChanged)              label = "draft";
    else                               label = "details";
  }

  const data = {
    id:         draft.id,
    version,
    slug,
    title,
    created:    dateFromISO(draft.created) || dateFromISO(today),
    revised:    dateFromISO(revised),
    published:  dateFromISO(published),
    medium:     draft.medium || null,
    visibility: isPublic ? "public" : "draft",
    history:    draft.history === "public" ? "public" : null,
    subjects:   (draft.subjects || []).filter(Boolean),
    links:      (draft.links || []).filter(Boolean),
    series:     draft.series || null,
    epigraph:   draft.epigraph || null,
    body,
  };

  const files = [{ filePath: filePathFor(data), content: serializePost(data) }];
  if (nextHistory) {
    files.push({
      filePath: historyPathFor(data.id),
      content:  JSON.stringify(nextHistory, null, 2) + "\n",
    });
  }

  return {
    data, files, label, versionMoved,
    history: nextHistory,
    message: `${data.id} v${version} [${label}]`,
  };
}

/** The loader-shaped Post for just-saved `data`. */
export function postFromData(data, prior) {
  const body = String(data.body ?? "").trim();
  const { footnotes, citations } = extractParatext(body);
  return {
    ...(prior || {}),
    ...data,
    body,
    length: wordCount(body),
    footnotes,
    citations,
    folder: prior?.folder || folderNameFor(data),
  };
}

// ── History (private; fetched per entry) ─────────────────────────────────────
export async function ensureHistory(id) {
  if (!hasHistory(id)) {
    const h = await fetchHistory(id);
    setHistory(id, h || { id, versions: [] });
  }
  return getHistoryById(id);
}

// ── Commits ──────────────────────────────────────────────────────────────────
/**
 * Save an entry. Resolves to { ok: true, post, label, versionMoved } or
 * { ok: false, error }.
 */
export async function saveEntry(draft, saved, { takenSlugs = [] } = {}) {
  try {
    let history = null;
    if (saved && saved.visibility === "public") history = await ensureHistory(saved.id);

    const plan = planSave(draft, saved, { history, takenSlugs });
    if (plan.error) return { ok: false, error: plan.error };

    const folder = folderNameFor(plan.data);
    const images = getQueueAsFiles(folder);
    const note   = images.length ? ` + ${images.length} image${images.length > 1 ? "s" : ""}` : "";

    const result = await commitAll({
      files:   [...plan.files, ...images],
      message: plan.message + note,
    });
    if (!result.ok) return { ok: false, error: result.error || "commit failed" };

    if (plan.history) setHistory(plan.data.id, plan.history);
    clearQueue(folder);
    return {
      ok: true,
      post: postFromData(plan.data, saved),
      label: plan.label,
      versionMoved: plan.versionMoved,
      mode: result.mode,
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Delete a saved entry: its folder (text + images) and its history file. */
export async function deleteEntry(saved) {
  try {
    const folder = filePathFor(saved).replace(/\/post\.md$/, "");
    const result = await commitAll({
      files: [
        { filePath: folder, deleted: true, isDir: true },
        { filePath: historyPathFor(saved.id), deleted: true },
      ],
      message: `${saved.id} [deleted]`,
    });
    if (!result.ok) return { ok: false, error: result.error || "commit failed" };
    dropHistory(saved.id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Start a new era: the site version becomes `<era>.0` from today. */
export async function setEra(era, today = todayISO()) {
  try {
    const content = JSON.stringify({ era, since: today }, null, 2) + "\n";
    const result  = await commitAll({
      files:   [{ filePath: "src/content/site.json", content }],
      message: `site: era ${era}`,
    });
    return result.ok ? { ok: true } : { ok: false, error: result.error || "commit failed" };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}
