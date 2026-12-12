// 방문자 통계: 홈페이지 화면이 열릴 때 브라우저가 보내는 신호(/api/visit)를 하루 단위로 셉니다.
// 자바스크립트를 실행하지 않는 로봇(해킹 시도, 링크 미리보기 등)은 자연히 빠집니다.
// 개인정보를 남기지 않습니다: IP 주소는 저장하지 않고, 같은 날 같은 사람을 한 번만 세기 위한
// 익명 코드(되돌릴 수 없는 값)만 그날 하루 동안 쓰고 다음 날 지웁니다. 남는 것은 숫자뿐입니다.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { dataDir } = require("./store");

const KEEP_DAYS = 400; // 1년 남짓 숫자 보관
const MAX_VISITORS_PER_DAY = 50000;
const MAX_VIEWS_PER_VISITOR = 100;

const BOT_UA = /bot|crawl|spider|slurp|scrap|facebookexternalhit|preview|headless|phantom|python|curl|wget|okhttp|go-http|java\/|axios|node-fetch|undici|httpclient|checker|monitor|lighthouse|iPhone OS 13_2_3 like/i;

// 유입 경로 이름(대표님이 보기 쉬운 한국어)
const SOURCES = [
  [/(^|\.)naver\.(com|me)$/, "네이버"],
  [/(^|\.)google\./, "구글"],
  [/(^|\.)daum\.net$|(^|\.)kakao\.com$/, "다음·카카오"],
  [/(^|\.)instagram\.com$/, "인스타그램"],
  [/(^|\.)facebook\.com$|(^|\.)fb\.me$/, "페이스북"],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, "유튜브"],
  [/(^|\.)threads\.(net|com)$/, "스레드"],
  [/(^|\.)(x|twitter)\.com$|^t\.co$/, "X(트위터)"],
  [/(^|\.)bing\.com$/, "빙"],
  [/(^|\.)aieo\.kr$/, "바이브 코딩 클래스(aieo.kr)"],
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, "링크드인"],
  [/(^|\.)daangn\.com$/, "당근"],
];
const APP_UA = [
  [/KAKAOTALK/i, "카카오톡"],
  [/Instagram/i, "인스타그램"],
  [/FBAN|FBAV|FB_IAB/i, "페이스북"],
  [/NAVER\(inapp|NAVER\/|whale.*naver/i, "네이버"],
  [/ Line\//i, "라인"],
  [/Threads/i, "스레드"],
];
const DIRECT = "직접 방문(주소 입력·즐겨찾기·메신저 등)";

const kstDay = (now) => new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
const fileOf = () => path.join(dataDir(), "visits.json");
const secretFile = () => path.join(dataDir(), "visits-secret");

let cache = null; // { file, data }
let secret = null; // { file, value }

function load() {
  const file = fileOf();
  if (cache && cache.file === file) return cache.data;
  let data = { days: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (parsed && typeof parsed.days === "object") data = parsed;
  } catch {}
  cache = { file, data };
  return data;
}

function save(data) {
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = fileOf() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, fileOf());
}

// 서버를 다시 켜도 같은 날 같은 사람을 두 번 세지 않도록 비밀값을 저장 공간에 둡니다.
function getSecret() {
  const file = secretFile();
  if (secret && secret.file === file) return secret.value;
  let value = "";
  try { value = fs.readFileSync(file, "utf8").trim(); } catch {}
  if (!value) {
    value = crypto.randomBytes(32).toString("hex");
    try {
      fs.mkdirSync(dataDir(), { recursive: true });
      fs.writeFileSync(file, value, { mode: 0o600 });
    } catch {}
  }
  secret = { file, value };
  return value;
}

function isBot(ua) {
  return !ua || BOT_UA.test(ua);
}

function hostOf(ref) {
  try {
    const u = new URL(String(ref));
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

// 어디서 들어왔는지. siteHost(우리 홈페이지)에서 온 것은 null(홈페이지 안에서 이동).
function classifySource({ ref, utm, ua, siteHost }) {
  const tag = String(utm || "").trim().slice(0, 30).replace(/[^\p{L}\p{N}_.\- ]/gu, "");
  if (tag) {
    if (/kakao|카톡|카카오/i.test(tag)) return "카카오톡";
    const known = SOURCES.find(([re]) => re.test(tag.toLowerCase() + ".com"));
    return known ? known[1] : tag.toLowerCase();
  }
  const host = hostOf(ref);
  const own = String(siteHost || "").toLowerCase().replace(/^www\./, "").replace(/:\d+$/, "");
  if (host && (host === own || host === "intimecorp.com" || host.endsWith(".up.railway.app"))) return null;
  if (host) {
    const known = SOURCES.find(([re]) => re.test(host));
    return known ? known[1] : host.slice(0, 60);
  }
  const app = APP_UA.find(([re]) => re.test(ua || ""));
  return app ? app[1] : DIRECT;
}

function pageOf(p) {
  const s = String(p || "/");
  if (s === "/" || s === "/index.html") return "/";
  if (s === "/privacy" || s === "/privacy.html") return "/privacy";
  return "기타";
}

function bump(obj, key, n = 1) {
  obj[key] = (obj[key] || 0) + n;
}

// 방문 한 번 기록. 기록했으면 true.
function recordVisit({ ip, ua, path: p, ref, utm, siteHost }, now = Date.now()) {
  if (isBot(ua)) return false;
  const data = load();
  const day = kstDay(now);
  // 지난 날의 익명 코드는 지우고 숫자만 남깁니다. 오래된 날은 통째로 지웁니다.
  const oldest = kstDay(now - KEEP_DAYS * 86400000);
  for (const d of Object.keys(data.days)) {
    if (d < oldest) delete data.days[d];
    else if (d !== day && data.days[d].ids) delete data.days[d].ids;
  }
  const today = (data.days[day] ||= { views: 0, visitors: 0, sources: {}, pages: {}, ids: {} });
  today.ids ||= {};
  const id = crypto.createHmac("sha256", getSecret()).update(`${day}|${ip}|${ua}`).digest("hex").slice(0, 20);
  const seen = today.ids[id];
  if (seen === undefined) {
    if (today.visitors >= MAX_VISITORS_PER_DAY) return false;
    today.visitors += 1;
    today.ids[id] = 0;
    const src = classifySource({ ref, utm, ua, siteHost });
    bump(today.sources, src === null ? DIRECT : src);
  } else if (seen >= MAX_VIEWS_PER_VISITOR) {
    return false;
  }
  today.ids[id] += 1;
  today.views += 1;
  bump(today.pages, pageOf(p));
  save(data);
  return true;
}

// 관리자 화면용 요약: 최근 days일(오늘 포함), 날짜는 한국 시간 기준.
function visitSummary(now = Date.now(), days = 30) {
  const data = load();
  const rows = [];
  const sources = {};
  const pages = {};
  for (let i = 0; i < days; i++) {
    const day = kstDay(now - i * 86400000);
    const d = data.days[day] || {};
    rows.push({ day, visitors: d.visitors || 0, views: d.views || 0 });
    for (const [k, v] of Object.entries(d.sources || {})) bump(sources, k, v);
    for (const [k, v] of Object.entries(d.pages || {})) bump(pages, k, v);
  }
  const sum = (list, key) => list.reduce((a, r) => a + r[key], 0);
  const sorted = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
  return {
    rows,
    today: rows[0],
    week: { visitors: sum(rows.slice(0, 7), "visitors"), views: sum(rows.slice(0, 7), "views") },
    month: { visitors: sum(rows, "visitors"), views: sum(rows, "views") },
    sources: sorted(sources),
    pages: sorted(pages),
  };
}

function resetVisitCache() {
  cache = null;
  secret = null;
}

module.exports = { recordVisit, visitSummary, classifySource, isBot, kstDay, resetVisitCache, DIRECT };
