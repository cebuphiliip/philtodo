/* 필투두 '돈' 탭 (2026-12-27 사장님, 원장 261227-103·104)
   받은 돈·해외송금·현지 결제·지출을 사진(찍기·파일)과 함께 올린다. 클실장이 사진을 읽어 날짜·금액·상대를 채우고 장부로 정리한다.
   데이터: Supabase 표 pt_money(로그인한 본인 것만), 사진: 비공개 저장소 pt-money/<내 계정>/…
   PC 앱에서는 도우미(server.py /api/money/…)로 사진·기록 사본을 D:/AI작업/필립세무사/ 에 내려 둔다(원장 261227-115) — 클실장이 그 사본을 읽는다.
   app.js 와는 window.PT_APP 다리로만 이어진다(할 일 합치기·동기화 코드는 건드리지 않는다). */
(function () {
  "use strict";
  var A = function () { return window.PT_APP; };
  var BUCKET = "pt-money", MAXPX = 1800, MAXFILE = 10 * 1024 * 1024;
  var KINDS = [
    ["in", "받은 돈", "손님·거래처가 보낸 돈", "KRW", "#2f9e44"],
    ["remit", "해외송금", "한패스·센트비로 보낸 돈", "KRW", "#1c7ed6"],
    ["pay", "현지 결제", "손님 대신 업체에 낸 돈", "PHP", "#e8590c"],
    ["spend", "지출", "사업·생활에 쓴 돈", "PHP", "#7048e8"],
    ["doc", "내역 파일", "은행·송금 앱 거래 내역", "KRW", "#5c677d"]
  ];
  var KIND = {}; KINDS.forEach(function (k) { KIND[k[0]] = { label: k[1], hint: k[2], cur: k[3], color: k[4] }; });
  var CURS = [["KRW", "원"], ["PHP", "페소"], ["USD", "달러"]];
  var CUR = {}; CURS.forEach(function (c) { CUR[c[0]] = c[1]; });
  var PARTY = { "in": "보낸 사람(손님·거래처)", remit: "송금 앱(한패스·센트비)", pay: "받은 업체", spend: "쓴 곳", doc: "어느 은행·앱" };
  /* 사진이 아닌 파일(그대로 올린다) — 폰은 파일 종류를 비워 보내기도 해서 이름 끝으로 정한다 (엑셀 추가 원장 261227-112) */
  var DOC = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xls: "application/vnd.ms-excel", csv: "text/csv" };
  function extOf(n) { var m = /\.([a-z0-9]+)$/i.exec(String(n || "")); return m ? m[1].toLowerCase() : ""; }

  function pad(n) { return ("0" + n).slice(-2); }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function monthOf(s) { return String(s || "").slice(0, 7); }
  function nextMonth(m) { var p = m.split("-"), y = +p[0], mo = +p[1] + 1; if (mo > 12) { mo = 1; y++; } return y + "-" + pad(mo); }
  function prevMonth(m) { var p = m.split("-"), y = +p[0], mo = +p[1] - 1; if (mo < 1) { mo = 12; y--; } return y + "-" + pad(mo); }
  function blankForm(kind) { kind = kind || "in"; return { kind: kind, day: ymd(new Date()), amount: "", cur: KIND[kind].cur, party: "", memo: "", biz: true, files: [] }; }
  var M = { month: monthOf(ymd(new Date())), rows: null, err: "", busy: false, loading: false, form: blankForm(), open: "", urls: {}, edit: {} };

  function esc(s) { return A().esc(s); }
  function money(n, cur) {
    if (n == null || n === "") return "금액 없음";
    var v = Number(n), s = (Math.round(v * 100) / 100).toLocaleString("ko-KR");
    return cur === "KRW" ? s + "원" : cur === "PHP" ? s + "페소" : cur === "USD" ? s + "달러" : s + " " + cur;
  }
  function parseAmt(s) { s = String(s == null ? "" : s).replace(/[,\s원₱$]/g, ""); if (!s) return null; var v = Number(s); return isFinite(v) ? v : NaN; }
  function newId() { return "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ---------- 서버 ---------- */
  function rest(path, opt) { return A().fresh().then(function () { opt = opt || {}; opt.auth = true; return A().api(path, opt); }); }
  function load() {
    if (!A() || !A().sess()) return;
    M.loading = true; M.err = "";
    var m = M.month;
    return rest("/rest/v1/pt_money?select=*&day=gte." + m + "-01&day=lt." + nextMonth(m) + "-01&order=day.desc,created_at.desc&limit=2000").then(function (rows) {
      M.rows = rows || []; M.loading = false; A().render(); sign(M.rows);
    }, function (e) { M.loading = false; M.err = e.message || String(e); A().render(); });
  }
  function sign(rows) {   // 비공개 사진을 볼 수 있는 1시간짜리 주소
    var need = []; (rows || []).forEach(function (r) { (r.files || []).forEach(function (f) { if (f && f.p && !M.urls[f.p]) need.push(f.p); }); });
    if (!need.length) return Promise.resolve();
    return rest("/storage/v1/object/sign/" + BUCKET, { method: "POST", body: { expiresIn: 3600, paths: need } }).then(function (list) {
      (list || []).forEach(function (x) { if (x && x.path && x.signedURL) M.urls[x.path] = A().CFG.url + "/storage/v1" + x.signedURL; });
      if (A().S.view === "money") A().render();
    }, function () { });
  }
  function upload(path, blob) {
    return A().fresh().then(function () {
      return fetch(A().CFG.url + "/storage/v1/object/" + BUCKET + "/" + path, {
        method: "POST", body: blob,
        headers: { apikey: A().CFG.key, Authorization: "Bearer " + A().sess().access_token, "Content-Type": blob.type || "application/octet-stream", "x-upsert": "true" }
      }).then(function (r) { if (!r.ok) return r.text().then(function (t) { var j = {}; try { j = JSON.parse(t); } catch (e) { } throw new Error(j.message || j.error || ("사진 올리기 오류 " + r.status)); }); });
    });
  }
  function removeFiles(paths) {
    if (!paths.length) return Promise.resolve();
    return rest("/storage/v1/object/" + BUCKET, { method: "DELETE", body: { prefixes: paths } }).then(function () { }, function () { });
  }

  /* ---------- 사진 줄이기(폰 사진은 크다 — 글자가 읽히는 크기로만) ---------- */
  function shrink(file) {
    var ex = file.type === "application/pdf" ? "pdf" : extOf(file.name);
    if (DOC[ex]) return Promise.resolve({ blob: file.slice(0, file.size, DOC[ex]), ext: ex, name: file.name });
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, MAXPX / Math.max(w, h));
        var c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        c.toBlob(function (b) { if (b) resolve({ blob: b, ext: "jpg", name: file.name }); else reject(new Error("사진을 바꾸지 못했습니다")); }, "image/jpeg", 0.85);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        if (/^image\/(jpeg|png|webp)$/.test(file.type)) resolve({ blob: file, ext: file.type.split("/")[1].replace("jpeg", "jpg"), name: file.name });
        else reject(new Error("이 사진 형식은 열 수 없습니다(" + (file.name || "") + ") — 캡처하거나 JPG로 다시 올려 주세요"));
      };
      img.src = url;
    });
  }
  function addFiles(list) {
    var arr = Array.prototype.slice.call(list || []); if (!arr.length) return;
    var over = arr.filter(function (f) { return f.size > 40 * 1024 * 1024; });
    if (over.length) { A().toast("너무 큰 파일은 뺐습니다(40MB 넘음)"); arr = arr.filter(function (f) { return over.indexOf(f) < 0; }); }
    M.busy = true; A().render();
    return arr.reduce(function (p, f) {
      return p.then(function () { return shrink(f); }).then(function (o) {
        if (o.blob.size > MAXFILE) throw new Error("파일이 너무 큽니다(10MB까지): " + (f.name || ""));
        o.prev = DOC[o.ext] ? "" : URL.createObjectURL(o.blob); M.form.files.push(o);
      });
    }, Promise.resolve()).then(function () { M.busy = false; A().render(); }, function (e) { M.busy = false; A().toast(e.message || String(e)); A().render(); });
  }

  /* ---------- 올리기·고치기·지우기 ---------- */
  function submit() {
    var f = M.form, amt = parseAmt(f.amount);
    if (amt !== null && isNaN(amt)) { A().toast("금액은 숫자로 적어 주세요"); return; }
    if (!f.files.length && amt === null) { A().toast("사진을 넣거나 금액을 적어 주세요"); return; }
    if (navigator.onLine === false) { A().toast("인터넷이 끊겼습니다 — 연결된 뒤 다시 눌러 주세요(적은 내용은 그대로 있습니다)"); return; }
    var id = newId(), uid = A().sess().user.id, files = [];
    M.busy = true; A().render();
    f.files.reduce(function (p, o, i) {
      return p.then(function () { var path = uid + "/" + id + "_" + (i + 1) + "." + o.ext; return upload(path, o.blob).then(function () { files.push({ p: path, n: o.name || "" }); }); });
    }, Promise.resolve()).then(function () {
      var row = { id: id, kind: f.kind, day: f.day || ymd(new Date()), amount: amt, cur: f.cur, party: f.party.trim(), memo: f.memo.trim(), biz: f.kind === "spend" ? !!f.biz : true, files: files, st: "new" };
      return rest("/rest/v1/pt_money", { method: "POST", body: row, prefer: "return=representation" });
    }).then(function () {
      f.files.forEach(function (o) { if (o.prev) URL.revokeObjectURL(o.prev); });
      var kind = f.kind; M.form = blankForm(kind); M.busy = false; M.month = monthOf(ymd(new Date()));
      A().toast("올렸습니다 — 클실장이 읽어서 정리합니다"); load(); mirrorSoon();
    }, function (e) {
      M.busy = false; removeFiles(files.map(function (x) { return x.p; }));
      A().toast("못 올렸습니다: " + (e.message || e) + " — 적은 내용은 그대로 있으니 다시 눌러 주세요"); A().render();
    });
  }
  function rowOf(id) { return (M.rows || []).filter(function (r) { return r.id === id; })[0]; }
  function saveEdit(id) {
    var r = rowOf(id), e = M.edit[id]; if (!r || !e) return;
    var amt = parseAmt(e.amount); if (amt !== null && isNaN(amt)) { A().toast("금액은 숫자로 적어 주세요"); return; }
    var patch = { kind: e.kind, day: e.day || r.day, amount: amt, cur: e.cur, party: String(e.party || "").trim(), memo: String(e.memo || "").trim(), biz: e.kind === "spend" ? !!e.biz : true, st: "ok" };
    M.busy = true; A().render();
    rest("/rest/v1/pt_money?id=eq." + encodeURIComponent(id), { method: "PATCH", body: patch, prefer: "return=minimal" }).then(function () {
      M.busy = false; delete M.edit[id]; M.open = ""; A().toast("저장했습니다"); load(); mirrorSoon();
    }, function (er) { M.busy = false; A().toast("저장하지 못했습니다: " + (er.message || er)); A().render(); });
  }
  function confirmRow(id) {
    rest("/rest/v1/pt_money?id=eq." + encodeURIComponent(id), { method: "PATCH", body: { st: "ok" }, prefer: "return=minimal" }).then(function () { A().toast("확인했습니다"); load(); mirrorSoon(); }, function (er) { A().toast("저장하지 못했습니다: " + (er.message || er)); });
  }
  function del(id) {
    var r = rowOf(id); if (!r) return;
    if (!window.confirm("이 기록을 지울까요?\n\n" + KIND[r.kind].label + " · " + r.day + " · " + money(r.amount, r.cur) + "\n사진도 함께 지워지고 되돌릴 수 없습니다.")) return;
    rest("/rest/v1/pt_money?id=eq." + encodeURIComponent(id), { method: "DELETE", prefer: "return=minimal" }).then(function () {
      removeFiles((r.files || []).map(function (x) { return x.p; })); M.open = ""; A().toast("지웠습니다"); load(); mirrorSoon();
    }, function (er) { A().toast("지우지 못했습니다: " + (er.message || er)); });
  }

  /* ---------- 화면 ---------- */
  function kindChips(cur, attr) {
    return '<div class="mny-kinds">' + KINDS.map(function (k) {
      return '<button type="button" class="mny-kind' + (k[0] === cur ? " on" : "") + '" style="--c:' + k[4] + '" ' + attr + '="' + k[0] + '"><b>' + k[1] + "</b><span>" + k[2] + "</span></button>";
    }).join("") + "</div>";
  }
  function curSel(cur, attr) { return '<select class="mny-cur" ' + attr + ">" + CURS.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === cur ? " selected" : "") + ">" + c[1] + "</option>"; }).join("") + "</select>"; }
  function bizToggle(on, attr) {
    return '<div class="mny-biz"><button type="button" class="chip' + (on ? " on" : "") + '" ' + attr + '="1">사업에 쓴 돈</button><button type="button" class="chip' + (!on ? " on" : "") + '" ' + attr + '="0">개인 생활비</button></div>';
  }
  function formHtml() {
    var f = M.form, dis = M.busy ? " disabled" : "";
    var pics = f.files.map(function (o, i) {
      return '<div class="mny-pic">' + (o.prev ? '<img src="' + o.prev + '" alt="">' : '<div class="mny-pdf">' + esc(o.ext.toUpperCase()) + "<br>" + esc((o.name || "").slice(0, 14)) + "</div>") + '<button type="button" class="mny-x" data-m="rmfile" data-i="' + i + '" aria-label="이 사진 빼기">×</button></div>';
    }).join("");
    return '<div class="card mny-form"><h2>돈이 오간 것 올리기</h2>' + kindChips(f.kind, "data-mkind") +
      '<div class="mny-add">' +
      '<label class="btn mny-cam"><input type="file" accept="image/*" capture="environment" data-mfile="cam" hidden' + dis + ">📷 사진 찍기</label>" +
      '<label class="btn ghost"><input type="file" accept="image/*,application/pdf,.xlsx,.xls,.csv" multiple data-mfile="pick" hidden' + dis + ">🖼 파일 고르기</label></div>" +
      (pics ? '<div class="mny-pics">' + pics + "</div>" : '<p class="note">송금 캡처·인보이스·영수증을 찍거나 고르면 됩니다. 여러 장도 됩니다. 은행 거래 내역(엑셀·PDF)은 [내역 파일]을 고르고 올려 주세요. PC에서는 파일을 이 화면에 끌어다 놓거나, 캡처를 복사해 Ctrl+V 로 붙여도 됩니다.</p>') +
      '<p class="note mny-opt">아래 칸은 비워 두셔도 됩니다 — 클실장이 사진을 읽어 채웁니다.</p>' +
      '<div class="mny-row"><label>날짜<input type="date" data-mf="day" value="' + esc(f.day) + '"></label>' +
      '<label class="grow">금액<span class="mny-amt"><input type="text" inputmode="decimal" data-mf="amount" placeholder="비워 두면 사진에서 읽음" value="' + esc(f.amount) + '">' + curSel(f.cur, 'data-mf="cur"') + "</span></label></div>" +
      '<label class="mny-l">' + PARTY[f.kind] + '<input type="text" data-mf="party" value="' + esc(f.party) + '" placeholder="예) ' + (f.kind === "in" ? "김○○ 손님" : f.kind === "remit" ? "센트비" : f.kind === "pay" ? "블루웨이브" : f.kind === "doc" ? "케이뱅크 2026년 1~12월" : "주유소") + '"></label>' +
      (f.kind === "spend" ? bizToggle(f.biz, "data-mbiz") : "") +
      '<label class="mny-l">메모<textarea data-mf="memo" placeholder="어느 손님 건인지, 무엇에 썼는지">' + esc(f.memo) + "</textarea></label>" +
      '<button type="button" class="btn ok mny-go" data-m="submit"' + dis + ">" + (M.busy ? "올리는 중…" : "올리기") + "</button></div>";
  }
  function sums(rows) {
    var out = {};
    rows.forEach(function (r) {
      if (r.kind === "doc") return;
      var k = r.kind === "spend" && !r.biz ? "spendp" : r.kind; out[k] = out[k] || { n: 0, miss: 0, by: {} };
      out[k].n++; if (r.amount == null) out[k].miss++; else out[k].by[r.cur] = (out[k].by[r.cur] || 0) + Number(r.amount);
    });
    return out;
  }
  function sumHtml(rows) {
    var s = sums(rows), order = [["in", "받은 돈"], ["remit", "해외송금"], ["pay", "현지 결제"], ["spend", "사업 지출"], ["spendp", "개인 지출"]];
    var cells = order.map(function (o) {
      var v = s[o[0]]; if (!v) return '<div class="mny-sum"><span>' + o[1] + "</span><b>—</b></div>";
      var amt = Object.keys(v.by).map(function (c) { return money(v.by[c], c); }).join(" · ") || "금액 없음";
      return '<div class="mny-sum"><span>' + o[1] + " " + v.n + "건</span><b>" + amt + "</b>" + (v.miss ? "<i>금액 없는 것 " + v.miss + "건</i>" : "") + "</div>";
    }).join("");
    return '<div class="mny-sums">' + cells + "</div>";
  }
  function badge(r) {
    if (r.st === "new") return '<span class="mny-st new">클실장이 읽을 차례</span>';
    if (r.st === "read") return '<span class="mny-st read">클실장이 채움 · 확인해 주세요</span>';
    return "";
  }
  function rowHtml(r) {
    var k = KIND[r.kind] || KIND["in"], open = M.open === r.id, pics = (r.files || []).length;
    var head = '<button type="button" class="mny-head" data-m="open" data-id="' + esc(r.id) + '"><span class="mny-tag" style="--c:' + k.color + '">' + k.label + (r.kind === "spend" && !r.biz ? "·개인" : "") + "</span>" +
      '<span class="mny-day">' + esc(String(r.day).slice(5).replace("-", "/")) + "</span>" +
      '<span class="mny-who">' + esc(r.party || r.memo || (r.kind === "doc" ? ((r.files || [])[0] || {}).n || "" : pics ? "사진 " + pics + "장" : "")) + "</span>" +
      '<b class="mny-val' + (r.amount == null ? " none" : "") + '">' + (r.kind === "doc" && r.amount == null ? "파일 " + pics + "개" : money(r.amount, r.cur)) + "</b></button>";
    if (!open) return '<div class="mny-item">' + head + (r.st !== "ok" ? '<div class="mny-sub">' + badge(r) + (r.st === "read" ? ' <button type="button" class="btn sm ok" data-m="ok" data-id="' + esc(r.id) + '">맞아요</button>' : "") + "</div>" : "") + "</div>";
    var e = M.edit[r.id] || (M.edit[r.id] = { kind: r.kind, day: r.day, amount: r.amount == null ? "" : String(r.amount), cur: r.cur, party: r.party, memo: r.memo, biz: r.biz });
    var imgs = (r.files || []).map(function (f) {
      var u = M.urls[f.p], pdf = /\.(pdf|xlsx|xls|csv)$/i.test(f.p);
      return u ? '<a class="mny-pic" href="' + esc(u) + '" target="_blank" rel="noopener">' + (pdf ? '<div class="mny-pdf">' + esc(extOf(f.p).toUpperCase()) + "<br>열기</div>" : '<img src="' + esc(u) + '" alt="증빙 사진" loading="lazy">') + "</a>" : '<div class="mny-pic"><div class="mny-pdf">불러오는 중</div></div>';
    }).join("");
    var ai = r.ai && r.ai.note ? '<p class="note mny-ai">클실장 메모: ' + esc(r.ai.note) + "</p>" : "";
    return '<div class="mny-item open">' + head + '<div class="mny-body">' + (r.st !== "ok" ? '<div class="mny-sub">' + badge(r) + "</div>" : "") + ai +
      (imgs ? '<div class="mny-pics">' + imgs + "</div>" : "") + kindChips(e.kind, 'data-id="' + esc(r.id) + '" data-mekind') +
      '<div class="mny-row"><label>날짜<input type="date" data-me="day" data-id="' + esc(r.id) + '" value="' + esc(e.day) + '"></label>' +
      '<label class="grow">금액<span class="mny-amt"><input type="text" inputmode="decimal" data-me="amount" data-id="' + esc(r.id) + '" value="' + esc(e.amount) + '">' + curSel(e.cur, 'data-me="cur" data-id="' + esc(r.id) + '"') + "</span></label></div>" +
      '<label class="mny-l">' + PARTY[e.kind] + '<input type="text" data-me="party" data-id="' + esc(r.id) + '" value="' + esc(e.party) + '"></label>' +
      (e.kind === "spend" ? bizToggle(e.biz, 'data-id="' + esc(r.id) + '" data-mebiz') : "") +
      '<label class="mny-l">메모<textarea data-me="memo" data-id="' + esc(r.id) + '">' + esc(e.memo) + "</textarea></label>" +
      '<div class="btns"><button type="button" class="btn ok" data-m="save" data-id="' + esc(r.id) + '"' + (M.busy ? " disabled" : "") + '>저장</button><button type="button" class="btn ghost" data-m="open" data-id="' + esc(r.id) + '">닫기</button><button type="button" class="btn ghost mny-del" data-m="del" data-id="' + esc(r.id) + '">지우기</button></div></div></div>';
  }
  function view() {
    var a = A(); if (!a) return "";
    if (!a.sess()) return a.needLogin();
    if (M.rows === null && !M.loading && !M.err) load();
    var rows = M.rows || [], mm = M.month.split("-");
    var listHtml = M.err ? '<div class="warnbox">기록을 불러오지 못했습니다: ' + esc(M.err) + ' <button type="button" class="btn sm ghost" data-m="reload">다시 불러오기</button></div>'
      : M.rows === null ? '<p class="note">불러오는 중…</p>'
        : !rows.length ? '<p class="note">이 달에 올린 기록이 없습니다.</p>' : rows.map(rowHtml).join("");
    return formHtml() + '<div class="card"><div class="mny-month"><button type="button" class="btn sm ghost" data-m="prev" aria-label="이전 달">◀</button><h2>' + mm[0] + "년 " + (+mm[1]) + '월</h2><button type="button" class="btn sm ghost" data-m="next" aria-label="다음 달">▶</button></div>' +
      (M.rows && rows.length ? sumHtml(rows) : "") + listHtml + "</div>" +
      '<p class="note mny-foot">사진과 기록은 로그인한 사장님만 볼 수 있는 비공개 저장소에 있습니다. 세금 신고와 최종 판단은 세무사 확인을 거칩니다.</p>';
  }

  /* ---------- 이벤트(돈 탭 전용 — data-m… 속성만 본다) ---------- */
  document.addEventListener("click", function (ev) {
    if (!A() || A().S.view !== "money") return;
    var t = ev.target.closest("[data-m],[data-mkind],[data-mbiz],[data-mekind],[data-mebiz]"); if (!t) return;
    var id = t.getAttribute("data-id");
    if (t.hasAttribute("data-mkind")) { var k = t.getAttribute("data-mkind"), old = M.form.kind; M.form.kind = k; if (M.form.cur === KIND[old].cur) M.form.cur = KIND[k].cur; A().render(); return; }
    if (t.hasAttribute("data-mbiz")) { M.form.biz = t.getAttribute("data-mbiz") === "1"; A().render(); return; }
    if (t.hasAttribute("data-mekind")) { if (M.edit[id]) { M.edit[id].kind = t.getAttribute("data-mekind"); A().render(); } return; }
    if (t.hasAttribute("data-mebiz")) { if (M.edit[id]) { M.edit[id].biz = t.getAttribute("data-mebiz") === "1"; A().render(); } return; }
    var a = t.getAttribute("data-m");
    if (a === "submit") return submit();
    if (a === "rmfile") { var o = M.form.files.splice(+t.getAttribute("data-i"), 1)[0]; if (o && o.prev) URL.revokeObjectURL(o.prev); A().render(); return; }
    if (a === "open") { if (M.open === id) { M.open = ""; delete M.edit[id]; } else M.open = id; A().render(); return; }
    if (a === "save") return saveEdit(id);
    if (a === "ok") return confirmRow(id);
    if (a === "del") return del(id);
    if (a === "reload") { M.rows = null; M.err = ""; A().render(); return; }
    if (a === "prev" || a === "next") { M.month = a === "prev" ? prevMonth(M.month) : nextMonth(M.month); M.rows = null; M.err = ""; M.open = ""; A().render(); return; }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target; if (!t || !t.getAttribute) return;
    if (t.hasAttribute("data-mfile")) { var fl = t.files; addFiles(fl); try { t.value = ""; } catch (e) { } return; }
    if (t.getAttribute("data-mf") === "cur") { M.form.cur = t.value; return; }
    if (t.getAttribute("data-me") === "cur") { var e2 = M.edit[t.getAttribute("data-id")]; if (e2) e2.cur = t.value; }
  });
  document.addEventListener("input", function (ev) {   // 치는 동안은 화면을 다시 그리지 않는다(한글 조합이 깨지지 않게) — 값만 기억
    var t = ev.target; if (!t || !t.getAttribute) return;
    var f = t.getAttribute("data-mf"); if (f) { M.form[f] = t.value; return; }
    var e = t.getAttribute("data-me"); if (e) { var ed = M.edit[t.getAttribute("data-id")]; if (ed) ed[e] = t.value; }
  });

  /* ---------- 끌어다 놓기·붙여넣기(PC) — 돈 탭 화면 어디에 놓아도 '올리기' 칸에 들어간다 (원장 261227-118) ---------- */
  function hasFiles(ev) { var dt = ev.dataTransfer; if (!dt) return false; var t = dt.types || []; for (var i = 0; i < t.length; i++) if (t[i] === "Files") return true; return false; }
  function onMoney() { return A() && A().S.view === "money" && A().sess(); }
  var dragN = 0;
  function dragOff() { dragN = 0; document.body.classList.remove("mny-drag"); }
  document.addEventListener("dragenter", function (ev) { if (!onMoney() || !hasFiles(ev)) return; ev.preventDefault(); dragN++; document.body.classList.add("mny-drag"); });
  document.addEventListener("dragover", function (ev) { if (!onMoney() || !hasFiles(ev)) return; ev.preventDefault(); try { ev.dataTransfer.dropEffect = "copy"; } catch (e) { } });
  document.addEventListener("dragleave", function (ev) { if (!onMoney() || !hasFiles(ev)) return; dragN--; if (dragN <= 0) dragOff(); });
  document.addEventListener("drop", function (ev) {
    if (!onMoney() || !hasFiles(ev)) return;
    ev.preventDefault(); dragOff();   // 막지 않으면 브라우저가 그 파일을 열어 필투두 화면이 사라진다
    if (M.busy) { A().toast("올리는 중입니다 — 끝난 뒤 다시 놓아 주세요"); return; }
    var n = ev.dataTransfer.files.length; addFiles(ev.dataTransfer.files); window.scrollTo(0, 0);
    A().toast("파일 " + n + "개를 넣었습니다 — 종류를 확인하고 [올리기]를 눌러 주세요");
  });
  window.addEventListener("blur", dragOff);
  document.addEventListener("paste", function (ev) {   // 캡처를 복사한 뒤 Ctrl+V
    if (!onMoney() || M.busy) return;
    var fl = ev.clipboardData && ev.clipboardData.files; if (!fl || !fl.length) return;
    ev.preventDefault(); addFiles(fl); A().toast("붙여넣은 사진을 넣었습니다 — [올리기]를 눌러 주세요");
  });

  /* ---------- PC 사본(도우미가 켜진 PC 앱에서만) — 클실장이 읽는 자료 ---------- */
  var mt = 0, mirroring = false;
  function mirrorSoon() { clearTimeout(mt); mt = setTimeout(mirror, 4000); }
  function helper(path, body) {
    return fetch(path, body ? { method: "POST", headers: { "X-PT": "1", "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}).then(function (r) { if (!r.ok) throw new Error("도우미 " + r.status); return r.json(); });
  }
  function b64(blob) { return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(String(fr.result).split(",")[1] || ""); }; fr.onerror = rej; fr.readAsDataURL(blob); }); }
  function mirror() {
    var a = A(); if (!a || !a.sess() || !a.S.local || mirroring || navigator.onLine === false) return;
    mirroring = true;
    rest("/rest/v1/pt_money?select=*&order=day.desc,created_at.desc&limit=5000").then(function (rows) {
      rows = rows || [];
      return helper("/api/money/rows", { rows: rows }).then(function (j) {
        var have = {}; (j.have || []).forEach(function (n) { have[n] = 1; });
        var need = []; rows.forEach(function (r) { (r.files || []).forEach(function (f) { var name = String(f.p || "").split("/").pop(); if (name && !have[name]) need.push({ p: f.p, name: name, month: monthOf(r.day) }); }); });
        if (!need.length) return;
        return rest("/storage/v1/object/sign/" + BUCKET, { method: "POST", body: { expiresIn: 600, paths: need.map(function (x) { return x.p; }) } }).then(function (list) {
          var url = {}; (list || []).forEach(function (x) { if (x && x.signedURL) url[x.path] = a.CFG.url + "/storage/v1" + x.signedURL; });
          return need.reduce(function (p, x) {
            return p.then(function () { if (!url[x.p]) return; return fetch(url[x.p]).then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) { return b && b64(b).then(function (s) { return helper("/api/money/put", { name: x.name, month: x.month, b64: s }); }); }); });
          }, Promise.resolve());
        });
      });
    }).then(function () { mirroring = false; }, function () { mirroring = false; });
  }
  setTimeout(mirror, 8000); setInterval(mirror, 10 * 60 * 1000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { mirrorSoon(); if (A() && A().S.view === "money" && M.rows !== null && !M.busy && !M.open && !M.form.files.length) load(); } });

  window.PT_MONEY = { view: view, reload: function () { M.rows = null; M.urls = {}; } };
})();
