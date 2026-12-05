const SHELL_CACHE = 'shuddh-doodh-shell-v1'
const ASSET_CACHE = 'shuddh-doodh-assets-v1'
const API_CACHE = 'shuddh-doodh-api-v1'
const API_CACHE_MAX_AGE = 5 * 60 * 1000 // 5 minutes

const SHELL_FILES = [
  '/',
  '/manifest.webmanifest',
  '/offline.html',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
]

const API_PATHS = [
  '/api/customers',
  '/api/vendors',
  '/api/collections',
  '/api/products',
  '/api/deliveries',
  '/api/stock-movements',
  '/api/transactions',
  '/api/team-members',
  '/api/tasks',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((name) => name.startsWith('shuddh-doodh-') && ![SHELL_CACHE, ASSET_CACHE, API_CACHE].includes(name))
          .map((name) => caches.delete(name)),
      ))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const requestUrl = new URL(request.url)

  if (request.method !== 'GET') return

  // Cache API responses from same origin
  if (requestUrl.origin === self.location.origin && API_PATHS.some((path) => requestUrl.pathname.startsWith(path))) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request)
        if (response.ok) {
          const cache = await caches.open(API_CACHE)
          await cache.put(request, response.clone())
        }
        return response
      } catch (error) {
        const cachedResponse = await caches.match(request)
        if (cachedResponse) return cachedResponse
        throw error
      }
    })())
    return
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match('/offline.html'))),
    )
    return
  }

  if (!requestUrl.pathname.startsWith('/assets/')) return

  event.respondWith((async () => {
    try {
      const response = await fetch(request)
      if (response.ok) {
        const cache = await caches.open(ASSET_CACHE)
        await cache.put(request, response.clone())
      }
      return response
    } catch (error) {
      const cachedResponse = await caches.match(request)
      if (cachedResponse) return cachedResponse
      throw error
    }
  })())
})

// Periodically clean old API cache entries
setInterval(async () => {
  const cache = await caches.open(API_CACHE)
  const keys = await cache.keys()
  const now = Date.now()
  for (const key of keys) {
    const response = await cache.match(key)
    if (response) {
      const dateHeader = response.headers.get('date')
      if (dateHeader) {
        const cachedTime = new Date(dateHeader).getTime()
        if (now - cachedTime > API_CACHE_MAX_AGE) {
          await cache.delete(key)
        }
      }
    }
  }
}, 10 * 60 * 1000) // every 10 minutes
