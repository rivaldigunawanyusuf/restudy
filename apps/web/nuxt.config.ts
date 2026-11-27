export default defineNuxtConfig({
  compatibilityDate: '2025-03-01',
  ssr: false,
  modules: ['@nuxtjs/tailwindcss', '@pinia/nuxt', '@vite-pwa/nuxt'],
  css: [
    '@fontsource-variable/fredoka',
    '@fontsource-variable/plus-jakarta-sans',
    '@fontsource-variable/jetbrains-mono',
    '~/assets/css/main.css',
  ],
  app: {
    head: {
      htmlAttrs: {
        lang: 'en',
      },
      title: 'Restudy',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        { name: 'color-scheme', content: 'light dark' },
        { name: 'theme-color', content: '#1D4ED8' },
        {
          name: 'description',
          content: 'Course-linked peer study matching and live campus discussion pod booking.',
        },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/icons/apple-touch-icon.png' },
      ],
      script: [
        {
          innerHTML:
            "try{var m=document.querySelector('meta[name=\"color-scheme\"]');if(m)m.content=localStorage.getItem('color-scheme')||'light dark';}catch(e){}",
        },
      ],
    },
  },
  runtimeConfig: {
    public: {
      apiBase: process.env.NUXT_PUBLIC_API_BASE || 'http://localhost:4000/api/v1',
      wsUrl: process.env.NUXT_PUBLIC_WS_URL || 'http://localhost:4000',
    },
  },
  pwa: {
    registerType: 'autoUpdate',
    workbox: {
      importScripts: ['/push-sw.js'],
      runtimeCaching: [
        {
          urlPattern: /\/api\/v1\/(courses|meets|users\/me\/archive)/,
          handler: 'NetworkFirst',
          options: {
            cacheName: 'restudy-api-cache',
            expiration: {
              maxEntries: 60,
              maxAgeSeconds: 86400,
            },
          },
        },
        {
          urlPattern: /\/restudy-materials\/.*\.pdf/,
          handler: 'CacheFirst',
          options: {
            cacheName: 'restudy-pdf-cache',
            expiration: {
              maxEntries: 30,
              maxAgeSeconds: 604800,
            },
          },
        },
      ],
    },
    manifest: {
      name: 'Restudy',
      short_name: 'Restudy',
      description: 'Course-linked peer study matching and live campus room booking',
      start_url: '/',
      theme_color: '#1D4ED8',
      background_color: '#FFFDF7',
      display: 'standalone',
      icons: [
        {
          src: '/icons/pwa-192x192.png',
          sizes: '192x192',
          type: 'image/png',
        },
        {
          src: '/icons/pwa-512x512.png',
          sizes: '512x512',
          type: 'image/png',
        },
        {
          src: '/icons/pwa-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any maskable',
        },
      ],
    },
  },
});
