import { defineConfig } from "vite";
import { githubWritePlugin } from "./src/admin/plugin/github-write.js";
import { publicHistoryPlugin } from "./build/vite-plugin-public-history.js";
import { imageDitherPlugin } from "./build/vite-plugin-image-dither.js";
import { backgroundPixelatePlugin } from "./build/vite-plugin-background-pixelate.js";

// Three entry points share a single Vite build:
//   /          → index.html       (public site, [data-theme="public"])
//   /admin     → admin.html       (admin; same theme, data-surface="admin")
//   /gate      → gate.html        (passkey gate, [data-theme="admin"])
//
// The Netlify redirects in netlify.toml route /admin/* to admin.html, /gate to
// gate.html, and the rest to index.html; the SPA routers take over from there.
// An Edge Function (netlify/edge-functions/admin-gate.js) hard-blocks /admin
// behind a passkey session cookie, redirecting to /gate when absent.
//
// The github-write plugin adds /api/commit-all and /api/history middlewares in
// development that read and write the working tree directly. In production the
// same paths are handled by the Netlify Functions under netlify/functions/.
//
// The public-history plugin provides `virtual:public-history`: the version
// histories of entries explicitly marked `history: public`, and no others.
//
// The image-dither plugin walks src/content/posts/*/images/ at build time,
// runs sharp over each source to produce the bit-depth layer PNGs and an
// optimized JPEG (see build/dither.js), and emits the derivatives under
// dist/content/posts/. In dev it also serves /content/posts/*/images/*
// from the source tree via a middleware.

export default defineConfig({
  root: ".",
  publicDir: "public",
  plugins: [
    githubWritePlugin(),
    publicHistoryPlugin(),
    imageDitherPlugin(),
    backgroundPixelatePlugin(),
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main:  "index.html",
        admin: "admin.html",
        gate:  "gate.html",
      },
    },
  },
  server: {
    port: 8080,
  },
});
