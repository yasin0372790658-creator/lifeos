import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

// Strict CSP injected into index.html at BUILD time only (dev needs inline
// scripts for HMR / react-refresh, so a static meta would break the dev server).
const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://cdn.jsdelivr.net https://fonts.gstatic.com",
  "connect-src 'self' https: http:",
  "media-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ')

function cspPlugin(): Plugin {
  return {
    name: 'lifeos:csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        /<head>/i,
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${PROD_CSP}" />`,
      )
    },
  }
}

// Vite config for LifeOS
export default defineConfig(({ mode }) => {
  const emitSourcemaps = mode === 'development'

  return {
    // Electron loads dist/index.html via file://, so assets need relative paths
    base: process.env.ELECTRON === '1'
      ? './'
      : '/',
    build: {
      sourcemap: emitSourcemaps ? 'inline' : false,
      minify: !emitSourcemaps,
    },
    plugins: [
      react(),
      tailwindcss(),
      cspPlugin(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      // Only bind to loopback — 0.0.0.0 exposes the dev server to the whole LAN.
      // 127.0.0.1 (نه 'localhost'): host:'localhost' روی ویندوز فقط IPv6 ([::1]) باز
      // می‌کرد و مرورگرهایی که اول 127.0.0.1 را امتحان می‌کنند صفحه را نمی‌دیدند.
      host: '127.0.0.1',
      port: 5173,
      strictPort: false,
    },
    preview: {
      host: '127.0.0.1',
      port: 5173,
    },
  }
})
