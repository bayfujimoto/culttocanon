// ── Vite dev plugin: /api/commit-all and /api/history (local) ────────────────
// During `vite dev` this plugin exposes two middlewares the admin uses:
//
//   POST /api/commit-all        writes each file in the payload to disk
//   GET  /api/history?id=<ID>   reads src/content/history/<ID>.json from disk
//
// The admin uses the same endpoints in dev and in production; only the
// implementation differs. Production uses the Netlify Functions at
// netlify/functions/commit-all.js and history.js, which call the GitHub API
// instead of touching the local filesystem.
//
// Auth: the production function is gated by the passkey session cookie. This
// dev middleware is intentionally left open — it only runs under local `vite
// dev`, is never deployed, and writes to the local working tree. The passkey
// gate lives entirely at the Netlify (Edge + Function) layer.
//
// Payload shape (matches the Netlify function):
//   {
//     files: [
//       { filePath: "src/content/posts/.../post.md",  content: "---\n..." },                // text
//       { filePath: "src/content/posts/.../foo.jpg",  content: "<base64>", binary: true },  // binary
//       { filePath: "src/content/posts/ID-slug",      deleted: true, isDir: true },         // delete folder
//       { filePath: "src/content/history/ID.json",    deleted: true }                       // delete file
//     ],
//     message: "add ESS-2026-005",
//   }
//
// Deletion entries carry `deleted: true` and no content. `isDir: true` removes
// the whole post folder (markdown + images) recursively; a plain file delete
// removes just that path. Missing paths are tolerated (force).
//
// Binary file entries (typically image uploads from the body editor's paste
// or drag handlers; see src/admin/lib/image-queue.js) carry the file's bytes
// as a base64 string under `content` with `binary: true`. The middleware
// decodes them to a Buffer before writing.

import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from "fs";
import { resolve, dirname } from "path";

function readBody(req) {
  return new Promise((ok, fail) => {
    let data = "";
    req.on("data", chunk => { data += chunk; });
    req.on("end",  () => {
      try { ok(JSON.parse(data)); } catch (e) { fail(e); }
    });
    req.on("error", fail);
  });
}

// Paths the middleware has just written or removed. A save from the admin
// already updates the admin's own state, so the dev server should not answer
// it by reloading the page out from under the author (which would drop them
// out of the editor). Changes made any other way — a hand edit in a text
// editor — still hot-reload as usual.
const recentWrites = new Map();   // absolute path → time
const QUIET_MS = 3000;

function markWritten(abs) {
  recentWrites.set(abs, Date.now());
}

function wasJustWritten(file) {
  const now = Date.now();
  for (const [p, t] of recentWrites) {
    if (now - t > QUIET_MS) { recentWrites.delete(p); continue; }
    if (file === p || file.startsWith(p + "/")) return true;
  }
  return false;
}

export function githubWritePlugin() {
  return {
    name: "github-write",
    handleHotUpdate({ file }) {
      if (wasJustWritten(file)) return [];
    },
    configureServer(server) {
      server.middlewares.use("/api/history", (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const id = new URL(req.url, "http://localhost").searchParams.get("id") || "";
        if (!/^[A-Z]{3}-\d{4}-\d{3}$/.test(id)) {
          res.writeHead(400);
          res.end(JSON.stringify({ ok: false, error: "Bad or missing id" }));
          return;
        }
        try {
          const abs = resolve(process.cwd(), "src/content/history", `${id}.json`);
          const history = existsSync(abs) ? JSON.parse(readFileSync(abs, "utf8")) : null;
          res.writeHead(200);
          res.end(JSON.stringify({ ok: true, history }));
        } catch (e) {
          res.writeHead(500);
          res.end(JSON.stringify({ ok: false, error: e.message }));
        }
      });

      server.middlewares.use("/api/commit-all", async (req, res) => {
        res.setHeader("Content-Type", "application/json");

        if (req.method !== "POST") {
          res.writeHead(405);
          res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
          return;
        }

        let payload;
        try {
          payload = await readBody(req);
        } catch {
          res.writeHead(400);
          res.end(JSON.stringify({ ok: false, error: "Invalid JSON body" }));
          return;
        }

        const { files } = payload;

        if (!files?.length) {
          res.writeHead(400);
          res.end(JSON.stringify({ ok: false, error: "No files in payload" }));
          return;
        }

        try {
          const root    = process.cwd();
          const written = [];
          const removed = [];
          for (const { filePath, content, binary, deleted, isDir } of files) {
            if (!filePath) throw new Error("Each file needs a filePath");
            const abs = resolve(root, filePath);
            // Never let a crafted path escape the repo working tree.
            if (abs !== root && !abs.startsWith(root + "/")) {
              throw new Error(`Refusing path outside repo: ${filePath}`);
            }
            if (deleted) {
              // Delete a file, or an entire post folder (isDir → images too).
              // `force` makes a missing path a no-op so deleting a post with
              // no history sidecar still succeeds.
              markWritten(abs);
              rmSync(abs, { recursive: !!isDir, force: true });
              removed.push(filePath);
              continue;
            }
            if (typeof content !== "string") {
              throw new Error("Each file needs filePath and a string content");
            }
            mkdirSync(dirname(abs), { recursive: true });
            markWritten(abs);
            if (binary) {
              // Base64-decoded bytes — used for image uploads from the
              // body editor; see src/admin/lib/image-queue.js.
              const buf = Buffer.from(content, "base64");
              writeFileSync(abs, buf);
            } else {
              writeFileSync(abs, content, "utf8");
            }
            written.push(filePath);
          }
          res.writeHead(200);
          res.end(JSON.stringify({ ok: true, mode: "local", written, removed }));
        } catch (e) {
          res.writeHead(500);
          res.end(JSON.stringify({ ok: false, error: e.message }));
        }
      });
    },
  };
}
