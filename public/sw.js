// Shows our own page instead of the browser's error when a page is opened without a connection,
// and shows push messages. Nothing else is stored: pages hold private records, so they always
// come from the server.
const CACHE = "financer-offline-1";
const OFFLINE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.add(new Request(OFFLINE, { cache: "reload" }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    // Lets the browser request the page while this worker is still starting.
    await self.registration.navigationPreload?.enable();
    await self.clients.claim();
  })());
});

// Messages come from src/lib/push.ts. A newer one with the same tag replaces the older one.
self.addEventListener("push", (event) => {
  const { title, body, link, tag } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, {
    body, tag, icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", data: { link },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const address = new URL(event.notification.data?.link ?? "/dashboard", self.location.origin).href;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window" });
    if (!open) return self.clients.openWindow(address);
    await open.focus();
    return open.navigate(address);
  })());
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || event.request.method !== "GET") return;
  event.respondWith((async () => {
    try {
      return (await event.preloadResponse) || (await fetch(event.request));
    } catch {
      return (await caches.match(OFFLINE)) || Response.error();
    }
  })());
});
