import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { build, type InlineConfig } from 'vite'

const root = resolve(import.meta.dirname, '..')
const page = (name: string, base: string): InlineConfig => ({
  root: resolve(root, 'src', name),
  base,
  plugins: [react()],
  build: { outDir: resolve(root, 'dist', name), emptyOutDir: true, assetsInlineLimit: 0 },
})

/** The recorder is a single file that any website can load. */
const recorder: InlineConfig = {
  root,
  publicDir: false,
  build: {
    outDir: resolve(root, 'dist/recorder'),
    emptyOutDir: true,
    lib: { entry: resolve(root, 'src/recorder/client.ts'), name: 'Replay', formats: ['iife'], fileName: () => 'recorder.js' },
  },
}

for (const config of [page('dashboard', '/'), page('shop', '/shop/'), recorder]) {
  await build({ configFile: false, logLevel: 'warn', ...config })
}
