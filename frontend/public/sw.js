const SHELL_CACHE = 'shuddh-doodh-shell-v1'
const ASSET_CACHE = 'shuddh-doodh-assets-v1'
const SHELL_FILES = [
  '/',
  '/manifest.webmanifest',
  '/offline.html',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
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
          .filter((name) => name.startsWith('shuddh-doodh-') && ![SHELL_CACHE, ASSET_CACHE].includes(name))
          .map((name) => caches.delete(name)),
      ))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const requestUrl = new URL(request.url)

  if (request.method !== 'GET' || requestUrl.origin !== self.location.origin) return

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
