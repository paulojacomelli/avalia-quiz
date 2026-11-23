
// vite.config.ts
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [
      react(),
      VitePWA({
        registerType: 'prompt',
        workbox: { importScripts: ['/custom-sw.js'] },
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg'],
        manifest: {
          name: env.VITE_APP_TITLE || 'Avalia Quiz',
          short_name: env.VITE_APP_NAME || 'Avalia Quiz',
          description: 'Quiz inteligente com IA para desafiar seus conhecimentos',
          theme_color: '#4287f5',
          background_color: '#121212',
          display: 'standalone',
          icons: [
            {
              src: 'pwa-192x192.png?v=2',
              sizes: '192x192',
              type: 'image/png'
            },
            {
              src: 'pwa-512x512.png?v=2',
              sizes: '512x512',
              type: 'image/png'
            }
          ]
        }
      })
    ]
  };
});
