/**
 * Static browser demo (GitHub Pages). Separate entry from the full MVP app (vite.config.ts), same design system.
 * Build: pnpm --filter @mm/web build:demo  →  apps/web/dist-demo
 * Base path defaults to /moj-menadzer/ (project site on github.io); override with MM_DEMO_BASE.
 */
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { FRAME_SCRIPT } from './src/demo/frame-script.ts';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const frameHash = createHash('sha256').update(FRAME_SCRIPT).digest('base64');

/** Strict CSP for the built demo: no network connections at all, scripts only from the site itself. */
const csp = (): Plugin => ({
  name: 'mm-demo-csp', apply: 'build',
  transformIndexHtml: (html) => html.replace('<!--CSP-->',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'sha256-${frameHash}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; frame-src 'self'; child-src 'self'; form-action 'none'; base-uri 'self'; manifest-src 'self'">`),
});

export default defineConfig({
  root: r('./demo'),
  base: process.env.MM_DEMO_BASE ?? '/moj-menadzer/',
  publicDir: r('./demo/public'),
  plugins: [react(), csp()],
  resolve: { alias: { '@server': r('../server/src') } },
  build: { outDir: r('./dist-demo'), emptyOutDir: true, sourcemap: false },
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
});
