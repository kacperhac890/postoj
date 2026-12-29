/* FlotBase: powiadomienia na telefon. Ten plik działa w tle, także przy
   zamkniętej aplikacji. Niczego nie zapisuje w pamięci podręcznej. */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data.json();
  } catch {
    /* pusta albo uszkodzona wiadomość: pokażemy samą nazwę */
  }
  e.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window" });
      await self.registration.showNotification(d.title || "FlotBase", {
        body: d.body || "",
        tag: d.tag || undefined,
        renotify: Boolean(d.tag),
        /* Aplikacja jest właśnie na ekranie: bez dźwięku. */
        silent: windows.some((w) => w.focused),
        icon: "./icon-192.png",
        badge: "./badge-96.png",
        lang: "pl",
        data: { url: typeof d.url === "string" && d.url.startsWith("#/") ? d.url : "#/" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || "#/";
  e.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => w.focused) || windows[0];
      if (!open) return self.clients.openWindow(new URL(url, self.registration.scope).href);
      open.postMessage({ type: "open", url });
      return open.focus();
    })(),
  );
});
