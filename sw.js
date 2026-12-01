/* 필투두 서비스 워커 — 항상 최신 파일을 먼저 받고, 연결이 안 될 때만 저장해 둔 화면을 보여 준다.
   폴더 파일(/f/)·도우미(/api/)·동기화 주소는 저장하지 않는다.
   2026-11-21 고침(원장 261121-51): 파일 주소 끝의 ?v=번호 마다 따로 쌓여, PC 도우미가 꺼졌을 때 '가장 오래된'
   style.css·app.js 를 꺼내 새 화면에 옛 모양·옛 기능이 섞였다(찾기 칸 흰 글자·찾기 안 됨). 이제 파일마다
   ?v= 를 떼고 '가장 최근 것 하나'만 보관하고, 옛 보관함(v1)은 지운다. */
var CACHE = "philtodo-v2";
/* 2026-12-01 고침(원장 261201-24 '필투두가 잘 열리지 않아'): PC 가 바빠 도우미가 대답을 늦게 하면(접속은 되는데 응답 없음)
   예전엔 '연결 실패'가 아니라서 저장본으로 넘어가지 못하고 빈 창으로 한참 기다렸다.
   이제 WAIT 안에 대답이 없으면 저장해 둔 최신 화면으로 먼저 열고, 늦게 온 새 파일은 받는 대로 저장해 다음에 쓴다. */
var WAIT = 4000;
function keyOf(u) { return u.origin + u.pathname; }
function saved(req, key) {
  return caches.open(CACHE).then(function (c) { return c.match(key); }).then(function (hit) {
    return hit || caches.match(req, { ignoreSearch: true });
  });
}
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || /^\/(f|api)\//.test(u.pathname)) return;
  var key = keyOf(u), req = e.request;
  var net = fetch(req, { cache: "no-store" }).then(function (res) {
    if (res && res.ok) { var copy = res.clone(); return caches.open(CACHE).then(function (c) { return c.put(key, copy); }).then(function () { return res; }, function () { return res; }); }
    return res;
  });
  e.respondWith(new Promise(function (resolve) {
    var done = false;
    function give(r) { if (!done && r) { done = true; resolve(r); } }
    net.then(give, function () { saved(req, key).then(function (hit) { give(hit || Response.error()); }); });
    setTimeout(function () { if (!done) saved(req, key).then(function (hit) { if (hit) give(hit); }); }, WAIT);   // 저장본이 없으면 계속 기다린다
  }));
  e.waitUntil(net.catch(function () { }));   // 늦게 온 새 파일도 끝까지 받아 저장
});
