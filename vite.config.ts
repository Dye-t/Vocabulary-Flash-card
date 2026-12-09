import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // 相対パスにしておくと、GitHub Pages のリポジトリ名（/リポジトリ名/）に関係なく動く
  base: './',
  build: {
    // React・Dexie・zod・ts-fsrs をまとめた1ファイル（gzip で約180KB）。PWA で一度キャッシュされるので許容する
    chunkSizeWarningLimit: 800,
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'favicon-64.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'TOEIC単語帳',
        short_name: 'TOEIC単語帳',
        description: 'TOEIC の単語を AI 補完と間隔反復（FSRS）で覚えるフラッシュカード',
        lang: 'ja',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#f6f7fb',
        theme_color: '#3f5bd9',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        // Gemini API はキャッシュしない（オフライン時は AI 補完だけ使えない）
        navigateFallbackDenylist: [/^\/api/],
      },
    }),
  ],
})
