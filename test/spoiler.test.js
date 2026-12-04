// Tests for src/markdown/spoiler.js — run with `npm test` (node --test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Marked } from "marked";
import { spoilerExtension, spoilerRanges, toggleSpoilerMarks } from "../src/markdown/spoiler.js";

const render = (body) => {
  const m = new Marked({ gfm: true });
  m.use({ extensions: [spoilerExtension] });
  return m.parse(body);
};
const BAR = (inner) => `<span class="spoiler"><span class="spoiler-text">${inner}</span></span>`;

test("render: ||text|| becomes a bar, with markdown inside", () => {
  assert.equal(render("It ends when ||the *house* wins||.").trim(),
    `<p>It ends when ${BAR("the <em>house</em> wins")}.</p>`);
});

test("render: two spoilers in one paragraph stay separate", () => {
  assert.equal(render("||a|| and ||b||").trim(), `<p>${BAR("a")} and ${BAR("b")}</p>`);
});

test("render: left alone — spaced pipes, code, and across a blank line", () => {
  assert.ok(!render("a || b || c").includes("spoiler"));
  assert.ok(!render("`||x||`").includes("spoiler"));
  assert.ok(!render("||one\n\ntwo||").includes("spoiler"));
});

test("render: a GFM table still parses", () => {
  assert.ok(render("| a | b |\n|---|---|\n| 1 | 2 |").includes("<table>"));
});

test("ranges: cover the marks", () => {
  assert.deepEqual(spoilerRanges("x ||yy|| z"), [[2, 8]]);
});

test("toggle: wraps the selection, trimming stray spaces", () => {
  const r = toggleSpoilerMarks("he dies at the end", 2, 8);   // " dies "
  assert.equal(r.value, "he ||dies|| at the end");
  assert.equal(r.value.slice(r.start, r.end), "||dies||");
});

test("toggle: unwraps, whether or not the marks are selected", () => {
  assert.equal(toggleSpoilerMarks("he ||dies|| now", 3, 11).value, "he dies now");
  assert.equal(toggleSpoilerMarks("he ||dies|| now", 5, 9).value,  "he dies now");
});

test("toggle: several paragraphs are marked one by one", () => {
  const v = "one\n\ntwo";
  assert.equal(toggleSpoilerMarks(v, 0, v.length).value, "||one||\n\n||two||");
});

test("toggle: nothing selected → null", () => {
  assert.equal(toggleSpoilerMarks("abc", 1, 1), null);
  assert.equal(toggleSpoilerMarks("a   b", 1, 4), null);
});
