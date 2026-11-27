// ── Marginalia (admin) ───────────────────────────────────────────────────────
// The right pane. Top to bottom:
//
//   save            the one action, and whether there is anything to save
//   medium, state   the two choices an entry asks for
//   reader rows     exactly what the public Marginalia will show
//   admin rows      id, slug, version — never shown to readers
//   history         every version (click one for its diff) and whether
//                   readers may see it
//   more            everything optional, folded away
//
// Chips re-render the pane; text fields report their value and are left alone
// so typing never loses focus.

import { publicRows, renderParatext, formatDate } from "../../public/views/marginalia.js";
import { MEDIUM } from "../../lib/vocabularies.js";

/**
 * @param {HTMLElement} container
 * @param {Object|null} ctx   null → nothing open
 *   ctx = {
 *     draft, saved, preview,           working draft / saved post / preview post
 *     dirty, busy, moreOpen,
 *     versions,                        undefined = loading, [] = none, [...] = snapshots
 *     activeVersion,                   key of the diff being shown, or null
 *     onChange(patch, rerender),       update the working draft
 *     onSave(), onDelete(), onToggleMore(),
 *     onVersionSelect(key),            "current" or a semver; same key again closes
 *   }
 */
export function renderAdminMarginalia(container, ctx) {
  if (!container) return;

  if (!ctx) {
    container.innerHTML = `
      <div class="marginalia-empty">
        nothing open
        <span class="marginalia-empty-sub">— details appear here</span>
      </div>
    `;
    return;
  }

  const { draft, saved, preview } = ctx;
  const isPublic  = draft.visibility === "public";
  const wasPublic = saved?.visibility === "public";

  // ── The one action ─────────────────────────────────────────────────────────
  let saveLabel;
  if (isPublic)       saveLabel = wasPublic ? "save" : "publish";
  else                saveLabel = wasPublic ? "unpublish" : "save draft";
  let stateText = "";
  if (ctx.busy)        stateText = "saving…";
  else if (ctx.dirty)  stateText = "unsaved changes";
  else if (saved)      stateText = "saved";

  // ── Rows ───────────────────────────────────────────────────────────────────
  const rows = [];

  rows.push(["medium", chips("medium", MEDIUM, draft.medium)]);
  rows.push(["state",  chips("visibility", ["draft", "public"], draft.visibility)]);

  // What readers will see (minus medium, already shown as chips above).
  for (const r of publicRows(preview)) if (r[0] !== "medium") rows.push(r);

  // Admin only.
  rows.push(["id",   `<span class="adm-dim">${escapeHTML(draft.id)}</span>`]);
  rows.push(["slug", `<span class="adm-dim">${escapeHTML(saved?.slug || draft.slug || "set on first save")}</span>`]);

  if (saved) rows.push(["version", `<span class="adm-dim">v${escapeHTML(saved.version)}</span>`]);

  // History gets a block of its own under the rows: the list of versions
  // (each opens its diff in Read) and whether readers may see it.
  const history = !saved ? "" : `
    <section class="marginalia-apparatus">
      <h3 class="marginalia-apparatus-head">history</h3>
      <div class="adm-versions">${versionsHtml(ctx)}</div>
      <div class="adm-history-switch">
        <span class="adm-dim">to readers</span>
        ${chips("history", ["hidden", "shown"], draft.history === "public" ? "shown" : "hidden")}
      </div>
    </section>
  `;

  // ── More ───────────────────────────────────────────────────────────────────
  const more = `
    <div class="adm-more"${ctx.moreOpen ? "" : " hidden"}>
      ${field("subjects", "subjects", `<input class="adm-input" data-field="subjects" type="text" value="${escapeAttr((draft.subjects || []).join(", "))}" placeholder="comma-separated">`)}
      ${field("links", "links", `<textarea class="adm-input" data-field="links" rows="2" placeholder="one entry id per line">${escapeHTML((draft.links || []).join("\n"))}</textarea>`)}
      ${field("series", "series", `<input class="adm-input" data-field="series" type="text" value="${escapeAttr(draft.series || "")}">`)}
      ${field("epigraph", "epigraph", `<textarea class="adm-input" data-field="epigraph" rows="2">${escapeHTML(draft.epigraph || "")}</textarea>`)}
      ${field("written", "written", `<input class="adm-input" data-field="created" type="text" inputmode="numeric" value="${escapeAttr(draft.created || "")}" placeholder="YYYY-MM-DD">`)}
      ${saved && wasPublic ? `
        <label class="adm-check">
          <input type="checkbox" data-field="major"${draft.major ? " checked" : ""}>
          next save is a major revision
        </label>` : ""}
      <div class="adm-delete" id="adm-delete">
        <button type="button" class="adm-delete-btn" id="adm-delete-btn">${saved ? "delete entry" : "discard"}</button>
      </div>
    </div>
  `;

  container.innerHTML = `
    <div class="adm-actions">
      <button type="button" class="adm-save" id="adm-save"${ctx.busy || (!ctx.dirty && saved) ? " disabled" : ""}>${saveLabel}</button>
      <span class="adm-state${ctx.dirty && !ctx.busy ? " is-dirty" : ""}" id="adm-state">${stateText}</span>
    </div>
    <dl class="marginalia">
      ${rows.map(([k, v]) => `
        <div class="marginalia-row">
          <dt class="marginalia-key">${escapeHTML(k)}</dt>
          <dd class="marginalia-val">${v}</dd>
        </div>
      `).join("")}
    </dl>
    ${history}
    <button type="button" class="adm-more-toggle" id="adm-more-toggle" aria-expanded="${ctx.moreOpen ? "true" : "false"}">${ctx.moreOpen ? "▾" : "▸"} more</button>
    ${more}
    ${renderParatext(preview)}
  `;

  // ── Wiring ─────────────────────────────────────────────────────────────────
  container.querySelector("#adm-save").addEventListener("click", () => ctx.onSave?.());
  container.querySelector("#adm-more-toggle").addEventListener("click", () => ctx.onToggleMore?.());

  container.querySelectorAll(".adm-chip").forEach(btn => {
    btn.addEventListener("click", () => {
      const group = btn.dataset.group;
      const value = btn.dataset.value;
      if (group === "medium") {
        // Clicking the active medium clears it — an entry may have none.
        ctx.onChange?.({ medium: draft.medium === value ? null : value }, true);
      } else if (group === "visibility") {
        ctx.onChange?.({ visibility: value }, true);
      } else if (group === "history") {
        ctx.onChange?.({ history: value === "shown" ? "public" : null }, true);
      }
    });
  });

  container.querySelectorAll(".adm-input, .adm-check input").forEach(el => {
    const report = () => {
      const f = el.dataset.field;
      if (f === "subjects")      ctx.onChange?.({ subjects: el.value.split(",").map(s => s.trim()).filter(Boolean) }, false);
      else if (f === "links")    ctx.onChange?.({ links: el.value.split("\n").map(s => s.trim()).filter(Boolean) }, false);
      else if (f === "series")   ctx.onChange?.({ series: el.value.trim() || null }, false);
      else if (f === "epigraph") ctx.onChange?.({ epigraph: el.value.trim() || null }, false);
      else if (f === "major")    ctx.onChange?.({ major: el.checked }, false);
      else if (f === "created") {
        const ok = isValidISODate(el.value.trim());
        el.classList.toggle("is-invalid", !ok);
        if (ok) ctx.onChange?.({ created: el.value.trim() }, false);
      }
    };
    el.addEventListener("input", report);
    el.addEventListener("change", report);
  });

  container.querySelectorAll(".marginalia-version").forEach(a => {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      ctx.onVersionSelect?.(a.dataset.version);
    });
  });

  wireDelete(container, ctx);
}

/** Update only the save button and status line (after a text-field change). */
export function paintSaveState(container, { dirty, busy, saved }) {
  const btn   = container.querySelector("#adm-save");
  const state = container.querySelector("#adm-state");
  if (btn)   btn.disabled = !!busy || (!dirty && !!saved);
  if (state) {
    state.textContent = busy ? "saving…" : dirty ? "unsaved changes" : saved ? "saved" : "";
    state.classList.toggle("is-dirty", !!dirty && !busy);
  }
}

// ── Pieces ───────────────────────────────────────────────────────────────────
function chips(group, values, active) {
  return `<span class="adm-chips">${values.map(v =>
    `<button type="button" class="adm-chip${v === active ? " is-active" : ""}" data-group="${group}" data-value="${escapeAttr(v)}" aria-pressed="${v === active}">${escapeHTML(v)}</button>`
  ).join("")}</span>`;
}

function field(key, label, control) {
  return `
    <label class="adm-field">
      <span class="adm-field-label">${escapeHTML(label)}</span>
      ${control}
    </label>
  `;
}

// Newest first: the live version (keyed `current`), then each snapshot.
function versionsHtml(ctx) {
  const { saved, versions, activeVersion } = ctx;
  if (versions === undefined) return `<span class="adm-dim">loading…</span>`;
  if (!versions.length)       return `<span class="adm-dim">no earlier versions</span>`;
  const entries = [
    { key: "current", version: saved.version, category: "current", revised: formatDate(saved.revised) },
    ...versions.slice().reverse(),
  ];
  return entries.map(v => {
    const key = v.key || v.version;
    const cls = "marginalia-version" + (key === activeVersion ? " is-active" : "");
    return `<a class="${cls}" data-version="${escapeAttr(key)}" href="#">` +
           `v${escapeHTML(v.version)}` +
           (v.revised ? ` · ${escapeHTML(String(v.revised).slice(2))}` : "") +
           ` · ${escapeHTML(v.category || "patch")}</a>`;
  }).join("<br>");
}

// Deleting a saved entry asks for its slug to be retyped. Discarding a new,
// never-saved entry is one click.
function wireDelete(container, ctx) {
  const box = container.querySelector("#adm-delete");
  const btn = container.querySelector("#adm-delete-btn");
  if (!box || !btn) return;

  btn.addEventListener("click", () => {
    if (!ctx.saved) { ctx.onDelete?.(); return; }
    const slug = ctx.saved.slug;
    box.innerHTML = `
      <span class="adm-delete-prompt">type <code>${escapeHTML(slug)}</code> to delete</span>
      <input type="text" class="adm-input" id="adm-delete-slug" autocomplete="off"
             autocapitalize="off" spellcheck="false" aria-label="retype the slug to confirm deletion">
      <span class="adm-delete-row">
        <button type="button" class="adm-delete-btn" id="adm-delete-go" disabled>delete</button>
        <button type="button" class="adm-chip" id="adm-delete-cancel">cancel</button>
      </span>
    `;
    const input = box.querySelector("#adm-delete-slug");
    const go    = box.querySelector("#adm-delete-go");
    const matches = () => input.value.trim() === slug;
    input.addEventListener("input", () => { go.disabled = !matches(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && matches()) { e.preventDefault(); ctx.onDelete?.(); }
    });
    go.addEventListener("click", () => { if (matches()) ctx.onDelete?.(); });
    box.querySelector("#adm-delete-cancel").addEventListener("click", () => ctx.onToggleMore?.(true));
    input.focus();
  });
}

function isValidISODate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function escapeHTML(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function escapeAttr(s) { return escapeHTML(s); }
