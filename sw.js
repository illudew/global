/* WORDS Service Worker —— 离线可用（词库见 words.json，联网仅用于在线发音） */
var CACHE = 'global-words-v8-1';
var ASSETS = [
  './',
  './index.html',
  './legacy.html',
  './modern/app.js',
  './modern/style.css',
  './modern/bank.js',
  './modern/study.js',
  './modern/cloud.js',
  './words.json',
  './cet6/index.html',
  './cet6/scheduler.js',
  './cet6/global-study.js',
  './cet6/words.json',
  './cet6/sources.json',
  './cet6/assets/index-CHE4iscU.js',
  './cet6/assets/index-Crzn-llQ.css',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-180.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) {
        /* 强制绕过 HTTP 缓存，避免把旧词库装进新缓存 */
        return Promise.all(ASSETS.map(function (u) {
          return fetch(u, { cache: 'reload' }).then(function (res) {
            if (!res.ok) throw new Error('缓存失败 ' + u);
            return c.put(u, res);
          });
        }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE && /^(global-words-|words-v7-)/.test(k); })
          .map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return; /* 在线词典等跨域请求直接放行 */

  var scope = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scope.pathname)) return;
  if (url.pathname.startsWith(new URL('cet6/', scope).pathname)) {
    var key = url.pathname === new URL('cet6/', scope).pathname
      ? new URL('cet6/index.html', scope).href : req;
    e.respondWith(caches.open(CACHE).then(function (cache) {
      return cache.match(key).then(function (hit) { return hit || fetch(req); });
    }));
    return;
  }
  if (url.pathname === new URL('confusables/cet6-culture.html', scope).pathname) return;

  /* 优先获取最新页面，离线时为新版与旧版选择各自的缓存。专业英语共用旧版 HTML。 */
  if (req.mode === 'navigate') {
    var index = new URL('index.html', scope);
    var legacy = new URL('legacy.html', scope);
    var pageKey = url.pathname === legacy.pathname ? legacy.href :
      url.pathname === scope.pathname || url.pathname === index.pathname ? index.href : req;
    e.respondWith(caches.open(CACHE).then(function (cache) {
      return fetch(req).then(function (res) {
        if (!res.ok) return res;
        var copy = res.clone();
        return cache.put(pageKey, copy).catch(function () {}).then(function () { return res; });
      }).catch(function () {
        return cache.match(pageKey).then(function (hit) { return hit || Response.error(); });
      });
    }));
    return;
  }

  /* 词库（约 5MB）：缓存优先、后台更新。
     首屏直接读缓存，秒开；后台静默拉新版本，下次启动生效。 */
  if (/\/words\.json$/.test(url.pathname)) {
    e.respondWith(
      caches.match('./words.json').then(function (hit) {
        var net = fetch(req).then(function (res) {
          if (res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (c) { c.put('./words.json', copy); });
          }
          return res;
        }).catch(function () { return hit; });
        return hit || net;
      })
    );
    return;
  }

  /* 静态资源：缓存优先 */
  e.respondWith(
    caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      });
    })
  );
});
