// 문의 보관함(/admin): ADMIN_PASSWORD(Railway 설정값)로 잠급니다. 없으면 열리지 않습니다.
// 아이디는 아무거나(예: admin), 비밀번호는 ADMIN_PASSWORD.
const crypto = require("crypto");
const { TOPICS } = require("./contact");
const { listInquiries } = require("./store");
const { visitSummary } = require("./visits");

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function adminEnabled() {
  return Boolean(process.env.ADMIN_PASSWORD);
}

function checkAuth(req) {
  const pw = process.env.ADMIN_PASSWORD;
  if (!pw) return false;
  const m = String(req.headers.authorization || "").match(/^Basic (.+)$/);
  if (!m) return false;
  const decoded = Buffer.from(m[1], "base64").toString("utf8");
  const given = decoded.slice(decoded.indexOf(":") + 1);
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(pw).digest();
  return crypto.timingSafeEqual(a, b);
}

function renderAdmin() {
  const list = listInquiries();
  const fmt = (iso) => new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
  const rows = list.map((x) => `
  <article>
    <header><b>${esc(TOPICS[x.topic] || x.topic)}</b><time>${esc(fmt(x.at))}</time></header>
    <p class="who">${esc(x.name)}${x.org ? " · " + esc(x.org) : ""} · <a href="${/@/.test(x.contact) ? "mailto:" + esc(x.contact) : "tel:" + esc(x.contact)}">${esc(x.contact)}</a></p>
    <pre>${esc(x.message)}</pre>
    <form method="post" action="/admin/delete" onsubmit="return confirm('이 문의를 지울까요? 되돌릴 수 없어요.')"><input type="hidden" name="id" value="${esc(x.id)}"><button>처리 끝 · 지우기</button></form>
  </article>`).join("");
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>문의 보관함 · 인타임</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:0 auto;padding:24px;background:#f6f7fb;color:#111}h1{font-size:22px}article{background:#fff;border:1px solid #e5e7ef;border-radius:14px;padding:16px 18px;margin:12px 0}header{display:flex;justify-content:space-between;gap:12px}time{color:#666;font-size:14px}.who{margin:8px 0;color:#333}pre{white-space:pre-wrap;font:inherit;background:#f6f7fb;border-radius:10px;padding:12px;margin:8px 0}button{border:1px solid #ccc;background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer}.empty{color:#666}.nav a{font-weight:600}</style></head>
<body><p class="nav"><a href="/admin/stats">📊 방문자 통계 보기</a></p><h1>문의 보관함 (${list.length}건)</h1><p class="empty">홈페이지 문의가 여기에 쌓입니다. 1년이 지나면 자동으로 지워집니다.</p>${rows || '<p class="empty">아직 문의가 없어요.</p>'}</body></html>`;
}

const n = (x) => Number(x).toLocaleString("ko-KR");

function renderStats(now = Date.now()) {
  const s = visitSummary(now, 30);
  const max = Math.max(1, ...s.rows.map((r) => r.visitors));
  const wd = ["일", "월", "화", "수", "목", "금", "토"];
  const label = (day) => {
    const [, m, d] = day.split("-").map(Number);
    return `${m}/${d}(${wd[new Date(day + "T00:00:00Z").getUTCDay()]})`;
  };
  const rows = s.rows.map((r) => `<tr><td>${esc(label(r.day))}</td><td class="bar"><span style="width:${Math.round((r.visitors / max) * 100)}%"></span></td><td>${n(r.visitors)}명</td><td class="sub">${n(r.views)}회</td></tr>`).join("");
  const total = s.sources.reduce((a, [, v]) => a + v, 0) || 1;
  const list = (items, unit) => items.length
    ? items.slice(0, 15).map(([k, v]) => `<li><span>${esc(k)}</span><b>${n(v)}${unit}</b><i>${Math.round((v / total) * 100)}%</i></li>`).join("")
    : '<li class="empty">아직 기록이 없어요.</li>';
  const pages = s.pages.length
    ? s.pages.map(([k, v]) => `<li><span>${esc(k === "/" ? "첫 화면" : k === "/privacy" ? "개인정보 처리방침" : k)}</span><b>${n(v)}회</b></li>`).join("")
    : '<li class="empty">아직 기록이 없어요.</li>';
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>방문자 통계 · 인타임</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:0 auto;padding:24px;background:#f6f7fb;color:#111}h1{font-size:22px}h2{font-size:17px;margin:28px 0 8px}.nav a{font-weight:600}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.card{background:#fff;border:1px solid #e5e7ef;border-radius:14px;padding:14px}.card small{color:#666}.card b{display:block;font-size:26px;margin-top:4px}.card i{font-style:normal;color:#666;font-size:13px}table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5e7ef;border-radius:14px;overflow:hidden}td{padding:6px 10px;border-top:1px solid #f0f1f5;font-size:14px;white-space:nowrap}td.bar{width:55%}td.bar span{display:block;height:10px;border-radius:5px;background:#4f46e5;min-width:2px}.sub{color:#888}ul{list-style:none;padding:0;margin:0;background:#fff;border:1px solid #e5e7ef;border-radius:14px}li{display:flex;gap:10px;padding:8px 14px;border-top:1px solid #f0f1f5}li:first-child{border-top:0}li span{flex:1}li i{font-style:normal;color:#888;width:42px;text-align:right}.empty{color:#666}.note{color:#666;font-size:13px;line-height:1.6}@media(max-width:520px){.cards{grid-template-columns:1fr}}</style></head>
<body><p class="nav"><a href="/admin">← 문의 보관함</a></p><h1>방문자 통계</h1>
<div class="cards"><div class="card"><small>오늘</small><b>${n(s.today.visitors)}명</b><i>화면 ${n(s.today.views)}회</i></div><div class="card"><small>최근 7일</small><b>${n(s.week.visitors)}명</b><i>화면 ${n(s.week.views)}회</i></div><div class="card"><small>최근 30일</small><b>${n(s.month.visitors)}명</b><i>화면 ${n(s.month.views)}회</i></div></div>
<h2>어디서 들어왔나요? (최근 30일, 방문자 기준)</h2><ul>${list(s.sources, "명")}</ul>
<h2>많이 본 화면 (최근 30일)</h2><ul>${pages}</ul>
<h2>날짜별 방문자 (한국 시간)</h2><table>${rows}</table>
<p class="note">· 방문자: 같은 날 같은 사람(같은 기기·인터넷)은 한 번만 셉니다. 7일·30일 방문자는 날마다의 방문자를 더한 값이라, 여러 날 온 사람은 여러 번 들어갑니다.<br>· 화면: 페이지가 열린 횟수(새로고침 포함).<br>· 자동 프로그램(로봇)은 빼고 셉니다. 브라우저의 추적 차단 기능을 쓰는 사람은 빠질 수 있습니다.<br>· 직접 방문: 주소를 직접 쳤거나, 즐겨찾기·메신저·앱처럼 출처가 안 남는 경우입니다. 링크 끝에 <code>?utm_source=이름</code>을 붙여 공유하면 그 이름으로 따로 셉니다(예: intimecorp.com/?utm_source=youtube).<br>· IP 주소 등 개인정보는 저장하지 않고, 숫자만 1년 남짓 보관합니다.</p>
</body></html>`;
}

module.exports = { adminEnabled, checkAuth, renderAdmin, renderStats };
