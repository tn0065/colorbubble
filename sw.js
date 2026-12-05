// 離線快取：更新遊戲時，把 VERSION 數字加 1，玩家下次連網打開就會換成新版
const VERSION = "bubble-pop-v6";
const FILES = ["./", "index.html", "manifest.json", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// 先用網路上的新版，連不上網路時改用快取
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request).then(res => {
      const copy = res.clone();
      caches.open(VERSION).then(c => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r ||
      // 只有打開網頁時才退回 index.html；找不到的關卡包就當作不存在
      (e.request.mode === "navigate" ? caches.match("index.html") : Response.error())))
  );
});
