// ── Spoilers ─────────────────────────────────────────────────────────────────
// A stretch of text the reader has to ask for. Marked in the body, so it is
// versioned and diffed with everything else:
//
//   The film ends when ||the narrator turns out to be the house||.
//
// Rules: the marks hug the text (no space just inside either `||`), and a
// spoiler stays within one paragraph. Emphasis, links and footnote markers
// work inside one.
//
// Rendered as  <span class="spoiler"><span class="spoiler-text">…</span></span>.
// The outer span is the black bar; the inner one is hidden until the reader
// chooses to see spoilers (see .spoiler in src/styles/post-body.css). Hidden
// text is `visibility: hidden`, so it cannot be selected, searched or read
// aloud while the bar is down.
//
// Three consumers:
//   spoilerExtension     marked inline extension (Read, footnotes)
//   toggleSpoilerMarks   the admin's "spoiler" button
//   spoilerRanges        the admin editor's overlay

const MARK = "||";
// Content: starts and ends on a non-space, never crosses a blank line.
const BODY = String.raw`(?=\S)((?:(?!\n[ \t]*\n)[\s\S])*?\S)`;
const SPOILER_A = new RegExp(String.raw`^\|\|${BODY}\|\|`);
const SPOILER_G = new RegExp(String.raw`\|\|${BODY}\|\|`, "g");

export const spoilerExtension = {
  name: "spoiler",
  level: "inline",
  start(src) { const i = src.indexOf(MARK); return i < 0 ? undefined : i; },
  tokenizer(src) {
    const m = SPOILER_A.exec(src);
    if (!m) return undefined;
    return { type: "spoiler", raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
  },
  renderer(token) {
    return `<span class="spoiler"><span class="spoiler-text">` +
           this.parser.parseInline(token.tokens) +
           `</span></span>`;
  },
};

/** Character ranges `[start, end)` of every spoiler in `text`, marks included. */
export function spoilerRanges(text) {
  const out = [];
  for (const m of String(text ?? "").matchAll(SPOILER_G)) {
    out.push([m.index, m.index + m[0].length]);
  }
  return out;
}

/**
 * Mark the selection `[start, end)` of `value` as a spoiler, or unmark it if
 * it already is one. A selection that runs over several paragraphs is marked
 * paragraph by paragraph. Returns the new text and the new selection, or null
 * when there is nothing selected.
 *
 * @returns {{ value:string, start:number, end:number } | null}
 */
export function toggleSpoilerMarks(value, start, end) {
  const text = String(value ?? "");
  // Pull the selection in off any surrounding whitespace so the marks hug.
  while (start < end && /\s/.test(text[start]))   start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (start >= end) return null;

  const sel = text.slice(start, end);
  const splice = (a, b, insert) => ({
    value: text.slice(0, a) + insert + text.slice(b),
    start: a,
    end:   a + insert.length,
  });

  // Already a spoiler, marks inside the selection: ||like this||
  if (sel.length > 4 && sel.startsWith(MARK) && sel.endsWith(MARK)) {
    return splice(start, end, sel.slice(2, -2));
  }
  // Already a spoiler, marks just outside the selection.
  if (text.slice(start - 2, start) === MARK && text.slice(end, end + 2) === MARK) {
    return splice(start - 2, end + 2, sel);
  }

  // Mark each paragraph of the selection on its own.
  const marked = sel
    .split(/(\n[ \t]*\n\s*)/)
    .map((part, i) => {
      if (i % 2 === 1 || !part.trim()) return part;      // a gap between paragraphs
      const lead  = part.match(/^\s*/)[0];
      const trail = part.match(/\s*$/)[0];
      return lead + MARK + part.slice(lead.length, part.length - trail.length) + MARK + trail;
    })
    .join("");
  return splice(start, end, marked);
}
