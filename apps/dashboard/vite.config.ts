import path from "node:path"
import fs from "node:fs"

import react from '@vitejs/plugin-react'
import tailwindcss from "@tailwindcss/vite"
import { defineConfig } from 'vitest/config'

const host = process.env.TAURI_DEV_HOST
const devPort = Number.parseInt(
  process.env.TOKENMETER_DASHBOARD_DEV_PORT ?? "5173",
  10,
)
const tauriConfig = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "./src-tauri/tauri.conf.json"), "utf8"),
) as { version?: string }
const appVersion = tauriConfig.version ?? "0.0.0"

// https://vite.dev/config/
export default defineConfig({
  clearScreen: false,
  define: {
    __TOKENMETER_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [react(), tailwindcss()],
  test: {
    environment: "jsdom",
    globals: false,
    setupFiles: "./src/test/setup.ts",
  },
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      {
        find: /^@tokenmeter\/core$/,
        replacement: path.resolve(__dirname, "../../packages/core/src/index.ts"),
      },
    ],
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  server: {
    port: Number.isInteger(devPort) ? devPort : 5173,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
    proxy: {
      '/api': 'http://localhost:3001',
    },
  },
  build: {
    target:
      process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : 'safari13',
    minify: process.env.TAURI_ENV_DEBUG ? false : 'esbuild',
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
})
