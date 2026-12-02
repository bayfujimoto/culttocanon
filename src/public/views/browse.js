// ── Browse view ──────────────────────────────────────────────────────────────
// One newest-first list of entries, under a heading for each month. A row is
// the entry's title, wrapped in full, with its medium beneath when it has one.
// The day is not shown; the month heading is the date.
//
// Shared by the public site and the admin; the admin passes `onNew` (adds a
// "+ new" button) and `showDrafts` (marks unpublished entries). A row object
// may carry `mark`, a short word shown beside the medium (the admin uses it
// for "unsaved").
//
// Keyboard navigation moves a cursor through the rows. The site's modes.js
// calls `moveCursor` and `activateCursor`. The cursor is decoupled from the
// currently-opened entry so navigating doesn't open anything — only Enter or
// a click does.

// ── Internal state ───────────────────────────────────────────────────────────
let _container  = null;
let _posts      = [];
let _opts       = {};
let _selectedId = null;   // the currently-OPENED entry (highlighted strongly)
let _cursorId   = null;   // keyboard cursor

// ── Public API ───────────────────────────────────────────────────────────────
export function renderBrowse(container, posts, opts = {}) {
  _container = container;
  _posts     = posts;
  _opts      = opts;
  if (opts.selectedId !== undefined) _selectedId = opts.selectedId;
  if (_cursorId == null) _cursorId = _selectedId || posts[0]?.id || null;
  render();
}

/** Replace the list (after a save or delete in the admin) and re-render. */
export function setPosts(posts) {
  _posts = posts;
  if (_cursorId && !posts.some(p => p.id === _cursorId)) _cursorId = posts[0]?.id || null;
  render();
}

/** Update which entry is shown as "open". Cursor follows it. */
export function setSelected(id) {
  _selectedId = id;
  if (id) _cursorId = id;
  else if (_cursorId == null) _cursorId = _posts[0]?.id || null;
  paintSelection();
  paintCursor();
}

/** Move the keyboard cursor. `direction` is "up" or "down". */
export function moveCursor(direction) {
  if (!_container) return;
  const rows = visibleRows();
  if (rows.length === 0) return;
  const idx = rows.findIndex(r => r.dataset.postId === _cursorId);
  let next;
  if (idx === -1)                next = 0;
  else if (direction === "down") next = Math.min(rows.length - 1, idx + 1);
  else                           next = Math.max(0, idx - 1);
  _cursorId = rows[next].dataset.postId;
  paintCursor();
  rows[next].scrollIntoView({ block: "nearest" });
}

/** Open the entry the cursor is on. */
export function activateCursor() {
  const post = _posts.find(p => p.id === _cursorId);
  if (post && _opts.onSelect) _opts.onSelect(post);
}

// ── Internal render ──────────────────────────────────────────────────────────
function render() {
  if (!_container) return;

  const n     = _posts.length;
  const count = `${n} ${n === 1 ? "entry" : "entries"}`;

  _container.innerHTML = `
    <div class="browse-toolbar">
      ${_opts.onNew ? `<button class="browse-toggle browse-new" type="button">+ new</button>` : ""}
      <span class="browse-count">${count}</span>
    </div>
    <div class="browse-content">
      ${n === 0
        ? `<div class="browse-empty">nothing here yet</div>`
        : `<ul class="browse-list browse-list--flat">${renderList(_posts)}</ul>`}
    </div>
  `;

  _container.querySelector(".browse-new")?.addEventListener("click", () => _opts.onNew());

  _container.querySelectorAll(".browse-row").forEach(row => {
    row.addEventListener("click", () => {
      _cursorId = row.dataset.postId;
      const post = _posts.find(p => p.id === _cursorId);
      if (post && _opts.onSelect) _opts.onSelect(post);
    });
  });
  paintSelection();
  paintCursor();
}

// Rows in the order given, with a month heading wherever the month changes.
function renderList(posts) {
  let month = null;
  let html  = "";
  for (const p of posts) {
    const m = monthOf(p.created);
    if (m !== month) {
      month = m;
      html += `<li class="browse-month" role="presentation">${escapeHTML(m)}</li>`;
    }
    html += renderRow(p);
  }
  return html;
}

function renderRow(p) {
  const isDraft = _opts.showDrafts && p.visibility !== "public";
  const mark    = p.mark || (isDraft ? "draft" : "");
  const meta    = [
    p.medium ? `<span class="browse-kind">${escapeHTML(p.medium)}</span>` : "",
    mark     ? `<span class="browse-mark">${escapeHTML(mark)}</span>` : "",
  ].filter(Boolean).join(`<span class="browse-sep"> · </span>`);
  return `
    <li class="browse-row${isDraft ? " is-draft" : ""}" data-post-id="${escapeAttr(p.id)}">
      <span class="browse-title">${escapeHTML(p.title || "untitled")}</span>
      ${meta ? `<span class="browse-meta">${meta}</span>` : ""}
    </li>
  `;
}

// "December 2026". Dates are stored date-only (UTC midnight), so read in UTC.
function monthOf(d) {
  if (!(d instanceof Date) || Number.isNaN(+d)) return "undated";
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

function paintSelection() {
  if (!_container) return;
  _container.querySelectorAll(".browse-row.is-selected")
    .forEach(r => r.classList.remove("is-selected"));
  if (!_selectedId) return;
  const row = _container.querySelector(`.browse-row[data-post-id="${cssEscape(_selectedId)}"]`);
  if (row) row.classList.add("is-selected");
}

function paintCursor() {
  if (!_container) return;
  _container.querySelectorAll(".browse-row.is-cursor")
    .forEach(r => r.classList.remove("is-cursor"));
  if (!_cursorId) return;
  const row = _container.querySelector(`.browse-row[data-post-id="${cssEscape(_cursorId)}"]`);
  if (row) row.classList.add("is-cursor");
}

function visibleRows() {
  if (!_container) return [];
  return Array.from(_container.querySelectorAll(".browse-row"));
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function escapeHTML(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function escapeAttr(s) { return escapeHTML(s); }

function cssEscape(s) {
  if (typeof CSS !== "undefined" && CSS.escape) return CSS.escape(s);
  return String(s).replace(/[^\w-]/g, "\\$&");
}
