// ── Vite plugin: virtual:public-history ──────────────────────────────────────
// Version history is private by default: the files under src/content/history/
// are NOT globbed into the site. This plugin builds a virtual module holding
// only the histories of entries that are public AND carry `history: public`
// in their front-matter. The public site imports it; nothing else ships.
//
//   import publicHistory from "virtual:public-history";
//   // → { "ENT-2026-007": { id, versions: [...] }, … }
//
// The admin does not use this module. It fetches history per entry from
// /api/history, which sits behind the passkey session.

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { parseFrontMatter } from "../src/lib/front-matter.js";

const POSTS_DIR   = "src/content/posts";
const HISTORY_DIR = "src/content/history";
const VIRTUAL_ID  = "virtual:public-history";
const RESOLVED_ID = "\0" + VIRTUAL_ID;

export function publicHistoryPlugin() {
  return {
    name: "public-history",
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID;
    },
    // Dev only: when a post or a history file changes, rebuild the module so a
    // switch of `history: public` shows up on the next load.
    handleHotUpdate({ file, server }) {
      if (!file.includes(`/${POSTS_DIR}/`) && !file.includes(`/${HISTORY_DIR}/`)) return;
      const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
      if (mod) server.moduleGraph.invalidateModule(mod);
    },
    load(id) {
      if (id !== RESOLVED_ID) return;
      const root     = process.cwd();
      const postsDir = resolve(root, POSTS_DIR);
      const out      = {};

      let folders = [];
      try { folders = readdirSync(postsDir); } catch { /* no posts yet */ }

      for (const name of folders) {
        const postFile = join(postsDir, name, "post.md");
        if (!existsSync(postFile)) continue;
        this.addWatchFile(postFile);
        const { data } = parseFrontMatter(readFileSync(postFile, "utf8"));
        if (!data?.id) continue;
        if (data.visibility !== "public" || data.history !== "public") continue;

        const histFile = resolve(root, HISTORY_DIR, `${data.id}.json`);
        if (!existsSync(histFile)) continue;
        this.addWatchFile(histFile);
        try {
          out[data.id] = JSON.parse(readFileSync(histFile, "utf8"));
        } catch (e) {
          this.warn(`history for ${data.id} failed to parse (${e.message}) — skipped`);
        }
      }
      return `export default ${JSON.stringify(out)};`;
    },
  };
}
