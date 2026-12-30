// L1 장기요양 통합앱 PWA Service Worker (v109 정적 앱셸 Stale-While-Revalidate + 오프라인 폴백 + Web Push | build: 2026-12-30-0857)
const SHELL_CACHE = 'l1-shell-v179';
const SHELL_PATHS = new Set([
  '/', '/care_app.html', '/mobile_app.html', '/erp.html',
  '/payroll_workstation.html', '/admin_dashboard.html', '/super_admin.html',
  '/doc_view.html', '/l1_narrative_engine.js', '/l1_doc_scanner.js', '/hc_official_docs.js',
  '/manifest.json', '/l1_erp_app.ico', '/happycare_app.ico',
]);
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => caches.open(SHELL_CACHE).then((c) => Promise.all(['/', '/care_app.html', '/mobile_app.html', '/erp.html', '/payroll_workstation.html', '/admin_dashboard.html', '/super_admin.html', '/l1_doc_scanner.js', '/hc_official_docs.js'].map((u) => c.delete(u).catch(() => {})))).catch(() => {}))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const isTryCf = /\.trycloudflare\.com$/i.test(self.location.hostname || '');
  if (e.request.mode === 'navigate' && isTryCf) {
    const u = new URL(e.request.url);
    const portalBase = u.pathname.indexOf('/erp.html') >= 0
      ? 'https://l1erp.github.io/erp.html'
      : 'https://l1erp.github.io/';
    const dest = portalBase + (u.search || '') + (u.hash || '');
    const fallbackResp = () => new Response(
      '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>L1 서버 재연결 중</title></head><body style="font-family:sans-serif;text-align:center;padding:40px 16px;color:#1E3A8A;"><h3>PC 서버 주소가 갱신되었습니다</h3><p>최신 L1 모바일 서버로 자동 이동합니다...</p><script>location.replace(' + JSON.stringify(dest) + ');</script></body></html>',
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
    e.respondWith(
      fetch(e.request, { cache: 'no-store' })
        .then((resp) => {
          if ([502, 503, 522, 524, 530].includes(resp.status)) {
            return fallbackResp();
          }
          return resp;
        })
        .catch(() => fallbackResp())
    );
    return;
  }
  const reqUrl = new URL(e.request.url);
  if (reqUrl.origin === self.location.origin) {
    const p = reqUrl.pathname || '/';
    if (p.startsWith('/api/') || p.startsWith('/app_data/')) {
      e.respondWith(fetch(e.request, { cache: 'no-store' }));
      return;
    }
    const isShellAsset = SHELL_PATHS.has(p) || p.startsWith('/assets/') || p.startsWith('/vendor/');
    if (isShellAsset) {
      e.respondWith((async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = (await cache.match(e.request)) || (await cache.match(p));
        const netPromise = fetch(e.request, { cache: 'no-cache' }).then((resp) => {
          if (resp && resp.ok) {
            try { cache.put(e.request, resp.clone()); } catch (_) {}
          }
          return resp;
        }).catch(() => null);
        if (e.request.mode === 'navigate') {
          const netResp = await netPromise;
          if (netResp) return netResp;
          if (cached) return cached;
          return new Response(
            '<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>오프라인 상태</title></head><body style="font-family:sans-serif;text-align:center;padding:44px 18px;color:#1E3A8A;"><h3>네트워크 연결이 원활하지 않습니다</h3><p>인터넷 연결을 확인한 뒤 새로고침 해주세요.</p><button onclick="location.reload()" style="padding:10px 18px;border:none;border-radius:8px;background:#1E3A8A;color:#fff;font-weight:700;">다시 시도</button></body></html>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
          );
        }
        if (cached) {
          e.waitUntil(netPromise);
          return cached;
        }
        const netResp = await netPromise;
        if (netResp) return netResp;
        return Response.error();
      })());
      return;
    }
  }
  e.respondWith(fetch(e.request, { cache: 'no-store' }).catch(() => caches.match(e.request)));
});

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch (_) {
    try { d = { body: e.data ? e.data.text() : '새 알림이 도착했습니다.' }; } catch (_2) {}
  }
  const title = d.title || 'L1 업무 메신저';
  const opts = {
    body: d.body || '새 메시지 또는 요청이 도착했습니다.',
    icon: '/assets/app_icon_192.png',
    badge: '/assets/app_icon_192.png',
    tag: d.tag || ('hc-msg-' + (d.roomId || 'general')),
    renotify: true,
    vibrate: [180, 80, 180],
    data: {
      url: d.url || '/care_app.html',
      roomId: d.roomId || '',
      tab: d.tab || '',
      agency: d.agency || '',
    },
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const info = (e.notification && e.notification.data) || {};
  const targetUrl = info.url || '/care_app.html';
  e.waitUntil((async () => {
    const winList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of winList) {
      try {
        await c.focus();
        c.postMessage({
          type: 'pushOpenRoom',
          roomId: info.roomId || '',
          tab: info.tab || '',
          agency: info.agency || '',
        });
        return;
      } catch (_) {}
    }
    if (self.clients.openWindow) {
      return self.clients.openWindow(targetUrl);
    }
  })());
});
