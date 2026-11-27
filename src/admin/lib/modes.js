// ── Admin mode engine ────────────────────────────────────────────────────────
// Vim-style modal navigation for the admin. Same panes and keys as the public
// site (b / r / m), plus the few that write:
//
//   normal   — b/r/m switch focused pane. j/k navigate Browse, Enter opens.
//              `n` new entry. `i` edit the open entry. `:` command. `?` help.
//   insert   — an editable field has focus; keys flow to it. Esc → normal.
//   command  — the statusbar's state row becomes an input: `:w`, `:q`, `:new`,
//              `:e <id>`, `:era <n>`.
//
// Ctrl/Cmd+S saves from anywhere.
//
// Auto-transitions: focusing any editable input flips NORMAL → INSERT;
// blurring takes INSERT → NORMAL. The COMMAND-mode input is excluded.

import {
  rerenderKeymap,
  toggleHelp,
  closeHelp,
  isHelpOpen,
} from "../../shell/render-shell.js";

let mode              = "normal";
let focusedPane       = "b";
let handlers          = {};
let listenersAttached = false;

function isMobile() {
  return window.matchMedia("(max-width: 700px)").matches;
}

// ── Init ─────────────────────────────────────────────────────────────────────
/**
 *   handlers = {
 *     onBrowseNav('up'|'down'|'open'),
 *     onNew():            start a new entry
 *     onEdit():           edit the open entry
 *     onSave():           save the open entry
 *     onQ():              close the open entry
 *     onE(arg):           :e <id|slug>
 *     onEra(arg):         :era <n>
 *     onEscapeInsert(el): Esc pressed inside an editable field
 *     onReset():          Esc pressed in normal mode
 *   }
 */
export function initModes(h = {}) {
  handlers = h;
  if (listenersAttached) return;
  listenersAttached = true;
  document.addEventListener("keydown",  onKeyDown, true);
  document.addEventListener("focusin",  onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("mousedown", onMouseDown);
  wirePaneFocus();
  setFocusedPane(focusedPane);
  // A field may already hold focus (a new entry opened straight from the URL).
  setMode(!isMobile() && isUserEditable(document.activeElement) ? "insert" : "normal");
}

function wirePaneFocus() {
  document.querySelectorAll(".shell-pane[data-pane]").forEach((pane) => {
    pane.addEventListener("mousedown", () => {
      const key = pane.dataset.pane;
      if (key) setFocusedPane(key);
    });
  });
}

// ── Auto-transitions on focus ────────────────────────────────────────────────
function onFocusIn(e) {
  if (isMobile()) return;
  if (mode === "command") return;
  if (isUserEditable(e.target)) setMode("insert");
}

function onFocusOut(e) {
  if (isMobile()) return;
  if (mode === "command") return;
  if (isUserEditable(e.target)) {
    queueMicrotask(() => {
      if (!isUserEditable(document.activeElement) && mode === "insert") {
        setMode("normal");
      }
    });
  }
}

// ── Keydown ──────────────────────────────────────────────────────────────────
function onKeyDown(e) {
  // Save from anywhere, any mode, any screen size.
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "s") {
    e.preventDefault();
    handlers.onSave?.();
    return;
  }

  if (isMobile()) return;

  // Inside a non-command editable, leave keys alone.
  if (isEditable(e.target) && !e.target.classList.contains("shell-cmd-input")) {
    // Esc drops INSERT and returns to NORMAL by blurring — unless the
    // citation autocomplete is open, in which case Esc belongs to it.
    if (mode === "insert" && e.key === "Escape") {
      if (document.querySelector(".write-complete:not([hidden])")) return;
      const el = e.target;
      el.blur();
      e.preventDefault();
      handlers.onEscapeInsert?.(el);
    }
    return;
  }

  if (mode === "command") {
    return onCommandKey(e);
  }

  // Normal mode
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  if (e.key === "?") {
    toggleHelp();
    e.preventDefault();
    return;
  }

  // Esc — close the overlay if open; otherwise reset (close a diff) and
  // return focus to Browse.
  if (e.key === "Escape") {
    e.preventDefault();
    if (isHelpOpen()) { closeHelp(); return; }
    clearErrorFlash();
    handlers.onReset?.();
    setFocusedPane("b");
    return;
  }

  if (e.key === "b" || e.key === "r" || e.key === "m") {
    setFocusedPane(e.key);
    e.preventDefault();
    return;
  }

  if (e.key === "n") { handlers.onNew?.();  e.preventDefault(); return; }
  if (e.key === "i") { handlers.onEdit?.(); e.preventDefault(); return; }

  if (focusedPane === "b") {
    if (e.key === "j" || e.key === "ArrowDown") {
      handlers.onBrowseNav?.("down");
      e.preventDefault();
      return;
    }
    if (e.key === "k" || e.key === "ArrowUp") {
      handlers.onBrowseNav?.("up");
      e.preventDefault();
      return;
    }
    if (e.key === "Enter") {
      handlers.onBrowseNav?.("open");
      e.preventDefault();
      return;
    }
  }

  if (e.key === ":") {
    enterCommandMode();
    e.preventDefault();
  }
}

// ── Command mode ─────────────────────────────────────────────────────────────
function enterCommandMode() {
  setMode("command");
  const stateRow = document.querySelector(".shell-statusbar-state");
  if (!stateRow) return;
  stateRow.innerHTML = `
    <span class="shell-status-state shell-status-state--command">
      <span class="shell-cmd-prompt">:</span><input class="shell-cmd-input" type="text" autocomplete="off" spellcheck="false">
    </span>
    <span class="shell-status-mode shell-status-mode--command" id="shell-status-mode">-- COMMAND --</span>
    <span class="shell-status-time" id="shell-status-time"></span>
  `;
  stateRow.querySelector(".shell-cmd-input").focus();
}

function exitCommandMode() {
  setMode("normal");
  const stateRow = document.querySelector(".shell-statusbar-state");
  if (!stateRow) return;
  stateRow.innerHTML = `
    <span class="shell-status-state" id="shell-status-state">⏵ ready</span>
    <span class="shell-status-mode  shell-status-mode--normal" id="shell-status-mode">-- NORMAL --</span>
    <span class="shell-status-time"  id="shell-status-time"></span>
  `;
}

function onCommandKey(e) {
  const input = e.target;
  if (e.key === "Escape") {
    e.preventDefault();
    exitCommandMode();
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    const raw = input.value.trim();
    exitCommandMode();
    executeCommand(raw);
    return;
  }
  if (e.key === "Backspace" && input.value === "") {
    e.preventDefault();
    exitCommandMode();
  }
}

function executeCommand(raw) {
  if (!raw) return;
  const [name, ...rest] = raw.split(/\s+/);
  const arg = rest.join(" ");
  switch (name) {
    case "w":      handlers.onSave?.(); break;
    case "q":      handlers.onQ?.(); break;
    case "new":    handlers.onNew?.(); break;
    case "e":      if (arg) handlers.onE?.(arg); break;
    case "era":    handlers.onEra?.(arg); break;
    default:       flashStatus(`not a command: ${name}`);
  }
}

// ── Status flashes ───────────────────────────────────────────────────────────
// One cancelable timer; resets to the canonical resting text "⏵ ready".
// `flashStatus` is for problems (red, "! "); `flashNote` is for news.
let flashTimer = null;

function flash(msg, isError) {
  if (flashTimer) clearTimeout(flashTimer);
  // Defer one tick so the message lands in the rebuilt #shell-status-state
  // if command mode has just exited.
  flashTimer = setTimeout(() => {
    const el = document.getElementById("shell-status-state");
    if (!el) { flashTimer = null; return; }
    el.textContent = `${isError ? "!" : "⏵"} ${msg}`;
    el.classList.toggle("shell-status-state--error", isError);
    flashTimer = setTimeout(() => {
      el.textContent = "⏵ ready";
      el.classList.remove("shell-status-state--error");
      flashTimer = null;
    }, isError ? 3000 : 2500);
  }, 0);
}

export function flashStatus(msg) { flash(msg, true); }
export function flashNote(msg)   { flash(msg, false); }

export function clearErrorFlash() {
  if (flashTimer) { clearTimeout(flashTimer); flashTimer = null; }
  const el = document.getElementById("shell-status-state");
  if (el && el.classList.contains("shell-status-state--error")) {
    el.classList.remove("shell-status-state--error");
    el.textContent = "⏵ ready";
  }
}

// ── Setters ──────────────────────────────────────────────────────────────────
export function setMode(m) {
  mode = m;
  const chip = document.getElementById("shell-status-mode");
  if (chip) {
    chip.textContent = `-- ${m.toUpperCase()} --`;
    chip.className   = "shell-status-mode shell-status-mode--" + m;
  }
  rerenderKeymap();
}

export function setFocusedPane(key) {
  focusedPane = key;
  // If the target pane is collapsed, expand it before focusing.
  const targetPane = document.getElementById(`pane-${key}`);
  if (targetPane?.classList.contains("is-collapsed")) {
    targetPane.click();
  }
  document.querySelectorAll(".shell-pane").forEach((p) => {
    p.classList.toggle("is-focused", p.dataset.pane === key);
  });
  rerenderKeymap();
}

export function getMode()        { return mode; }
export function getFocusedPane() { return focusedPane; }

// Clicking outside the command bar cancels command mode.
function onMouseDown(e) {
  if (mode !== "command") return;
  if (e.target.closest(".shell-cmd-input")) return;
  exitCommandMode();
}

// ── Helpers ──────────────────────────────────────────────────────────────────
function isEditable(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") {
    const t = (el.type || "").toLowerCase();
    return ["text", "search", "email", "url", "tel", "number", "password", "date", ""].includes(t);
  }
  return false;
}

function isUserEditable(el) {
  return isEditable(el) && !el.classList.contains("shell-cmd-input");
}
