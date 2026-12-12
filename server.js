// 인타임 회사 홈페이지 서버
// public/ 폴더의 화면을 보여 주고, 협업 문의(/api/contact)를 받아 support@intimecorp.com 메일로 알려 줍니다.
// 외부 패키지 없이 Node 기본 기능만 씁니다.
const http = require("http");
const fs = require("fs");
const path = require("path");
const { validateContact, formatContactAlert, createRateLimiter } = require("./lib/contact");
const { sendMail, mailConfigured, browserRelay, relayRequest } = require("./lib/mail");
const { saveInquiry, deleteInquiry } = require("./lib/store");
const { adminEnabled, checkAuth, renderAdmin, renderStats } = require("./lib/admin");
const { recordVisit } = require("./lib/visits");

// 문의 알림: support@intimecorp.com 메일로 보냅니다.
const notifyAll = (text, data) => sendMail(text, data);
const anyNotifier = () => mailConfigured();

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const SITE_URL = (process.env.SITE_URL || "https://intimecorp.com").replace(/\/$/, "");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
};

function send(res, status, body, type = "text/plain; charset=utf-8", extra = {}) {
  res.writeHead(status, { "Content-Type": type, ...SECURITY_HEADERS, ...extra });
  res.end(body);
}
const sendJson = (res, status, obj) => send(res, status, JSON.stringify(obj), "application/json; charset=utf-8", { "Cache-Control": "no-store" });

function clientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return fwd || req.socket.remoteAddress || "unknown";
}

function readBody(req, limit = 20000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

// relay: 서버가 직접 보내지 않고, 검사를 통과한 문의를 방문자 브라우저가 FormSubmit으로 보내게 합니다.
// (FormSubmit은 서버에서 보내는 요청을 막아서(403) 브라우저에서 보내야 합니다.)
// save: 문의를 서버 저장 공간에 먼저 저장해 메일이 실패해도 사라지지 않게 합니다(기본 설정일 때).
function createServer({ notify, canNotify = anyNotifier, limiter = createRateLimiter(), relay, save, visitLimiter = createRateLimiter({ max: 120, windowMs: 60 * 60 * 1000 }) } = {}) {
  const defaults = notify === undefined;
  const useRelay = relay !== undefined ? relay : defaults && browserRelay();
  if (save === undefined) save = defaults ? saveInquiry : null;
  notify = notify || notifyAll;
  async function handleContact(req, res) {
    let body;
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch (e) {
      return sendJson(res, e.status || 400, { error: "보낸 내용을 읽지 못했어요. 다시 시도해 주세요." });
    }
    // 사람에게는 안 보이는 칸(website)이 채워져 있으면 자동 프로그램으로 보고 조용히 넘깁니다.
    if (body && body.website) return sendJson(res, 200, { ok: true });
    const result = validateContact(body);
    if (!result.ok) return sendJson(res, 400, { error: result.error });
    if (!limiter(clientIp(req))) {
      return sendJson(res, 429, { error: "잠시 뒤에 다시 보내 주세요. 짧은 시간에 문의가 너무 많이 왔어요." });
    }
    let saved = false;
    if (save) {
      try {
        save(result.data);
        saved = true;
      } catch (e) {
        console.error("문의 저장 실패:", e.message);
      }
    }
    if (!saved && !canNotify()) {
      console.error("문의 알림 메일 설정이 없어 문의를 받을 수 없어요.");
      return sendJson(res, 503, { error: "지금은 문의를 받을 수 없어요. 잠시 뒤에 다시 시도해 주세요." });
    }
    const text = formatContactAlert(result.data);
    // saved: 이미 저장됐으니 방문자에게 바로 접수 완료를 보여 주고, 메일은 덤으로 보냅니다.
    if (useRelay) return sendJson(res, 200, { ok: true, saved, relay: relayRequest(text, result.data) });
    const sent = await notify(text, result.data);
    if (!sent && !saved) return sendJson(res, 502, { error: "문의를 전달하지 못했어요. 잠시 뒤에 다시 시도해 주세요." });
    return sendJson(res, 200, { ok: true });
  }

  // 문의 보관함: ADMIN_PASSWORD로 잠금(브라우저 기본 로그인 창)
  async function handleAdmin(req, res, url) {
    const noStore = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
    if (!adminEnabled()) return send(res, 404, "Not Found");
    if (!checkAuth(req)) {
      return send(res, 401, "로그인이 필요해요.", "text/plain; charset=utf-8", { ...noStore, "WWW-Authenticate": 'Basic realm="intime-admin", charset="UTF-8"' });
    }
    if (url.pathname === "/admin/delete") {
      if (req.method !== "POST") return send(res, 405, "Method Not Allowed");
      // 다른 사이트에서 몰래 보내는 요청 막기
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, "Forbidden");
      const id = new URLSearchParams(await readBody(req, 2000)).get("id") || "";
      deleteInquiry(id);
      return send(res, 303, "", "text/plain; charset=utf-8", { ...noStore, Location: "/admin" });
    }
    if (req.method !== "GET") return send(res, 405, "Method Not Allowed");
    if (url.pathname === "/admin/stats") return send(res, 200, renderStats(), TYPES[".html"], noStore);
    return send(res, 200, renderAdmin(), TYPES[".html"], noStore);
  }

  // 방문 통계 신호: 화면이 열릴 때 브라우저가 보냅니다. 실패해도 방문자에게는 아무 영향이 없습니다.
  async function handleVisit(req, res) {
    const noBody = { "Cache-Control": "no-store" };
    try {
      const body = JSON.parse((await readBody(req, 2000)) || "{}");
      const ip = clientIp(req);
      if (visitLimiter(ip)) {
        recordVisit({
          ip,
          ua: String(req.headers["user-agent"] || ""),
          path: body.p,
          ref: body.r,
          utm: body.u,
          siteHost: req.headers.host,
        });
      }
    } catch (e) {
      if (e.status !== 413 && !(e instanceof SyntaxError)) console.error("방문 기록 실패:", e.message);
    }
    return send(res, 204, "", "text/plain; charset=utf-8", noBody);
  }

  function serveStatic(req, res, urlPath) {
    let rel;
    try {
      rel = decodeURIComponent(urlPath);
    } catch {
      return send(res, 400, "Bad Request");
    }
    if (rel === "/") rel = "/index.html";
    if (rel === "/privacy") rel = "/privacy.html";
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, "Forbidden");
    fs.readFile(file, (err, data) => {
      if (err) {
        return fs.readFile(path.join(PUBLIC_DIR, "404.html"), (e2, page) =>
          e2 ? send(res, 404, "Not Found") : send(res, 404, page, TYPES[".html"]));
      }
      const ext = path.extname(file).toLowerCase();
      const isHtml = ext === ".html";
      send(res, 200, req.method === "HEAD" ? "" : data, TYPES[ext] || "application/octet-stream", {
        "Cache-Control": isHtml ? "no-cache" : "public, max-age=86400",
      });
    });
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname === "/healthz") return send(res, 200, "ok");
      if (url.pathname === "/robots.txt") {
        return send(res, 200, `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);
      }
      if (url.pathname === "/sitemap.xml") {
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${SITE_URL}/</loc></url>\n  <url><loc>${SITE_URL}/privacy</loc></url>\n</urlset>\n`;
        return send(res, 200, xml, TYPES[".xml"]);
      }
      if (url.pathname === "/api/contact") {
        if (req.method !== "POST") return sendJson(res, 405, { error: "Method Not Allowed" });
        return await handleContact(req, res);
      }
      if (url.pathname === "/api/visit") {
        if (req.method !== "POST") return send(res, 405, "Method Not Allowed");
        return await handleVisit(req, res);
      }
      if (url.pathname === "/admin" || url.pathname === "/admin/delete" || url.pathname === "/admin/stats") return await handleAdmin(req, res, url);
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method Not Allowed");
      return serveStatic(req, res, url.pathname);
    } catch (e) {
      console.error("Server error:", e.message);
      if (!res.headersSent) sendJson(res, 500, { error: "잠시 문제가 생겼어요. 다시 시도해 주세요." });
    }
  });
}

if (require.main === module) {
  createServer().listen(PORT, () => {
    console.log(`인타임 홈페이지 서버 시작: 포트 ${PORT}`);
  });
}

module.exports = { createServer, notifyAll };
