import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    // PR-04 (boot import split): raster image assets are NEVER inlined
    // as base64 data URLs into JS chunks. Before this, every fn-*.png
    // icon painting and every sprite <=4 KB was base64-inlined into the
    // chunk that imported it — ~830 KB of icon bytes inside the PxIcon
    // chunk and ~389 KB of sprite bytes inside the manifest chunk, all
    // parsed at boot whether or not the image ever rendered. As files,
    // the browser/native shell fetches each image only when an <img>,
    // canvas, or Pixi texture actually references it, and caches it
    // independently of the JS. Non-raster assets keep Vite's default.
    assetsInlineLimit: (filePath: string) => {
      if (/\.(png|webp|jpe?g|gif)$/i.test(filePath)) return false;
      return undefined;
    },
  },
});
