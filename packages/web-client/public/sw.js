/* eslint-disable no-undef */
/* global self, caches, fetch, URL */
'use strict'
/**
 * Service Worker for BilateralBound
 * Provides offline support and caching
 */
/** Build: 2026-12-25T07:49:04.667Z */
const CACHE_NAME = 'bilateralbound-v3-2.39.916-59a062b3'
const CACHE_VERSION = '2.39.916-59a062b3'
const STATIC_ASSETS = [
  '/',
  '/index.html?v=' + CACHE_VERSION,
  '/session-controller.html?v=' + CACHE_VERSION,
  '/viewer.html?v=' + CACHE_VERSION,
  '/css/common.css?v=' + CACHE_VERSION,
  '/css/controller.css?v=' + CACHE_VERSION,
  '/css/main-page.css?v=' + CACHE_VERSION,
  '/css/night-sky.css?v=' + CACHE_VERSION + '&sky=5',
  '/night-sky.svg?design=2',
  '/css/viewer.css?v=' + CACHE_VERSION,
  '/css/shared-components.css?v=' + CACHE_VERSION,
  '/css/light-theme.css?v=' + CACHE_VERSION,
  '/dist/viewer.bundle.js?v=' + CACHE_VERSION,
  '/dist/controller.bundle.js?v=' + CACHE_VERSION,
  '/dist/shared.bundle.js?v=' + CACHE_VERSION,
  '/js/common.js?v=' + CACHE_VERSION,
  '/js/i18n/i18n.js?v=' + CACHE_VERSION,
  '/js/i18n/lang-preload.js?v=' + CACHE_VERSION,
  '/js/i18n/language-selector.js?v=' + CACHE_VERSION,
  '/locales/en/common.json?v=' + CACHE_VERSION,
  '/locales/ru/common.json?v=' + CACHE_VERSION,
  '/locales/de/common.json?v=' + CACHE_VERSION,
  '/locales/es/common.json?v=' + CACHE_VERSION,
  '/locales/fr/common.json?v=' + CACHE_VERSION,
  '/locales/pt/common.json?v=' + CACHE_VERSION,
  '/locales/ja/common.json?v=' + CACHE_VERSION,
  '/locales/zh/common.json?v=' + CACHE_VERSION
]

const PRACTICE_CACHE = 'practice-shell-v1'
async function practiceResponse(request, page) {
  const cache = await caches.open(PRACTICE_CACHE)
  if (!page) {
    const saved = await cache.match(request)
    if (saved) return saved
  }
  try {
    const response = await fetch(request)
    if (response.ok) return response
    return (await cache.match(page ? '/breathing' : request)) || response
  } catch {
    return (
      (await cache.match(page ? '/breathing' : request)) || Response.error()
    )
  }
}

// Install - cache static assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => {
        console.log('[SW] Caching static assets')
        return cache.addAll(STATIC_ASSETS)
      })
      .then(() => self.skipWaiting())
      .catch((err) => console.warn('[SW] Cache failed:', err))
  )
})

// Activate - clean old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith('bilateralbound-v3-') && key !== CACHE_NAME
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  )
})

// Fetch - network first, fallback to cache
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)

  // Skip non-GET requests and API calls
  if (request.method !== 'GET' || request.headers.has('range')) return
  if (url.pathname.startsWith('/api/')) return

  // Skip dynamic session routes — content/paywall must always come from server
  if (url.pathname.startsWith('/c/') || url.pathname.startsWith('/s/')) return

  if (url.origin !== self.location.origin || url.searchParams.has('client'))
    return
  if (
    url.pathname === '/breathing' ||
    (/^\/(js|css)\//.test(url.pathname) &&
      new URL(request.referrer || self.location.href).pathname ===
        '/breathing') ||
    [
      '/favicon.ico',
      '/breathing-lake.webp',
      '/calmflow.png',
      '/breathing-manifest.json'
    ].includes(url.pathname)
  ) {
    event.respondWith(practiceResponse(request, url.pathname === '/breathing'))
    return
  }
  // Refresh homepage HTML and its CSRF cookie before loading versioned scripts.
  if (request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok) return response
          return (await caches.match(request)) || response
        })
        .catch(() => caches.match(request))
    )
    return
  }

  // For static assets: cache first
  if (
    STATIC_ASSETS.some(
      (asset) => url.pathname === asset || url.pathname.endsWith(asset)
    )
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached
        return fetch(request)
          .then((response) => {
            if (response.ok) {
              const clone = response.clone()
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone))
              return response
            }
            // Non-OK (e.g. 503 during deployment) — serve any cached version as fallback
            return caches
              .match(request, { ignoreSearch: true })
              .then((fallback) => fallback || response)
          })
          .catch(() => caches.match(request, { ignoreSearch: true }))
      })
    )
    return
  }

  // For other requests: network first, cache fallback
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && request.url.startsWith(self.location.origin)) {
          const clone = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone))
          return response
        }
        // Non-OK — serve any cached version as fallback
        return caches
          .match(request, { ignoreSearch: true })
          .then((fallback) => fallback || response)
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: true })
        if (cached) return cached
        // If we have nothing, throw so the browser handles it naturally,
        // but respondWith must receive a promise that resolves to a Response.
        // For non-essential assets, we can return a generic error response.
        return new Response('Network error', {
          status: 408,
          headers: { 'Content-Type': 'text/plain' }
        })
      })
  )
})
