import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    ssr: 'electron/core/runtime.ts',
    outDir: 'dist-main',
    emptyOutDir: true,
    target: 'node24',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      output: {
        entryFileNames: 'core.mjs',
        format: 'es',
      },
    },
  },
})
