// ── Admin entry ──────────────────────────────────────────────────────────────
// The admin is the public site with a cursor in it: the same window, the same
// three panes, the same look. What it adds is writing.
//
//   Browse      every entry, drafts included, newest first. `n` starts one.
//   Read        the open entry as a reader will see it; `i` turns the title
//               and text into fields, in place.
//   Marginalia  the save button, medium, draft/public, and everything optional
//               folded under "more".
//
// There is one action: save. It writes the entry to the repository in a single
// commit. Versions, history snapshots, ids and slugs are worked out by
// lib/save.js — the author is never asked.
//
// Work in progress is mirrored to this browser's localStorage as it is typed
// (lib/local-draft.js), so nothing is lost between saves.

import "../styles/tokens.css";
import "../shell/shell.css";
import "../styles/post-body.css";
import "../public/styles.css";
import "./styles.css";

import { renderShell, setMobileActivePane } from "../shell/render-shell.js";
import { getAllPosts }      from "../lib/post-loader.js";
import { renderDiff }       from "../lib/post-renderer.js";
import { getHistoryById, hasHistory, wordCount } from "../lib/history.js";
import { siteVersion, getSite } from "../lib/site-version.js";
import { nextId }           from "../lib/id.js";
import { slugify }          from "../lib/slug.js";
import { extractParatext }  from "../markdown/paratext.js";

import {
  renderBrowse,
  setPosts       as setBrowsePosts,
  setSelected    as setBrowseSelected,
  moveCursor     as moveBrowseCursor,
  activateCursor as activateBrowseCursor,
} from "../public/views/browse.js";
import { renderEmpty, renderView, renderEditor } from "./views/write.js";
import { renderAdminMarginalia, paintSaveState } from "./views/marginalia.js";

import { initRouter, navigate } from "./lib/router.js";
import {
  initModes, getFocusedPane, getMode, setFocusedPane,
  flashStatus, flashNote,
} from "./lib/modes.js";
import {
  blankDraft, draftFromPost, isDirty, uniqueSlug,
  saveEntry, deleteEntry, setEra, ensureHistory,
  dateFromISO, isoOf,
} from "./lib/save.js";
import { loadLocal, saveLocal, clearLocal, allLocal } from "./lib/local-draft.js";
import { folderNameFor } from "./lib/serializer.js";

document.documentElement.dataset.surface = "admin";

// ── Keys ─────────────────────────────────────────────────────────────────────
const KEYMAP_GROUPS = {
  b: [["j/k", "navigate"], ["Enter", "open"], ["n", "new"],
      ["r", "Read"], ["m", "Marginalia"], [":", "cmd"], ["?", "help"]],
  r: [["i", "edit"], ["n", "new"], ["b", "Browse"], ["m", "Marginalia"],
      [":", "cmd"], ["?", "help"]],
  m: [["b", "Browse"], ["r", "Read"], ["n", "new"], ["Esc", "reset"],
      [":", "cmd"], ["?", "help"]],
  insert: [["Esc", "done"], ["Ctrl/Cmd+S", "save"]],
};

const HELP = {
  title: "CULT_TO_CANON — admin keys",
  sections: [
    { heading: "Panes", rows: [
      ["b", "focus Browse"], ["r", "focus Read"], ["m", "focus Marginalia"] ] },
    { heading: "Browse", rows: [
      ["j / k", "move cursor"], ["Enter", "open entry"] ] },
    { heading: "Writing", rows: [
      ["n", "new entry"], ["i", "edit the open entry"],
      ["Esc", "done editing"], ["Ctrl/Cmd+S", "save"] ] },
    { heading: "Command (:)", rows: [
      [":w", "save"], [":q", "close entry"], [":new", "new entry"],
      [":e <id|slug>", "open by id or slug"],
      [":era <n>", "start a new era (site version becomes n.0)"] ] },
    { heading: "General", rows: [
      ["Esc", "close diff / focus Browse"], ["?", "toggle this help"] ] },
  ],
};

// ── State ────────────────────────────────────────────────────────────────────
let posts = getAllPosts();        // entries as they are in the repository

// Entries written here but never saved — they exist only in this browser.
let localNew = allLocal().filter(d => !posts.some(p => p.id === d.id));

let draft    = null;      // working draft of the open entry
let saved    = null;      // the open entry as saved (null = never saved)
let view     = "empty";   // "empty" | "view" | "edit" | "diff"
let busy     = false;
let moreOpen = false;
let versions = undefined; // undefined = loading; array once fetched
let activeVersion = null; // key of the diff on screen

// ── Shell ────────────────────────────────────────────────────────────────────
renderShell(document.getElementById("app"), {
  identity: { name: "CULT_TO_CANON", version: "v" + siteVersion(posts), tag: "admin" },
  panes: [
    { key: "b", label: "Browse" },
    { key: "r", label: "Read" },
    { key: "m", label: "Marginalia" },
  ],
  keymap: {
    groups: KEYMAP_GROUPS,
    getFocusedPane: () => (getMode() === "insert" ? "insert" : getFocusedPane()),
  },
  help: HELP,
});

const browseBody = document.querySelector("#pane-b .shell-pane-body");
const readBody   = document.querySelector("#pane-r .shell-pane-body");
const margBody   = document.querySelector("#pane-m .shell-pane-body");
const isMobile   = () => window.matchMedia("(max-width: 700px)").matches;

// ── Derived views of the state ───────────────────────────────────────────────
// Browse rows: never-saved entries first (they are the newest), then every
// saved entry. A saved entry with unsaved edits in this browser is marked.
function browseRows() {
  const open = draft && !saved ? [draft] : [];
  const news = [...open, ...localNew.filter(d => d.id !== draft?.id)].map(d => ({
    id: d.id, title: d.title, medium: d.medium, visibility: "draft",
    created: dateFromISO(d.created), mark: "unsaved",
  }));
  const rest = posts.map(p => {
    const local   = p.id === draft?.id ? draft : loadLocal(p.id);
    const unsaved = local && isDirty(local, p);
    return unsaved ? { ...p, title: local.title || p.title, mark: "unsaved" } : p;
  });
  return [...news, ...rest];
}

// The working draft shaped like a loaded Post, for rendering.
function previewPost() {
  const body = (draft.body || "").trim();
  const { footnotes, citations } = extractParatext(body);
  return {
    ...(saved || {}),
    id:         draft.id,
    title:      draft.title || "untitled",
    slug:       saved?.slug || draft.slug || "",
    medium:     draft.medium,
    visibility: draft.visibility,
    history:    draft.history,
    subjects:   draft.subjects,
    links:      draft.links,
    series:     draft.series,
    epigraph:   draft.epigraph,
    created:    dateFromISO(draft.created),
    revised:    saved?.revised ?? null,
    version:    saved?.version || "1.0.0",
    body,
    length:     wordCount(body),
    footnotes,
    citations,
    folder:     saved?.folder || "",
  };
}

const dirty = () => !!draft && isDirty(draft, saved);

// ── Painting ─────────────────────────────────────────────────────────────────
function paintBrowse() {
  setBrowsePosts(browseRows());
  setBrowseSelected(draft?.id || null);
}

function paintRead() {
  if (!draft)               { renderEmpty(readBody); return; }
  if (view === "diff")      { paintDiff(); return; }
  if (view === "edit") {
    renderEditor(readBody, draft, {
      onInput:   onEditorInput,
      onDone:    doneEditing,
      getFolder: imageFolder,
      flash:     flashStatus,
      focus:     draft.title ? "body" : "title",
    });
    return;
  }
  renderView(readBody, previewPost(), { onEdit: startEditing });
}

function paintMarginalia() {
  if (!draft) { renderAdminMarginalia(margBody, null); return; }
  renderAdminMarginalia(margBody, {
    draft, saved, preview: previewPost(),
    dirty: dirty(), busy, moreOpen, versions, activeVersion,
    onChange:        onMarginaliaChange,
    onSave:          save,
    onDelete:        remove,
    onToggleMore:    (keepOpen) => { moreOpen = keepOpen === true ? true : !moreOpen; paintMarginalia(); },
    onVersionSelect: (key) => (key === activeVersion ? closeDiff() : showDiff(key)),
  });
}

function paintCrumb() {
  const el = document.getElementById("shell-topbar-breadcrumb");
  if (el) el.textContent = draft ? draft.id : "";
}

function paintSiteVersion() {
  const el = document.getElementById("shell-identity-version");
  if (el) el.textContent = "v" + siteVersion(posts);
}

function paintAll() {
  paintBrowse();
  paintRead();
  paintMarginalia();
  paintCrumb();
}

// ── Opening and closing ──────────────────────────────────────────────────────
function openEntry(id) {
  if (draft?.id === id) return;             // already open — keep its state

  const post  = posts.find(p => p.id === id) || null;
  const local = loadLocal(id);
  if (!post && !local) { closeEntry(); flashStatus(`no entry "${id}"`); return; }

  saved = post;
  if (post && local && !isDirty(local, post)) clearLocal(id);   // stale safety copy
  draft = (local && (!post || isDirty(local, post))) ? { ...blankDraft(id), ...local, id } : draftFromPost(post);
  view          = "view";
  versions      = saved ? (hasHistory(id) ? getHistoryById(id).versions : undefined) : [];
  activeVersion = null;
  paintAll();

  // History is private and fetched per entry, behind the passkey.
  if (saved && versions === undefined) {
    ensureHistory(id)
      .then(h => { if (draft?.id === id) { versions = h.versions; paintMarginalia(); } })
      .catch(e => {
        if (draft?.id === id) { versions = []; paintMarginalia(); }
        flashStatus(`history unavailable: ${e.message}`);
      });
  }
}

function closeEntry() {
  draft = null; saved = null; view = "empty";
  versions = undefined; activeVersion = null;
  paintAll();
}

function newEntry() {
  const year = new Date().getFullYear();
  const id   = nextId(year, [...posts.map(p => p.id), ...localNew.map(d => d.id)]);
  saved = null;
  draft = blankDraft(id);
  view  = "edit";
  versions = []; activeVersion = null;
  // Point the URL at the entry without re-triggering the router.
  history.replaceState(null, "", `#/edit/${id}`);
  paintAll();
  if (isMobile()) setMobileActivePane("r");
  else setFocusedPane("r");
}

// ── Editing ──────────────────────────────────────────────────────────────────
function startEditing() {
  if (!draft) return;
  if (view === "edit") return;
  view = "edit"; activeVersion = null;
  paintRead();
  paintMarginalia();
  setFocusedPane("r");
}

function doneEditing() {
  if (view !== "edit") return;
  view = "view";
  paintRead();
  paintMarginalia();
}

// Keep the browser's safety copy in step with the working draft.
function persistLocal() {
  if (!draft) return;
  if (dirty()) {
    saveLocal(draft);
    if (!saved && !localNew.some(d => d.id === draft.id)) localNew = [draft, ...localNew];
    else localNew = localNew.map(d => (d.id === draft.id ? draft : d));
  } else {
    clearLocal(draft.id);
    localNew = localNew.filter(d => d.id !== draft.id);
  }
}

let repaintTimer = null;
function onEditorInput(patch) {
  Object.assign(draft, patch);
  persistLocal();
  // Marginalia (length, footnotes) and the Browse title follow the typing,
  // a beat behind so every keystroke stays cheap.
  clearTimeout(repaintTimer);
  repaintTimer = setTimeout(() => { paintBrowse(); paintMarginalia(); }, 200);
}

function onMarginaliaChange(patch, rerender) {
  Object.assign(draft, patch);
  persistLocal();
  if (rerender) {
    paintMarginalia();
    paintBrowse();
    if (view === "view") paintRead();
  } else {
    paintSaveState(margBody, { dirty: dirty(), busy, saved });
  }
}

// The folder a pasted image will be committed to. A new entry's folder needs
// its slug, which comes from the title — so the slug is fixed the moment the
// first image is added.
function imageFolder() {
  if (saved) return saved.folder || folderNameFor(saved);
  if (!draft.slug) {
    const slug = uniqueSlug(slugify(draft.title || ""), posts.map(p => p.slug));
    if (!slug) return null;
    draft.slug = slug;
    persistLocal();
  }
  return folderNameFor({ id: draft.id, slug: draft.slug });
}

// ── Save, delete ─────────────────────────────────────────────────────────────
async function save() {
  if (!draft || busy) return;
  if (saved && !dirty()) { flashNote("nothing to save"); return; }

  busy = true;
  paintSaveState(margBody, { dirty: true, busy, saved });
  const id  = draft.id;
  const res = await saveEntry(draft, saved, { takenSlugs: posts.map(p => p.slug) });
  busy = false;

  if (!res.ok) {
    flashStatus(res.error);
    if (draft?.id === id) paintMarginalia();
    return;
  }

  posts = [res.post, ...posts.filter(p => p.id !== id)]
    .sort((a, b) => +b.created - +a.created);
  clearLocal(id);
  localNew = localNew.filter(d => d.id !== id);
  paintSiteVersion();

  const where = res.mode === "local" ? "saved locally" : "saved";
  flashNote(res.versionMoved
    ? `${where} · v${res.post.version} [${res.label}]`
    : `${where} · ${res.label}`);

  if (draft?.id !== id) { paintBrowse(); return; }   // moved on while saving

  // Keep whatever was typed while the save was in flight.
  const typedSince = draft;
  saved = res.post;
  draft = { ...draftFromPost(saved), title: typedSince.title, body: typedSince.body };
  if (!dirty()) draft = draftFromPost(saved);
  versions = getHistoryById(id).versions;
  paintBrowse();
  paintMarginalia();
  paintCrumb();
  if (view === "view") paintRead();
}

async function remove() {
  if (!draft || busy) return;
  const id = draft.id;

  if (!saved) {                       // never saved: nothing to commit
    clearLocal(id);
    localNew = localNew.filter(d => d.id !== id);
    draft = null;
    navigate("#/");
    return;
  }

  busy = true;
  paintSaveState(margBody, { dirty: dirty(), busy, saved });
  const res = await deleteEntry(saved);
  busy = false;
  if (!res.ok) { flashStatus(res.error); paintMarginalia(); return; }

  posts = posts.filter(p => p.id !== id);
  clearLocal(id);
  draft = null;
  paintSiteVersion();
  flashNote(`deleted ${id}`);
  navigate("#/");
}

// ── Version diffs (admin only unless an entry's history is shown) ────────────
function showDiff(key) {
  if (!saved || !versions) return;
  activeVersion = key;
  view = "diff";
  paintRead();
  paintMarginalia();
}

function closeDiff() {
  if (view !== "diff") return;
  view = "view"; activeVersion = null;
  paintRead();
  paintMarginalia();
}

// A diff shows the changes that PRODUCED the named version: the snapshot
// before it against it. `current` is the newest snapshot against the saved
// text.
function paintDiff() {
  const hist = versions || [];
  const go   = (k) => () => showDiff(k);

  if (activeVersion === "current") {
    const newest = hist.length ? hist[hist.length - 1] : null;
    renderDiff(readBody, {
      post: saved,
      oldBody: newest ? (newest.body || "") : "",
      newBody: saved.body || "",
      banner: { id: saved.id, version: saved.version, category: "current", date: isoOf(saved.revised) },
      onPrev:  newest ? go(newest.version) : null,
      onNext:  null,
      onClose: closeDiff,
    });
    return;
  }

  const idx = hist.findIndex(e => e.version === activeVersion);
  if (idx === -1) { closeDiff(); return; }
  const entry = hist[idx];
  renderDiff(readBody, {
    post: saved,
    oldBody: idx > 0 ? hist[idx - 1].body : "",
    newBody: entry.body || "",
    banner: { id: saved.id, version: entry.version, category: entry.category, date: entry.revised },
    onPrev:  idx > 0 ? go(hist[idx - 1].version) : null,
    onNext:  idx + 1 < hist.length ? go(hist[idx + 1].version) : go("current"),
    onClose: closeDiff,
  });
}

// ── Era ──────────────────────────────────────────────────────────────────────
async function era(arg) {
  const site = getSite();
  if (!arg) { flashNote(`era ${site.era}, since ${site.since}`); return; }
  const n = Number(arg);
  if (!Number.isInteger(n) || n < 1) { flashStatus("usage: :era <whole number>"); return; }
  const res = await setEra(n);
  if (res.ok) flashNote(`era ${n} begins today — shows once the site rebuilds`);
  else        flashStatus(res.error);
}

// ── Boot ─────────────────────────────────────────────────────────────────────
renderBrowse(browseBody, browseRows(), {
  showDrafts: true,
  onNew:      () => navigate("#/new"),
  onSelect:   (row) => {
    navigate(`#/edit/${row.id}`);
    if (isMobile()) setMobileActivePane("r");
  },
});

initRouter((route) => {
  if (route.view === "edit") openEntry(route.id);
  else if (route.view === "new") newEntry();
  else closeEntry();
});

initModes({
  onBrowseNav: (action) => {
    if (action === "down") moveBrowseCursor("down");
    else if (action === "up") moveBrowseCursor("up");
    else if (action === "open") activateBrowseCursor();
  },
  onNew:  () => navigate("#/new"),
  onEdit: startEditing,
  onSave: save,
  onQ:    () => navigate("#/"),
  onE:    (arg) => {
    const post = posts.find(p => p.id === arg) || posts.find(p => p.slug === arg);
    if (post) navigate(`#/edit/${post.id}`);
    else      flashStatus(`no entry "${arg}"`);
  },
  onEra:  era,
  onEscapeInsert: (el) => { if (el.closest("#pane-r")) doneEditing(); },
  onReset: closeDiff,
});
