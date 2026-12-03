// Minimal service worker: present only so browsers offer "Install app".
// It deliberately caches nothing — every request goes to the network as usual.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
