import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// Engagement-preview capture config (preview/engagement-full, dev
// only): identical to the app config — including PR-04's raster
// de-inlining — except the AuthProvider module resolves to the
// harness stub (src/harness/engAuthStub.tsx) under every specifier
// the tree uses, so the real screens mount without a live auth
// bootstrap. Used ONLY through capture-manifest.json's viteConfig
// field.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: '@/auth/AuthProvider', replacement: path.resolve(__dirname, './src/harness/engAuthStub.tsx') },
      { find: /^\.\/auth\/AuthProvider$/, replacement: path.resolve(__dirname, './src/harness/engAuthStub.tsx') },
      { find: /^\.\.\/auth\/AuthProvider$/, replacement: path.resolve(__dirname, './src/harness/engAuthStub.tsx') },
      { find: /^\.\/AuthProvider$/, replacement: path.resolve(__dirname, './src/harness/engAuthStub.tsx') },
      { find: '@', replacement: path.resolve(__dirname, './src') },
    ],
  },
  build: {
    assetsInlineLimit: (filePath: string) => {
      if (/\.(png|webp|jpe?g|gif)$/i.test(filePath)) return false;
      return undefined;
    },
  },
});
