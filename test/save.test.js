// The automatic versioning rules (src/admin/lib/save.js → planSave).
import { test } from "node:test";
import assert from "node:assert/strict";
import { planSave, blankDraft, draftFromPost, isDirty, uniqueSlug, dateFromISO } from "../src/admin/lib/save.js";
import { autoBump } from "../src/admin/lib/version.js";
import { nextId } from "../src/lib/id.js";
import { siteVersion } from "../src/lib/site-version.js";

const LONG = Array.from({ length: 100 }, (_, i) => `word${i}`).join(" ");

function savedPost(over = {}) {
  return {
    id: "ENT-2026-007", version: "1.0.0", slug: "a-film", title: "A Film",
    created: dateFromISO("2026-11-20"), revised: null, published: dateFromISO("2026-11-20"),
    medium: "film", visibility: "public", history: null,
    subjects: [], links: [], series: null, epigraph: null, body: LONG,
    ...over,
  };
}

test("new entry needs a title", () => {
  const d = blankDraft("ENT-2026-007", "2026-11-27");
  d.body = "some thoughts";
  assert.equal(planSave(d, null).error, "add a title first");
});

test("new draft: 1.0.0, slug from title, no history file", () => {
  const d = { ...blankDraft("ENT-2026-007", "2026-11-27"), title: "The Thing (1982)", body: "Cold." };
  const plan = planSave(d, null, { today: "2026-11-27", takenSlugs: [] });
  assert.equal(plan.data.version, "1.0.0");
  assert.equal(plan.data.slug, "thing-1982");
  assert.equal(plan.data.visibility, "draft");
  assert.equal(plan.data.published, null);
  assert.equal(plan.files.length, 1);
  assert.equal(plan.files[0].filePath, "src/content/posts/ENT-2026-007-thing-1982/post.md");
  assert.match(plan.files[0].content, /^---\nid: ENT-2026-007\nversion: 1\.0\.0\n/);
  assert.doesNotMatch(plan.files[0].content, /status|kind|register|confidence/);
  assert.equal(plan.label, "draft");
});

test("slug collisions get a suffix", () => {
  assert.equal(uniqueSlug("heat", ["heat", "heat-2"]), "heat-3");
});

test("draft edits never move the version", () => {
  const saved = savedPost({ visibility: "draft", published: null });
  const d = { ...draftFromPost(saved), body: "entirely different text now" };
  const plan = planSave(d, saved, { today: "2026-11-27" });
  assert.equal(plan.data.version, "1.0.0");
  assert.equal(plan.history, null);
  assert.equal(plan.data.revised, null);
});

test("publishing a draft stamps published, keeps the version", () => {
  const saved = savedPost({ visibility: "draft", published: null });
  const d = { ...draftFromPost(saved), visibility: "public" };
  const plan = planSave(d, saved, { today: "2026-11-27" });
  assert.equal(plan.label, "published");
  assert.equal(plan.data.version, "1.0.0");
  assert.equal(plan.data.published.toISOString().slice(0, 10), "2026-11-27");
});

test("small public edit on a later day: patch + snapshot", () => {
  const saved = savedPost();
  const d = { ...draftFromPost(saved), body: LONG.replace("word5 ", "wordFIVE ") };
  const plan = planSave(d, saved, { today: "2026-11-27", history: { id: saved.id, versions: [] } });
  assert.equal(plan.label, "patch");
  assert.equal(plan.data.version, "1.0.1");
  assert.equal(plan.data.revised.toISOString().slice(0, 10), "2026-11-27");
  assert.equal(plan.history.versions.length, 1);
  assert.deepEqual(
    { v: plan.history.versions[0].version, c: plan.history.versions[0].category, r: plan.history.versions[0].revised },
    { v: "1.0.0", c: "initial", r: "2026-11-20" });
  assert.equal(plan.history.versions[0].body, LONG);
  assert.equal(plan.files.length, 2);
  assert.equal(plan.files[1].filePath, "src/content/history/ENT-2026-007.json");
});

test("large public edit: minor", () => {
  const saved = savedPost();
  const d = { ...draftFromPost(saved), body: LONG + " " + Array.from({ length: 40 }, (_, i) => `new${i}`).join(" ") };
  const plan = planSave(d, saved, { today: "2026-11-27" });
  assert.equal(plan.label, "minor");
  assert.equal(plan.data.version, "1.1.0");
});

test("same-day public edit folds into the day", () => {
  const saved = savedPost({ published: dateFromISO("2026-11-27"), created: dateFromISO("2026-11-27") });
  const d = { ...draftFromPost(saved), body: LONG + " and a fixed typo" };
  const plan = planSave(d, saved, { today: "2026-11-27" });
  assert.equal(plan.label, "same day");
  assert.equal(plan.data.version, "1.0.0");
  assert.equal(plan.history, null);
});

test("major revision is by hand, and overrides the same-day fold", () => {
  const saved = savedPost({ published: dateFromISO("2026-11-27") });
  const d = { ...draftFromPost(saved), body: LONG + " rethought", major: true };
  const plan = planSave(d, saved, { today: "2026-11-27" });
  assert.equal(plan.data.version, "2.0.0");
  assert.equal(plan.label, "major");
});

test("changing only the medium moves nothing", () => {
  const saved = savedPost();
  const d = { ...draftFromPost(saved), medium: "tv" };
  const plan = planSave(d, saved, { today: "2026-12-01" });
  assert.equal(plan.label, "details");
  assert.equal(plan.data.version, "1.0.0");
  assert.equal(plan.data.revised, null);
  assert.match(plan.files[0].content, /\nmedium: tv\n/);
});

test("prior category is inferred from the history", () => {
  const saved = savedPost({ version: "1.1.0", revised: dateFromISO("2026-11-22") });
  const history = { id: saved.id, versions: [{ version: "1.0.0", category: "initial", revised: "2026-11-20", words: 100, body: "x" }] };
  const d = { ...draftFromPost(saved), body: LONG.replace("word9 ", "nine ") };
  const plan = planSave(d, saved, { today: "2026-11-27", history });
  assert.equal(plan.history.versions.length, 2);
  assert.equal(plan.history.versions[1].category, "minor");
  assert.equal(plan.data.version, "1.1.1");
});

test("isDirty", () => {
  const saved = savedPost();
  assert.equal(isDirty(draftFromPost(saved), saved), false);
  assert.equal(isDirty({ ...draftFromPost(saved), title: "A Film!" }, saved), true);
  assert.equal(isDirty(blankDraft("ENT-2026-008"), null), false);
});

test("autoBump threshold", () => {
  assert.equal(autoBump(LONG, LONG.replace("word1 ", "one ")), "patch");
  assert.equal(autoBump("short one", "completely other words here"), "minor");
});

test("ids: one prefix, numbering continues past old ones", () => {
  assert.equal(nextId(2026, ["ESS-2026-000", "FRG-2026-005", "FRG-2026-006"]), "ENT-2026-007");
  assert.equal(nextId(2027, ["FRG-2026-006"]), "ENT-2027-001");
});

test("site version is era.count of public entries since the era began", () => {
  const cfg = { era: 2, since: "2026-11-27" };
  const posts = [
    { visibility: "public", created: dateFromISO("2026-05-16") },
    { visibility: "draft",  created: dateFromISO("2026-11-28") },
  ];
  assert.equal(siteVersion(posts, cfg), "2.0");
  posts.push({ visibility: "public", created: dateFromISO("2026-11-27") });
  assert.equal(siteVersion(posts, cfg), "2.1");
});
