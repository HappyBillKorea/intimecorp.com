const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "visits-"));
const { recordVisit, visitSummary, classifySource, isBot, kstDay, resetVisitCache, DIRECT } = require("../lib/visits");
const { createServer } = require("../server");

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const DAY = Date.parse("2026-12-12T03:00:00Z"); // 한국 12/12 낮 12시

function fresh() {
  for (const f of fs.readdirSync(process.env.DATA_DIR)) fs.rmSync(path.join(process.env.DATA_DIR, f));
  resetVisitCache();
}

test("날짜는 한국 시간 기준으로 나눈다", () => {
  assert.equal(kstDay(Date.parse("2026-12-11T14:59:00Z")), "2026-12-11");
  assert.equal(kstDay(Date.parse("2026-12-11T15:00:00Z")), "2026-12-12");
});

test("로봇과 해킹 시도 프로그램은 세지 않는다", () => {
  assert.equal(isBot(""), true);
  assert.equal(isBot("facebookexternalhit/1.1; kakaotalk-scrap/1.0"), true);
  assert.equal(isBot("Mozilla/5.0 (compatible; Googlebot/2.1)"), true);
  assert.equal(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 13_2_3 like Mac OS X) AppleWebKit/605.1.15"), true);
  assert.equal(isBot(CHROME), false);
  assert.equal(isBot(IPHONE), false);
});

test("유입 경로를 쉬운 이름으로 나눈다", () => {
  const c = (o) => classifySource({ siteHost: "intimecorp.com", ua: CHROME, ...o });
  assert.equal(c({ ref: "https://search.naver.com/" }), "네이버");
  assert.equal(c({ ref: "https://www.google.com/" }), "구글");
  assert.equal(c({ ref: "https://l.instagram.com/" }), "인스타그램");
  assert.equal(c({ ref: "https://aieo.kr/" }), "바이브 코딩 클래스(aieo.kr)");
  assert.equal(c({ ref: "https://blog.example.org/a" }), "blog.example.org");
  assert.equal(c({ ref: "" }), DIRECT);
  assert.equal(c({ ref: "", ua: IPHONE + " KAKAOTALK 10.0" }), "카카오톡");
  assert.equal(c({ ref: "https://intimecorp.com/privacy" }), null);
  assert.equal(c({ ref: "https://www.google.com/", utm: "youtube" }), "유튜브");
  assert.equal(c({ utm: "kakao" }), "카카오톡");
  assert.equal(c({ utm: "<script>" }), "script");
});

test("같은 날 같은 사람은 방문자 한 번, 화면은 열린 만큼 센다", () => {
  fresh();
  assert.equal(recordVisit({ ip: "1.1.1.1", ua: CHROME, path: "/", ref: "https://search.naver.com/" }, DAY), true);
  recordVisit({ ip: "1.1.1.1", ua: CHROME, path: "/privacy", ref: "https://intimecorp.com/" }, DAY + 1000);
  recordVisit({ ip: "2.2.2.2", ua: IPHONE, path: "/", ref: "" }, DAY + 2000);
  assert.equal(recordVisit({ ip: "3.3.3.3", ua: "curl/8.0", path: "/" }, DAY), false);
  const s = visitSummary(DAY);
  assert.deepEqual(s.today, { day: "2026-12-12", visitors: 2, views: 3 });
  assert.deepEqual(Object.fromEntries(s.sources), { 네이버: 1, [DIRECT]: 1 });
  assert.deepEqual(Object.fromEntries(s.pages), { "/": 2, "/privacy": 1 });
  assert.equal(s.rows.length, 30);
});

test("IP 주소는 저장하지 않고, 지난 날의 익명 코드는 지워 숫자만 남긴다", () => {
  fresh();
  recordVisit({ ip: "203.0.113.77", ua: CHROME, path: "/" }, DAY);
  let raw = fs.readFileSync(path.join(process.env.DATA_DIR, "visits.json"), "utf8");
  assert.doesNotMatch(raw, /203\.0\.113\.77/);
  recordVisit({ ip: "203.0.113.77", ua: CHROME, path: "/" }, DAY + 86400000);
  raw = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, "visits.json"), "utf8"));
  assert.equal(raw.days["2026-12-12"].ids, undefined);
  assert.equal(raw.days["2026-12-12"].visitors, 1);
  const s = visitSummary(DAY + 86400000);
  assert.equal(s.week.visitors, 2);
  assert.equal(s.rows[1].visitors, 1);
});

test("서버를 다시 켜도 같은 날 같은 사람을 두 번 세지 않는다", () => {
  fresh();
  recordVisit({ ip: "1.1.1.1", ua: CHROME, path: "/" }, DAY);
  resetVisitCache();
  recordVisit({ ip: "1.1.1.1", ua: CHROME, path: "/" }, DAY + 5000);
  assert.equal(visitSummary(DAY).today.visitors, 1);
  assert.equal(visitSummary(DAY).today.views, 2);
});

test("1년 넘게 지난 날의 숫자는 지운다", () => {
  fresh();
  recordVisit({ ip: "1.1.1.1", ua: CHROME, path: "/" }, DAY);
  recordVisit({ ip: "1.1.1.1", ua: CHROME, path: "/" }, DAY + 401 * 86400000);
  const raw = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, "visits.json"), "utf8"));
  assert.equal(raw.days["2026-12-12"], undefined);
});

async function withServer(opts, fn) {
  const server = createServer(opts);
  await new Promise((r) => server.listen(0, r));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

test("/api/visit: 브라우저 신호를 기록하고, 이상한 내용에도 조용히 204로 답한다", async () => {
  fresh();
  await withServer({}, async (base) => {
    const ok = await fetch(`${base}/api/visit`, { method: "POST", headers: { "User-Agent": CHROME, "Content-Type": "text/plain" }, body: JSON.stringify({ p: "/", r: "https://l.instagram.com/", u: "" }) });
    assert.equal(ok.status, 204);
    const bad = await fetch(`${base}/api/visit`, { method: "POST", headers: { "User-Agent": CHROME }, body: "{not json" });
    assert.equal(bad.status, 204);
    const big = await fetch(`${base}/api/visit`, { method: "POST", headers: { "User-Agent": CHROME }, body: "x".repeat(5000) }).catch(() => ({ status: 204 }));
    assert.equal(big.status, 204);
    assert.equal((await fetch(`${base}/api/visit`)).status, 405);
  });
  const s = visitSummary();
  assert.equal(s.today.visitors, 1);
  assert.deepEqual(s.sources, [["인스타그램", 1]]);
});

test("방문자 통계 화면(/admin/stats)은 비밀번호로 잠기고, 숫자와 유입 경로를 보여 준다", async () => {
  fresh();
  recordVisit({ ip: "1.1.1.1", ua: CHROME, path: "/", ref: "https://evil.example/<b>x</b>" });
  delete process.env.ADMIN_PASSWORD;
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/admin/stats`)).status, 404);
  });
  process.env.ADMIN_PASSWORD = "pw-test-123";
  try {
    await withServer({}, async (base) => {
      assert.equal((await fetch(`${base}/admin/stats`)).status, 401);
      const auth = { Authorization: "Basic " + Buffer.from("admin:pw-test-123").toString("base64") };
      const r = await fetch(`${base}/admin/stats`, { headers: auth });
      assert.equal(r.status, 200);
      const html = await r.text();
      assert.match(html, /방문자 통계/);
      assert.match(html, /evil\.example/);
      assert.doesNotMatch(html, /<b>x<\/b>/);
      assert.match(html, /1명/);
      const admin = await (await fetch(`${base}/admin`, { headers: auth })).text();
      assert.match(admin, /\/admin\/stats/);
    });
  } finally {
    delete process.env.ADMIN_PASSWORD;
  }
});

test("홈페이지 화면에 방문 신호 코드가 있고, 처리방침에 방문 통계를 알린다", () => {
  for (const f of ["index.html", "privacy.html"]) {
    const html = fs.readFileSync(path.join(__dirname, "..", "public", f), "utf8");
    assert.match(html, /sendBeacon\("\/api\/visit"/);
  }
  const privacy = fs.readFileSync(path.join(__dirname, "..", "public", "privacy.html"), "utf8");
  assert.match(privacy, /방문 통계/);
  assert.match(privacy, /IP 주소 등 개인을 알아볼 수 있는 정보는 저장하지 않습니다/);
});
