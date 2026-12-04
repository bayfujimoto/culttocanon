// ── Public entry — Phase 2 ───────────────────────────────────────────────────
// Wires the public TUI to the URL, the keyboard, and the post archive.
//
//   URL  ──┐                       ┌── click in Browse
//          │                       │
//          ▼                       ▼
//        router  ──→  showPost  ←──  (calls navigate)
//          │             │
//          │             ├── renders Read
//          │             ├── renders Marginalia
//          │             └── highlights row in Browse
//          │
//          ▼
//        history.pushState updates address bar
//
// The router is the single source of truth for what's rendered. Every other
// action (click, keystroke, command) flows through `navigate()` and back to
// the router's handler.

import "../styles/tokens.css";
import "../shell/shell.css";
import "../styles/post-body.css";
import "./styles.css";

import { renderShell, setMobileActivePane } from "../shell/render-shell.js";
import { getPublicPosts }   from "../lib/post-loader.js";
import { renderPost, renderDiff } from "../lib/post-renderer.js";
import { getHistoryById, setHistory, hasHistory } from "../lib/history.js";
import { siteVersion }      from "../lib/site-version.js";
import publicHistory        from "virtual:public-history";
import {
  renderBrowse,
  setSelected    as setBrowseSelected,
  moveCursor     as moveBrowseCursor,
  activateCursor as activateBrowseCursor,
} from "./views/browse.js";
import { renderMarginalia } from "./views/marginalia.js";
import { initRouter, navigate } from "./lib/router.js";
import { initModes, getFocusedPane, flashStatus } from "./lib/modes.js";
import { initBackground, setBackgroundTreatment } from "./lib/background.js";

// ── Keymap legend (single keystrokes only) + `?` help reference ──────────────
// Per-pane groups: j/k/Enter only fire when Browse is focused, so they appear
// only in group `b`. Ex-commands (:e/:q/:home) live in the help overlay, not
// the inline legend.
const PUBLIC_KEYMAP_GROUPS = {
  b: [["j/k", "navigate"], ["Enter", "open"],
      ["r", "Read"], ["m", "Marginalia"],
      [":", "cmd"], ["?", "help"]],
  r: [["b", "Browse"], ["m", "Marginalia"], ["s", "spoilers"], ["Esc", "reset"],
      [":", "cmd"], ["?", "help"]],
  m: [["b", "Browse"], ["r", "Read"], ["Esc", "reset"],
      [":", "cmd"], ["?", "help"]],
};

const PUBLIC_HELP = {
  title: "CULT_TO_CANON — keys",
  sections: [
    { heading: "Panes", rows: [
      ["b", "focus Browse"], ["r", "focus Read"], ["m", "focus Marginalia"] ] },
    { heading: "Browse", rows: [
      ["j / k", "move cursor"], ["Enter", "open entry"] ] },
    { heading: "Read", rows: [
      ["s", "show / hide spoilers"] ] },
    { heading: "Command (:)", rows: [
      [":e <id|slug>", "open an entry"], [":q", "close current entry"],
      [":home", "return to /"],
      [":bg <treatment>", "background: original / pixelated / duotone / off"] ] },
    { heading: "General", rows: [
      ["Esc", "focus Browse / clear error"], ["?", "toggle this help"] ] },
  ],
};

// ── Background ───────────────────────────────────────────────────────────────
// Mount the daily-rotating background layer before the shell. The reader's
// `:bg <treatment>` preference (persisted to localStorage) is restored here.
initBackground();

// ── Load posts and index by slug + id ────────────────────────────────────────
const posts = getPublicPosts();
const bySlug = new Map(posts.map(p => [p.slug, p]));
const byId   = new Map(posts.map(p => [p.id,   p]));

// Version history is private unless an entry is marked `history: public`.
// The virtual module holds only those; everything else stays out of the build.
for (const [id, hist] of Object.entries(publicHistory)) setHistory(id, hist);
const showsHistory = (post) => post.history === "public" && hasHistory(post.id);

// ── Shell ────────────────────────────────────────────────────────────────────
renderShell(document.getElementById("app"), {
  identity: { name: "CULT_TO_CANON", version: "v" + siteVersion(posts) },
  panes: [
    { key: "b", label: "Browse" },
    { key: "r", label: "Read" },
    { key: "m", label: "Marginalia" },
  ],
  keymap: { groups: PUBLIC_KEYMAP_GROUPS, getFocusedPane },
  help:   PUBLIC_HELP,
});

// ── Pane bodies ──────────────────────────────────────────────────────────────
const browseBody = document.querySelector("#pane-b .shell-pane-body");
const readBody   = document.querySelector("#pane-r .shell-pane-body");
const margBody   = document.querySelector("#pane-m .shell-pane-body");


let currentPost = null;
let diffOpen    = false;   // true while the Read pane shows a version diff

// ── Spoilers ─────────────────────────────────────────────────────────────────
// Barred by default. The reader's choice lasts for the entry they made it on:
// opening a different entry bars everything again, so showing the spoilers for
// one film never shows them for the next. Nothing is remembered between visits.
// The switch is a button at the end of the entry's medium/date row, mounted
// only when the entry (or its footnotes) has a spoiler in it; `s` does the same.
let spoilersShown  = false;
let spoilersPostId = null;

function setSpoilers(on) {
  spoilersShown = !!on;
  document.documentElement.dataset.spoilers = spoilersShown ? "shown" : "hidden";
  const btn = readBody.querySelector(".spoiler-toggle");
  if (btn) {
    btn.textContent = spoilersShown ? "hide spoilers" : "show spoilers";
    btn.setAttribute("aria-pressed", String(spoilersShown));
  }
}

const hasSpoilersOpen = () => !!document.querySelector("#pane-r .spoiler, #pane-m .spoiler");

// Call after Read and Marginalia have been rendered for `post` (or null).
function syncSpoilers(post) {
  const id = post ? post.id : null;
  if (id !== spoilersPostId) { spoilersPostId = id; spoilersShown = false; }
  const row = readBody.querySelector(".post-kind-row");
  if (row && hasSpoilersOpen()) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "spoiler-toggle";
    btn.title = "show or hide spoilers (s)";
    btn.addEventListener("click", () => setSpoilers(!spoilersShown));
    row.append(btn);
  }
  setSpoilers(spoilersShown);
}

// ── Render helpers ──────────────────────────────────────────────────────────
// State lives in the URL: `/<slug>` shows the post; `/<slug>?v=X.Y.Z` shows
// the diff for that version. The router resolves the URL into one of the
// showPost / showDiff calls below; user actions (clicking a version row,
// closing the diff) navigate() to a new URL and let the router re-resolve.

// Marginalia uses identical options whether we're in post or diff mode, so
// the version list stays clickable while a diff is open. `activeVersion` is
// the routing key of the version currently shown as a diff (`current` or a
// semver), or null when viewing the rendered post — marginalia bolds the
// matching row so it's obvious which one you're reading.
function marginaliaOptionsFor(post, activeVersion = null) {
  return {
    allPosts:        posts,
    onSelect:        openPost,
    versions:        showsHistory(post) ? getHistoryById(post.id).versions : null,
    activeVersion,
    onVersionSelect: (entry) => {
      const key = entry.key || entry.version;
      if (key === activeVersion) navigate(`/${post.slug}`);
      else navigate(`/${post.slug}?v=${key}`);
    },
  };
}

function showPost(post) {
  currentPost = post;
  diffOpen    = false;
  renderPost(post, readBody);
  renderMarginalia(margBody, post, marginaliaOptionsFor(post, null));
  syncSpoilers(post);
  setBrowseSelected(post.id);
}

// Show an inline unified diff of `entry` against its immediate predecessor.
// Backward-diff semantic: the diff shows the changes that produced `entry`.
// For the first entry (no predecessor) the diff runs against an empty body,
// so the initial publish renders as all-additions.
// Esc or the banner's "view current" button navigates back to the post.
function showDiff(post, entry) {
  currentPost = post;
  diffOpen    = true;

  const history = getHistoryById(post.id).versions;
  const idx     = history.findIndex(e => e.version === entry.version);

  const oldBody  = idx > 0 ? history[idx - 1].body : "";
  const newBody  = entry.body || "";
  const prevEntry = idx > 0                       ? history[idx - 1] : null;
  const nextEntry = idx >= 0 && idx + 1 < history.length ? history[idx + 1] : null;
  // The newest snapshot's "next" walks up into the current live version so the
  // chain reaches the top of the list rather than dead-ending.
  const isNewest  = idx >= 0 && idx + 1 === history.length;

  renderDiff(readBody, {
    post,
    oldBody,
    newBody,
    banner: {
      id:       post.id,
      version:  entry.version,
      category: entry.category,
      date:     entry.revised,
    },
    onPrev:  prevEntry ? () => navigate(`/${post.slug}?v=${prevEntry.version}`) : null,
    onNext:  nextEntry  ? () => navigate(`/${post.slug}?v=${nextEntry.version}`)
           : isNewest   ? () => navigate(`/${post.slug}?v=current`)
           : null,
    onClose: closeDiff,
  });

  renderMarginalia(margBody, post, marginaliaOptionsFor(post, entry.version));
  syncSpoilers(post);
  setBrowseSelected(post.id);
}

// Show the diff that produced the *current* live version: the newest history
// snapshot (its last superseded state) against the live .md body. With no
// history the old side is empty, so it renders as an initial-publish all-add.
// The banner's close button (see lib/post-renderer.js) and Esc both go back to
// the post; there is no "next" since current is the newest.
function showCurrentDiff(post) {
  currentPost = post;
  diffOpen    = true;

  const history  = getHistoryById(post.id).versions;
  const newest   = history.length ? history[history.length - 1] : null;

  renderDiff(readBody, {
    post,
    oldBody: newest ? (newest.body || "") : "",
    newBody: post.body || "",
    banner: {
      id:        post.id,
      version:   post.version,
      category:  "current",
      date:      post.revised ? post.revised.toISOString().slice(0, 10) : "",
    },
    onPrev:  newest ? () => navigate(`/${post.slug}?v=${newest.version}`) : null,
    onNext:  null,
    onClose: closeDiff,
  });

  renderMarginalia(margBody, post, marginaliaOptionsFor(post, "current"));
  syncSpoilers(post);
  setBrowseSelected(post.id);
}

function closeDiff() {
  if (!diffOpen || !currentPost) return;
  navigate(`/${currentPost.slug}`);
}

function showEmpty() {
  currentPost = null;
  readBody.innerHTML = `
    <div class="read-empty">
      select an entry from Browse
      <span class="read-empty-sub">— or press <kbd>:</kbd> then <kbd>e</kbd>&nbsp;&lt;id&gt;</span>
    </div>
  `;
  renderMarginalia(margBody, null);
  syncSpoilers(null);
  setBrowseSelected(null);
}

function showNotFound(path) {
  currentPost = null;
  readBody.innerHTML = `
    <div class="read-empty">
      nothing at <code>${path}</code>
      <span class="read-empty-sub">— press <kbd>:</kbd><kbd>home</kbd> to return</span>
    </div>
  `;
  renderMarginalia(margBody, null);
  syncSpoilers(null);
  setBrowseSelected(null);
}

// ── Public action: open a post (entrypoint for clicks, commands, etc.) ──────
function openPost(post) {
  if (!post) return;
  navigate("/" + post.slug);
  if (window.matchMedia("(max-width: 700px)").matches) setMobileActivePane("r");
}

// ── Render Browse with current data ──────────────────────────────────────────
renderBrowse(browseBody, posts, { onSelect: openPost });

// ── Paratext cross-pane wiring ───────────────────────────────────────────────
// Footnote/citation markers live in Read; their entries live in Marginalia.
// A marker click scrolls to and flashes its entry; an entry's ↩ back-link
// returns to the marker. Bound once via delegation on the two pane bodies
// (their innerHTML is replaced on every render, but the containers persist),
// so this survives re-renders and is a harmless no-op in the diff view, which
// has no markers. On mobile the panes are tabbed, so switch before scrolling.
initParatextWiring();

function initParatextWiring() {
  const isMobile = () => window.matchMedia("(max-width: 700px)").matches;

  readBody.addEventListener("click", (e) => {
    const a = e.target.closest(".fn-ref a, .cite-ref a");
    if (!a || !readBody.contains(a)) return;
    e.preventDefault();
    const num = a.dataset.fn || a.dataset.cite;
    const entry = margBody.querySelector(a.dataset.fn ? `#fn-${num}` : `#cite-${num}`);
    if (!entry) return;
    if (isMobile()) setMobileActivePane("m");
    entry.scrollIntoView({ block: "center", behavior: "smooth" });
    flashCited(entry);
  });

  margBody.addEventListener("click", (e) => {
    const a = e.target.closest(".marginalia-note-back");
    if (!a || !margBody.contains(a)) return;
    e.preventDefault();
    const num = a.dataset.fnBack || a.dataset.citeBack;
    const marker = readBody.querySelector(a.dataset.fnBack ? `#fnref-${num}` : `#citeref-${num}`);
    if (!marker) return;
    if (isMobile()) setMobileActivePane("r");
    marker.scrollIntoView({ block: "center", behavior: "smooth" });
    flashCited(marker.closest(".fn-ref, .cite-ref") || marker);
  });
}

// Re-triggerable highlight: drop the class, force a reflow, re-add it, then
// clear it after the animation so a second click flashes again.
function flashCited(el) {
  if (!el) return;
  el.classList.remove("is-cited");
  void el.offsetWidth;
  el.classList.add("is-cited");
  setTimeout(() => el.classList.remove("is-cited"), 1300);
}

// ── Wire the router as the single source of truth ────────────────────────────
initRouter((slug, path, version) => {
  if (!slug) {
    showEmpty();
    return;
  }
  const post = bySlug.get(slug) || byId.get(slug);
  if (!post) {
    showNotFound(path);
    return;
  }
  if (version && !showsHistory(post)) {
    // History for this entry is private: ignore the ?v= and show the entry.
    showPost(post);
  } else if (version === "current") {
    showCurrentDiff(post);
  } else if (version) {
    const entry = getHistoryById(post.id).versions.find(e => e.version === version);
    if (entry) {
      showDiff(post, entry);
    } else {
      flashStatus(`no version v${version} for ${post.slug}`);
      showPost(post);
    }
  } else {
    showPost(post);
  }
});

// ── Wire the mode engine ─────────────────────────────────────────────────────
initModes({
  onBrowseNav: (action) => {
    if (action === "down") moveBrowseCursor("down");
    else if (action === "up") moveBrowseCursor("up");
    else if (action === "open") activateBrowseCursor();
  },
  onCommandE: (arg) => {
    const post = bySlug.get(arg) || byId.get(arg);
    if (post) openPost(post);
    else flashStatus(`no entry "${arg}"`);
  },
  onCommandQ:    () => navigate("/"),
  onCommandHome: () => navigate("/"),
  onCommandBg:   (arg) => {
    if (!setBackgroundTreatment(arg)) {
      flashStatus(`:bg ${arg}? try original / pixelated / duotone / off`);
    }
  },
  onSpoilers:    () => { if (hasSpoilersOpen()) setSpoilers(!spoilersShown); },
  onReset:       () => closeDiff(),
});
