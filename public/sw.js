/* Lagos Girls service worker — phone notification pop-ups */
self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = { title: "Lagos Girls", body: "You have a new update", url: "/" };
  try {
    if (event.data) {
      const j = event.data.json();
      data = { ...data, ...j };
    }
  } catch {
    try {
      data.body = event.data ? event.data.text() : data.body;
    } catch {}
  }

  event.waitUntil(
    self.registration.showNotification(data.title || "Lagos Girls", {
      body: data.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: data.url || "/" },
      vibrate: [120, 60, 120],
      requireInteraction: false,
      tag: data.tag || "lagos-girls",
      renotify: true,
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});

/* Allow page to ask SW to show a local notification */
self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "NOTIFY") return;
  const { title, body, url } = event.data;
  event.waitUntil(
    self.registration.showNotification(title || "Lagos Girls", {
      body: body || "",
      icon: "/icon-192.png",
      data: { url: url || "/" },
      tag: "lagos-local",
      renotify: true,
    })
  );
});
