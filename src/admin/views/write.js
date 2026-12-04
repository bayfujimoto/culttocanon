// ── Read pane (admin) ────────────────────────────────────────────────────────
// The middle pane has three faces:
//
//   empty   nothing open
//   view    the entry rendered exactly as a reader will see it
//   edit    the same column, with the title and the text as plain fields
//
// Writing happens here, in place — not in a form somewhere else. The editor
// keeps the helpers long pieces need (image paste/drop, "+ footnote",
// "+ citation", citation-key autocomplete) but none of them are in the way of
// a paragraph.

import { renderPost }       from "../../lib/post-renderer.js";
import { addImageToQueue }  from "../lib/image-queue.js";
import { lintParatext }     from "../lib/paratext-lint.js";
import { toggleSpoilerMarks, spoilerRanges } from "../../markdown/spoiler.js";

export function renderEmpty(container) {
  container.innerHTML = `
    <div class="read-empty">
      nothing open
      <span class="read-empty-sub">— press <kbd>n</kbd> to write, or pick an entry from Browse</span>
    </div>
  `;
}

/**
 * Show the entry as a reader would see it, with an "edit" button above.
 * `post` is a loader-shaped Post built from the working draft.
 */
export function renderView(container, post, { onEdit } = {}) {
  container.innerHTML = `
    <div class="write-bar">
      <button type="button" class="browse-toggle" id="write-edit" title="edit (i)">edit</button>
    </div>
    <div class="write-view"></div>
  `;
  renderPost(post, container.querySelector(".write-view"));
  container.querySelector("#write-edit").addEventListener("click", () => onEdit?.());
}

/**
 * Show the editor.
 *
 * @param {HTMLElement} container
 * @param {Object} draft                 working draft ({ title, body, … })
 * @param {Object} h
 * @param {Function} h.onInput           (patch) — { title } or { body }
 * @param {Function} h.onDone            leave the editor, back to the view
 * @param {Function} h.getFolder         () → the entry's folder name for images,
 *                                        or null when it has no title yet
 * @param {Function} h.flash             (msg) — report a problem
 * @param {"title"|"body"} [h.focus]     which field to focus
 */
export function renderEditor(container, draft, h = {}) {
  container.innerHTML = `
    <div class="write-bar">
      <button type="button" class="browse-toggle" id="write-done" title="done (Esc)">done</button>
      <button type="button" class="browse-toggle" id="pt-footnote" title="insert a footnote: marker at the caret + a definition to fill in">+ footnote</button>
      <button type="button" class="browse-toggle" id="pt-citation" title="insert a citation: marker at the caret + a works-cited row to fill in">+ citation</button>
      <button type="button" class="browse-toggle" id="pt-spoiler" title="mark the selected text as a spoiler; press again to unmark">spoiler</button>
      <span class="write-lint" id="pt-lint" aria-live="polite"></span>
    </div>
    <div class="write">
      <input class="write-title" id="write-title" type="text" placeholder="title"
             autocomplete="off" value="${escapeAttr(draft.title || "")}" aria-label="title">
      <div class="write-body-wrap">
        <div class="write-backdrop" aria-hidden="true"></div>
        <textarea class="write-body" id="write-body" placeholder="write"
                  aria-label="text" rows="8">${escapeHTML(draft.body || "")}</textarea>
        <ul class="write-complete" hidden></ul>
      </div>
    </div>
  `;

  const title = container.querySelector("#write-title");
  const body  = container.querySelector("#write-body");

  const grow = () => {
    body.style.height = "auto";
    body.style.height = body.scrollHeight + 2 + "px";
  };

  title.addEventListener("input", () => h.onInput?.({ title: title.value }));
  title.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); body.focus(); }
  });
  const backdrop = container.querySelector(".write-backdrop");
  const paintSpoilers = () => { backdrop.innerHTML = spoilerBackdropHTML(body.value); };

  body.addEventListener("input", () => {
    paintSpoilers();
    grow();
    updateLint(container, body);
    h.onInput?.({ body: body.value });
  });

  container.querySelector("#write-done").addEventListener("click", () => h.onDone?.());
  container.querySelector("#pt-footnote").addEventListener("click", () => insertFootnote(body));
  container.querySelector("#pt-citation").addEventListener("click", () => insertCitation(body));
  // mousedown is cancelled so the click never takes focus (and the selection)
  // out of the text.
  const spoilerBtn = container.querySelector("#pt-spoiler");
  spoilerBtn.addEventListener("mousedown", (e) => e.preventDefault());
  spoilerBtn.addEventListener("click", () => toggleSpoiler(body, h));

  wireImageUpload(body, h);
  wireCitationAutocomplete(container, body);
  updateLint(container, body);
  paintSpoilers();
  grow();

  const target = h.focus === "title" ? title : body;
  target.focus();
  if (target === body) body.setSelectionRange(body.value.length, body.value.length);
}

// ── Paratext lint readout ────────────────────────────────────────────────────
// Empty when clean; otherwise a count with the full list in the tooltip.
function updateLint(container, body) {
  const el = container.querySelector("#pt-lint");
  if (!el) return;
  const issues = lintParatext(body.value);
  if (!issues.length) {
    el.textContent = "";
    el.removeAttribute("title");
    return;
  }
  el.textContent = `⚠ ${issues.length} footnote/citation issue${issues.length > 1 ? "s" : ""}`;
  el.title = issues.join("\n");
}

// ── Image paste / drop ───────────────────────────────────────────────────────
// Paste an image, or drop an image file on the text, and it is queued for the
// next save and referenced at the caret as `![](images/<name>)`.
function wireImageUpload(body, h) {
  const add = async (blob, opts) => {
    const folder = h.getFolder?.();
    if (!folder) { h.flash?.("add a title before adding images"); return; }
    const res = await addImageToQueue(blob, folder, opts);
    if (res?.error) { h.flash?.(res.error); return; }
    if (res?.markdownRef) insertAtCaret(body, `![](${res.markdownRef})`);
  };

  body.addEventListener("paste", async (e) => {
    const items = Array.from(e.clipboardData?.items || [])
      .filter(i => i.kind === "file" && /^image\//.test(i.type));
    if (items.length === 0) return;   // not an image paste — let it through
    e.preventDefault();
    for (const item of items) {
      const blob = item.getAsFile();
      if (blob) await add(blob);
    }
  });

  body.addEventListener("dragover", (e) => {
    if (Array.from(e.dataTransfer?.types || []).includes("Files")) {
      e.preventDefault();
      body.classList.add("is-dropping");
    }
  });
  body.addEventListener("dragleave", () => body.classList.remove("is-dropping"));
  body.addEventListener("drop", async (e) => {
    body.classList.remove("is-dropping");
    const files = Array.from(e.dataTransfer?.files || []).filter(f => /^image\//.test(f.type));
    if (files.length === 0) return;
    e.preventDefault();
    for (const file of files) await add(file, { fromFilename: file.name });
  });
}

// Splice `text` into a textarea at the caret and announce the change.
function insertAtCaret(textarea, text) {
  const start = textarea.selectionStart;
  const end   = textarea.selectionEnd;
  const prev  = textarea.value;
  textarea.value = prev.slice(0, start) + text + prev.slice(end);
  const pos = start + text.length;
  textarea.selectionStart = textarea.selectionEnd = pos;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

// ── Spoilers ─────────────────────────────────────────────────────────────────
// The button wraps the selection in `||…||` (or unwraps it). A textarea cannot
// style part of its own text, so the grey bar over a marked stretch is drawn
// by a layer behind it: the same text in the same face and column, invisible
// except for the <mark> behind each spoiler.
function toggleSpoiler(body, h) {
  const res = toggleSpoilerMarks(body.value, body.selectionStart, body.selectionEnd);
  if (!res) { h.flash?.("select the text to mark as a spoiler"); return; }
  body.value = res.value;
  body.setSelectionRange(res.start, res.end);
  body.dispatchEvent(new Event("input", { bubbles: true }));
  body.focus();
}

function spoilerBackdropHTML(text) {
  let html = "";
  let at = 0;
  for (const [start, end] of spoilerRanges(text)) {
    html += escapeHTML(text.slice(at, start));
    html += `<mark class="write-spoiler">${escapeHTML(text.slice(start, end))}</mark>`;
    at = end;
  }
  // A trailing newline has no height of its own in a div; the space gives it one.
  return html + escapeHTML(text.slice(at)) + " ";
}

// ── Footnote / citation insert helpers ───────────────────────────────────────
// The syntax is the one the renderer parses (see src/markdown/paratext.js).

// Insert `[^N]` at the caret and append a `[^N]: ` definition at the end,
// leaving the caret on the empty definition.
function insertFootnote(body) {
  const label = nextFootnoteLabel(body.value);
  insertAtCaret(body, `[^${label}]`);

  const v = body.value;
  const needsNewline   = !/\n$/.test(v);
  const alreadyHasDefs = /(^|\n)\[\^[^\]\s]+\]:/.test(v);
  body.value = v + (needsNewline ? "\n" : "") + (alreadyHasDefs ? "" : "\n") + `[^${label}]: `;
  const end = body.value.length;
  body.setSelectionRange(end, end);
  body.dispatchEvent(new Event("input", { bubbles: true }));
  body.focus();
}

// Insert `[@key]` at the caret and add a stub row to the ::: citations block
// (creating the block if needed). Leaves the row's "Author" selected.
function insertCitation(body) {
  const key = nextCitationKey(body.value);
  insertAtCaret(body, `[@${key}]`);

  const row = `${key} | Author | Title | Year | URL`;
  let v = body.value;
  if (/(^|\n):::[ \t]*citations[ \t]*\r?\n/.test(v)) {
    v = v.replace(/(:::[ \t]*citations[ \t]*\r?\n[\s\S]*?)(\r?\n:::[ \t]*)/, `$1\n${row}$2`);
  } else {
    if (!/\n$/.test(v)) v += "\n";
    v += `\n::: citations\n${row}\n:::\n`;
  }
  body.value = v;

  const idx = body.value.indexOf(row);
  if (idx >= 0) {
    const authorStart = idx + key.length + 3;      // past "key | "
    body.setSelectionRange(authorStart, authorStart + "Author".length);
  }
  body.dispatchEvent(new Event("input", { bubbles: true }));
  body.focus();
}

function nextFootnoteLabel(text) {
  let max = 0;
  for (const m of text.matchAll(/\[\^(\d+)\]/g)) max = Math.max(max, parseInt(m[1], 10));
  return max + 1;
}

function nextCitationKey(text) {
  const keys = new Set();
  for (const m of text.matchAll(/\[@([A-Za-z0-9_.:-]+)/g)) keys.add(m[1]);
  let n = 1;
  while (keys.has(`src${n}`)) n++;
  return `src${n}`;
}

// ── Citation-key autocomplete ────────────────────────────────────────────────
// Typing `[@` offers the keys defined in the ::: citations block. Arrow keys
// move; Enter/Tab accept; Esc dismisses; click selects.
function wireCitationAutocomplete(container, body) {
  const list = container.querySelector(".write-complete");
  if (!list) return;
  let items = [];
  let index = -1;

  const hide = () => { list.hidden = true; list.innerHTML = ""; items = []; index = -1; };

  const partial = () => {
    const before = body.value.slice(0, body.selectionStart);
    const m = /\[@([A-Za-z0-9_.:-]*)$/.exec(before);
    return m ? m[1] : null;
  };

  const definedKeys = () => {
    const keys = [];
    const block = /(?:^|\n):::[ \t]*citations[ \t]*\r?\n([\s\S]*?)\r?\n:::/.exec(body.value);
    if (block) {
      for (const line of block[1].split(/\r?\n/)) {
        const k = line.split("|")[0]?.trim();
        if (k) keys.push(k);
      }
    }
    return [...new Set(keys)];
  };

  const refresh = () => {
    const p = partial();
    if (p === null) { hide(); return; }
    const cands = definedKeys().filter(k => k.startsWith(p));
    if (!cands.length) { hide(); return; }
    items = cands;
    index = 0;
    list.innerHTML = cands.map((k, i) =>
      `<li data-key="${escapeAttr(k)}" class="${i === 0 ? "is-active" : ""}">${escapeHTML(k)}</li>`
    ).join("");
    list.hidden = false;
  };

  const accept = (key) => {
    if (!key) { hide(); return; }
    const pos    = body.selectionStart;
    const before = body.value.slice(0, pos);
    const after  = body.value.slice(pos);
    const m = /\[@([A-Za-z0-9_.:-]*)$/.exec(before);
    if (!m) { hide(); return; }
    const start  = pos - m[1].length;               // just after "[@"
    const insert = key + "]";
    body.value = before.slice(0, start) + insert + after;
    const caret = start + insert.length;
    body.setSelectionRange(caret, caret);
    hide();
    body.dispatchEvent(new Event("input", { bubbles: true }));
    body.focus();
  };

  const move = (delta) => {
    const lis = Array.from(list.querySelectorAll("li"));
    if (!lis.length) return;
    lis[index]?.classList.remove("is-active");
    index = (index + delta + lis.length) % lis.length;
    lis[index].classList.add("is-active");
    lis[index].scrollIntoView({ block: "nearest" });
  };

  body.addEventListener("input", refresh);
  body.addEventListener("keydown", (e) => {
    if (list.hidden) return;
    if (e.key === "ArrowDown")    { e.preventDefault(); move(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); accept(items[index]); }
    else if (e.key === "Escape")  { e.preventDefault(); hide(); }
  });
  body.addEventListener("blur", () => setTimeout(hide, 120));
  // mousedown (not click) so selection lands before the textarea's blur fires.
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-key]");
    if (!li) return;
    e.preventDefault();
    accept(li.dataset.key);
  });
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function escapeHTML(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function escapeAttr(s) { return escapeHTML(s); }
