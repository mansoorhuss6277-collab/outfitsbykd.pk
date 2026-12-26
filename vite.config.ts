import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const APP_BUILD_ID = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
const APP_BUILT_AT = new Date().toISOString();

/**
 * Emits dist/version.json and stamps index.html with the current build ID
 * so browsers and open tabs immediately detect newly pushed deployments.
 */
function buildVersionManifestPlugin(): Plugin {
  return {
    name: 'build-version-manifest',
    transformIndexHtml(html) {
      const metaTag = `<meta name="app-build-id" content="${APP_BUILD_ID}" />`;
      if (html.includes('name="app-build-id"')) {
        return html.replace(/<meta\s+name="app-build-id"\s+content="[^"]*"\s*\/?>/i, metaTag);
      }
      return html.replace('</head>', `    ${metaTag}\n  </head>`);
    },
    closeBundle() {
      const distDir = path.resolve(import.meta.dirname, 'dist');
      if (!fs.existsSync(distDir)) return;
      fs.writeFileSync(
        path.join(distDir, 'version.json'),
        JSON.stringify({ buildId: APP_BUILD_ID, builtAt: APP_BUILT_AT }),
        'utf-8'
      );
    },
  };
}

/**
 * Copies src/assets/images into dist/src/assets/images during production build
 * so runtime string URLs like /src/assets/images/*.webp work on Cloudflare.
 */
function copyShowcaseAssetsPlugin(): Plugin {
  return {
    name: 'copy-showcase-assets',
    apply: 'build',
    closeBundle() {
      const srcDir = path.resolve(import.meta.dirname, 'src/assets/images');
      const outDir = path.resolve(import.meta.dirname, 'dist/src/assets/images');
      if (!fs.existsSync(srcDir)) return;
      fs.mkdirSync(outDir, { recursive: true });
      const entries = fs.readdirSync(srcDir);
      const webpBases = new Set(
        entries
          .filter((name) => name.toLowerCase().endsWith('.webp'))
          .map((name) => name.slice(0, -5).toLowerCase())
      );
      for (const entry of entries) {
        const lower = entry.toLowerCase();
        if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png')) {
          const base = entry.slice(0, entry.lastIndexOf('.')).toLowerCase();
          if (webpBases.has(base)) continue;
        }
        const from = path.join(srcDir, entry);
        const to = path.join(outDir, entry);
        if (fs.statSync(from).isFile()) {
          fs.copyFileSync(from, to);
        }
      }
    },
  };
}

export default defineConfig(() => {
  return {
    define: {
      __APP_BUILD_ID__: JSON.stringify(APP_BUILD_ID),
    },
    plugins: [
      react(),
      tailwindcss(),
      buildVersionManifestPlugin(),
      copyShowcaseAssetsPlugin(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      target: 'es2020',
      cssCodeSplit: true,
      outDir: 'dist',
      rollupOptions: {
        output: {
          manualChunks(id) {
            const normalized = id.replace(/\\/g, '/');
            if (
              normalized.includes('/node_modules/react/') ||
              normalized.includes('/node_modules/react-dom/') ||
              normalized.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (normalized.includes('/node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (normalized.includes('/node_modules/@supabase/')) {
              return 'vendor-supabase';
            }
          },
        },
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
