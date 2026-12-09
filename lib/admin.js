// 문의 보관함(/admin): ADMIN_PASSWORD(Railway 설정값)로 잠급니다. 없으면 열리지 않습니다.
// 아이디는 아무거나(예: admin), 비밀번호는 ADMIN_PASSWORD.
const crypto = require("crypto");
const { TOPICS } = require("./contact");
const { listInquiries } = require("./store");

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
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:0 auto;padding:24px;background:#f6f7fb;color:#111}h1{font-size:22px}article{background:#fff;border:1px solid #e5e7ef;border-radius:14px;padding:16px 18px;margin:12px 0}header{display:flex;justify-content:space-between;gap:12px}time{color:#666;font-size:14px}.who{margin:8px 0;color:#333}pre{white-space:pre-wrap;font:inherit;background:#f6f7fb;border-radius:10px;padding:12px;margin:8px 0}button{border:1px solid #ccc;background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer}.empty{color:#666}</style></head>
<body><h1>문의 보관함 (${list.length}건)</h1><p class="empty">홈페이지 문의가 여기에 쌓입니다. 1년이 지나면 자동으로 지워집니다.</p>${rows || '<p class="empty">아직 문의가 없어요.</p>'}</body></html>`;
}

module.exports = { adminEnabled, checkAuth, renderAdmin };
