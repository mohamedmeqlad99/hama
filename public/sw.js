// Service worker: makes Hama installable and shows notifications.
// It deliberately caches nothing — every request goes to the network as usual.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

self.addEventListener("push", event => {
  let msg = { title: "Hama | هَمّة", body: "", url: "/", tag: "hama" };
  try { msg = { ...msg, ...event.data.json() }; } catch {}
  event.waitUntil(self.registration.showNotification(msg.title, { body: msg.body, tag: msg.tag, icon: "/icon-192.png", badge: "/icon-192.png", data: { url: msg.url } }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const open = list.find(c => c.url.startsWith(self.location.origin));
    if (open) { open.focus(); return open.navigate ? open.navigate(url) : undefined; }
    return self.clients.openWindow(url);
  }));
});
