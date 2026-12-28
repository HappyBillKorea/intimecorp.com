const test = require("node:test");
const assert = require("node:assert");
const { validateContact, formatContactAlert, createRateLimiter } = require("../lib/contact");
const { createServer } = require("../server");

const good = { topic: "interview", name: "홍길동", contact: "010-1234-5678", org: "", message: "출연하고 싶습니다. 관세사예요.", agree: true };

test("올바른 문의는 통과한다", () => {
  const r = validateContact(good);
  assert.equal(r.ok, true);
  assert.equal(r.data.name, "홍길동");
});

test("이메일 연락처도 받는다", () => {
  assert.equal(validateContact({ ...good, contact: "a@b.co" }).ok, true);
});

test("빠진 항목이나 잘못된 값은 막는다", () => {
  assert.equal(validateContact({ ...good, topic: "x" }).ok, false);
  assert.equal(validateContact({ ...good, name: " " }).ok, false);
  assert.equal(validateContact({ ...good, contact: "전화 주세요" }).ok, false);
  assert.equal(validateContact({ ...good, message: "hi" }).ok, false);
  assert.equal(validateContact({ ...good, message: "가".repeat(2001) }).ok, false);
  assert.equal(validateContact({ ...good, agree: false }).ok, false);
  assert.equal(validateContact(null).ok, false);
});

test("알림 문구에 문의 종류와 연락처가 들어간다", () => {
  const text = formatContactAlert(validateContact({ ...good, org: "OO관세법인" }).data);
  assert.match(text, /여강해 TV 출연 문의/);
  assert.match(text, /소속: OO관세법인/);
  assert.match(text, /010-1234-5678/);
});

test("같은 주소에서 너무 많이 보내면 막는다", () => {
  const allow = createRateLimiter({ max: 2, windowMs: 1000 });
  assert.equal(allow("ip", 0), true);
  assert.equal(allow("ip", 1), true);
  assert.equal(allow("ip", 2), false);
  assert.equal(allow("ip", 1500), true);
});

async function withServer(opts, fn) {
  const server = createServer(opts);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}
const post = (base, body) => fetch(`${base}/api/contact`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("문의를 보내면 알림이 간다", async () => {
  const sent = [];
  await withServer({ canNotify: () => true, notify: async (t) => { sent.push(t); return true; } }, async (base) => {
    const res = await post(base, good);
    assert.equal(res.status, 200);
    assert.equal(sent.length, 1);
  });
});

test("자동 프로그램(숨은 칸 채움)은 알림 없이 넘긴다", async () => {
  const sent = [];
  await withServer({ canNotify: () => true, notify: async (t) => { sent.push(t); return true; } }, async (base) => {
    const res = await post(base, { ...good, website: "spam" });
    assert.equal(res.status, 200);
    assert.equal(sent.length, 0);
  });
});

test("알림 설정이 없으면 접수했다고 속이지 않는다", async () => {
  await withServer({ canNotify: () => false, notify: async () => true }, async (base) => {
    const res = await post(base, good);
    assert.equal(res.status, 503);
  });
});

test("첫 화면과 처리방침이 열리고, 폴더 밖 파일은 못 연다", async () => {
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.equal((await fetch(`${base}/privacy`)).status, 200);
    assert.equal((await fetch(`${base}/healthz`)).status, 200);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
    assert.notEqual((await fetch(`${base}/..%2fserver.js`)).status, 200);
  });
});

test("홈페이지에 '소개팅' 표현이 없다", () => {
  const fs = require("fs");
  const path = require("path");
  for (const f of ["index.html", "privacy.html"]) {
    const html = fs.readFileSync(path.join(__dirname, "..", "public", f), "utf8");
    assert.doesNotMatch(html, /소개팅|데이팅/);
  }
});

test("위드타임 로고와 앱 화면이 열리고, withtime.kr로 연결된다", async () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.match(html, /https:\/\/withtime\.kr/);
  await withServer({}, async (base) => {
    for (const f of ["withtime-logo.png", "signup.webp", "home.webp", "list.webp"]) {
      const res = await fetch(`${base}/timemarket/${f}`);
      assert.equal(res.status, 200, f);
      if (f.endsWith(".webp")) assert.equal(res.headers.get("content-type"), "image/webp");
    }
  });
});

test("위드타임 로고는 대표가 정한 새 로고(WithTime, 600x193)로 바뀌어 있다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.ok(html.includes('src="/timemarket/withtime-logo.png?v=2" alt="위드타임 WithTime" width="180" height="58"'));
  const png = fs.readFileSync(path.join(__dirname, "..", "public", "timemarket", "withtime-logo.png"));
  assert.equal(png.readUInt32BE(16), 600);
  assert.equal(png.readUInt32BE(20), 193);
});

test("팀 소개: CEO 여동호(Bill)와 AI 임원진 10명(CSO·CMO·작가·SNS는 Muse, 나머지는 Claude)이 있다", async () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.match(html, /id="team"/);
  // 사업자등록증 기준 실명을 먼저, 활동명은 괄호로
  assert.match(html, /<h3>여동호 <small>\(Bill\)<\/small><\/h3>/);
  assert.equal((html.match(/class="ai"/g) || []).length, 10);
  for (const role of ["CTO", "CISO", "CPO", "CFO", "COO", "PD"]) {
    assert.match(html, new RegExp(`<span class="ai-role">${role}</span><b>Claude</b>`));
  }
  // CSO는 Meta의 Muse가 맡고, 로고도 Muse 로고를 쓴다
  assert.match(html, /<img src="\/team\/muse-avatar.svg"[^>]*><span class="ai-badge">🧭<\/span><\/div><div><span class="ai-role">CSO<\/span><b>Muse<\/b>/);
  // CMO도 Muse가 맡고, 같은 Muse 로고를 쓴다
  assert.match(html, /<img src="\/team\/muse-avatar.svg"[^>]*><span class="ai-badge">📣<\/span><\/div><div><span class="ai-role">CMO<\/span><b>Muse<\/b>/);
  // 유튜브 작가도 Muse가 맡고, 같은 Muse 로고를 쓴다
  assert.match(html, /<img src="\/team\/muse-avatar.svg"[^>]*><span class="ai-badge">✍️<\/span><\/div><div><span class="ai-role">작가<\/span><b>Muse<\/b>/);
  // SNS도 Muse가 맡고, 같은 Muse 로고를 쓴다
  assert.match(html, /<img src="\/team\/muse-avatar.svg"[^>]*><span class="ai-badge">📱<\/span><\/div><div><span class="ai-role">SNS<\/span><b>Muse<\/b>/);
  // 임원 창은 누른 카드의 로고와 이름을 그대로 보여 준다
  assert.match(html, /getElementById\("aiDlgImg"\)\.src = li\.querySelector\("\.ai-av img"\)/);
  await withServer({}, async (base) => {
    assert.equal((await fetch(`${base}/team/bill.jpg`)).status, 200);
    assert.equal((await fetch(`${base}/team/ai-avatar.svg`)).status, 200);
    assert.equal((await fetch(`${base}/team/muse-avatar.svg`)).status, 200);
  });
});

test("AI 임원 카드마다 역할과 비전 내용이 있고, 누르면 열 창이 있다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.equal((html.match(/class="ai-btn"/g) || []).length, 10);
  assert.equal((html.match(/<template><p class="dlg-k">맡은 일<\/p>/g) || []).length, 10);
  assert.equal((html.match(/앞으로의 비전/g) || []).length, 10);
  assert.match(html, /<dialog class="ai-dlg" id="aiDlg"/);
});

test("링크 미리보기(오픈그래프) 이미지가 있고 열린다", async () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.match(html, /<meta property="og:image" content="https:\/\/intimecorp\.com\/og\.png/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  await withServer({}, async (base) => {
    const res = await fetch(`${base}/og.png`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/png");
  });
});

test("여강해 TV는 '사람과 삶에 대한 이야기'로 소개하고 직업 중심 문구는 쓰지 않는다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.match(html, /유튜브 · 사람과 삶에 대한 이야기/);
  assert.doesNotMatch(html, /직업/);
});

test("IR 카드와 투자자 안내 창이 있고, 투자 문의·출시 알림 신청을 받는다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.match(html, /id="ir"/);
  assert.match(html, /id="irOpen"/);
  assert.match(html, /<dialog class="ai-dlg ir-dlg" id="irDlg"/);
  for (const t of ["왜 지금", "왜 우리", "사업 4개", "2027년 1월 출시 예정"]) assert.ok(html.includes(t), t);
  assert.match(html, /data-topic="ir"/);
  assert.match(html, /data-topic="waitlist"/);
  assert.match(html, /<option value="ir">/);
  // IR 자료(PDF)는 공개하지 않는다
  assert.doesNotMatch(html, /\.pdf/i);

  const ir = validateContact({ ...good, topic: "ir", message: "투자 검토를 위해 자료를 받고 싶습니다." });
  assert.equal(ir.ok, true);
  assert.match(formatContactAlert(ir.data), /투자\(IR\) 문의/);
  assert.equal(validateContact({ ...good, topic: "waitlist", message: "출시되면 알려 주세요." }).ok, true);
});

test("바닥글에 개인사업자 정보가 있고 '주식회사' 표기는 없다", () => {
  const fs = require("fs");
  const path = require("path");
  for (const f of ["index.html", "privacy.html"]) {
    const html = fs.readFileSync(path.join(__dirname, "..", "public", f), "utf8");
    assert.doesNotMatch(html, /주식회사|설립 예정/, f);
    const foot = html.split("<footer")[1];
    assert.match(foot, /대표 여동호 · 사업자등록번호 183-20-02617/, f);
    assert.match(foot, /서울특별시 송파구 오금로11길 55, 2층 213-193호/, f);
    assert.match(foot, /통신판매업 신고 제2026-서울송파-3351호/, f);
    assert.doesNotMatch(foot, /1982/, f);
    assert.match(foot, /인타임 \(INTIME\)/, f);
    assert.match(foot, /<a href="mailto:support@intimecorp\.com">support@intimecorp\.com<\/a>/, f);
  }
});

test("애플 조직 심사용: 회사명 INTIME, 대표 여동호, 문의 영역과 처리방침에 업무 이메일", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.match(html, /<dt>회사명<\/dt><dd>인타임 \(INTIME\)<\/dd>/);
  assert.match(html, /<dt>대표<\/dt><dd>여동호<\/dd>/);
  const contact = html.split('id="contact"')[1].split("</section>")[0];
  assert.match(contact, /href="mailto:support@intimecorp\.com"/);
  const privacy = fs.readFileSync(path.join(__dirname, "..", "public", "privacy.html"), "utf8");
  assert.match(privacy, /개인정보 보호 담당자: 대표 여동호\. 연락처: <a href="mailto:support@intimecorp\.com">/);
});

test("여강해 TV 유튜브 채널로 연결된다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  const yt = "https://www.youtube.com/@%EC%97%AC%EA%B0%95%ED%95%B4TV";
  assert.ok(html.split(yt).length - 1 >= 3);
});

test("브라우저 탭 아이콘: favicon.ico·svg·png가 모두 열리고 모든 페이지가 연결한다", async () => {
  const fs = require("fs");
  const path = require("path");
  for (const page of ["index.html", "privacy.html", "404.html"]) {
    const html = fs.readFileSync(path.join(__dirname, "..", "public", page), "utf8");
    assert.match(html, /rel="icon" href="\/favicon\.ico\?v=\d+"/, page);
    assert.match(html, /rel="icon" href="\/favicon\.svg\?v=\d+"/, page);
  }
  await withServer({}, async (base) => {
    const ico = await fetch(`${base}/favicon.ico`);
    assert.equal(ico.status, 200);
    assert.equal(ico.headers.get("content-type"), "image/x-icon");
    assert.equal((await fetch(`${base}/favicon-32.png`)).status, 200);
    assert.equal((await fetch(`${base}/favicon.svg`)).status, 200);
  });
});

test("위드타임 출시 시기는 모든 곳에서 2027년 1월로 맞춰져 있다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.ok(!/2026[.년 ]*12[월]?[^<]{0,6}(정식 )?출시/.test(html), "옛 출시 시기(2026년 12월)가 남아 있음");
  assert.ok(!/<time>2026\.12<\/time>(<b>)?위드타임 출시/.test(html), "로드맵에 옛 출시 시기가 남아 있음");
  for (const t of ["2027년 1월 정식 출시", "2027년 1월 출시 예정", "<b>2027.01</b><span>위드타임 출시 목표", "<time>2027.01</time><b>위드타임 출시"]) assert.ok(html.includes(t), t);
});

test("대표 소개에 강사 소개와 같은 에세이 링크가 있다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  const ceo = html.slice(html.indexOf('<article class="ceo">'), html.indexOf("</article>", html.indexOf('<article class="ceo">')));
  assert.match(ceo, /class="ceo-essay"><a href="https:\/\/bookk\.co\.kr\/bookStore\/6ab0bdb7fa446468255d161b\?utm_source=intimecorp" target="_blank" rel="noopener">대표가 쓴 에세이 읽어 보기/);
});

test("여강해 TV 카드에 유튜브 영상이 들어가고, 자동재생 없이 눌러야 재생된다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "..", "public", "style.css"), "utf8");
  const m = html.match(/<iframe src="https:\/\/www\.youtube\.com\/embed\/iS5NX1IKQmI[^"]*"[^>]*>/);
  assert.ok(m, "영상 iframe");
  assert.doesNotMatch(m[0], /autoplay=1|allow="[^"]*autoplay/);
  assert.match(m[0], /allowfullscreen/);
  assert.match(css, /\.prod \.video \{[^}]*aspect-ratio: 16 \/ 9/);
});

test("여강해 TV 카드에는 '첫 편 준비 중' 배지와 1부·2부 표기가 없다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.doesNotMatch(html, /첫 편 준비 중|1부:|2부:/);
  assert.match(html, /<li>사람 이야기: 출연자의 생각과 매력<\/li>/);
});

test("바이브 코딩 카드에 실제 수업 현장 사진이 들어간다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "..", "public", "style.css"), "utf8");
  const start = html.indexOf("<h3>바이브 코딩 클래스</h3>");
  const card = html.slice(start, html.indexOf("</article>", start));
  assert.match(card, /<img src="\/class\/class-live\.webp" alt="[^"]*실제 수업 모습" width="1200" height="900" loading="lazy">/);
  assert.match(card, /<figcaption>실제 수업 현장<\/figcaption>/);
  assert.ok(fs.existsSync(path.join(__dirname, "..", "public", "class", "class-live.webp")), "사진 파일");
  assert.match(css, /\.prod \.photo img \{[^}]*object-fit: cover/);
  assert.match(html, /style\.css\?v=19/);
});

test("여강해 TV 카드: '조회수 보단 삶의 진수' 문장은 없고, 인생관·연애관·결혼관 묻고 답하기가 있다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.doesNotMatch(html, /삶의 진수/);
  assert.match(html, /<li>묻고 답하기: 인생관, 연애관, 결혼관 등<\/li>/);
});

test("홈페이지 제작/유지보수 카드: 대표 문구는 그대로, 가격은 없고, 제작 문의를 받는다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.match(html, /<article class="prod wide web">/);
  for (const t of ["홈페이지 제작/유지보수", "개인사업자 홈페이지 제작 전문", "무료 시안 제작", "시안 수정·업그레이드", "텍스트 수정, 이미지 추가·삭제", "기능 개발"]) assert.ok(html.includes(t), t);
  for (const t of ["30만원", "10만원", "20만원", "VAT 별도", "도메인 구입비", "class=\"price"]) assert.ok(!html.includes(t), "가격 표시 없음: " + t);
  const card = html.slice(html.indexOf('<article class="prod wide web">'), html.indexOf("</article>", html.indexOf('<article class="prod wide web">')));
  assert.ok(!card.includes("2026년 12월 시작"), "카드에 시작 시기 표시 없음");
  assert.match(html, /<b>4개<\/b><span>운영·준비 중인 서비스/);
  assert.doesNotMatch(html, /사업 3개|세 가지 사업|<b>3개<\/b>/);
  assert.match(html, /data-topic="web"/);
  assert.match(html, /<option value="web">홈페이지 제작 문의<\/option>/);
  const web = validateContact({ ...good, topic: "web", message: "카페 홈페이지 시안을 받고 싶습니다." });
  assert.equal(web.ok, true);
  assert.match(formatContactAlert(web.data), /홈페이지 제작 문의/);
});

test("홈페이지 제작 카드: 제작 사례 3곳이 새 창 링크와 화면 그림으로 나온다", () => {
  const fs = require("fs");
  const path = require("path");
  const pub = path.join(__dirname, "..", "public");
  const html = fs.readFileSync(path.join(pub, "index.html"), "utf8");
  for (const [name, url] of [["이철 행정사사무소", "https://cleeadminoffice.pro"], ["다함 행정사사무소", "https://www.dahahm.co.kr"], ["법무사 김용섭 사무소", "https://kimys1281.com"]]) {
    assert.ok(html.includes(`<b>${name}</b>`), name);
    assert.ok(html.includes(`<a class="web-case" href="${url}" target="_blank" rel="noopener">`), url);
  }
  const shots = [...html.matchAll(/src="(\/web-cases\/[^"]+)"/g)].map((m) => m[1]);
  assert.equal(shots.length, 3);
  for (const s of shots) assert.ok(fs.existsSync(path.join(pub, s)), s);
});

test("위드타임 카드 글은 지금 앱 내용(현직자의 시간을 거래)과 맞는다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.ok(html.includes('<p class="tag">현직자와 구직자가 연결되는 곳</p>'));
  assert.ok(html.includes("회사 정보는 현직자에게 직접 물어보세요."));
  assert.ok(!html.includes("밥 한 끼, 커피 한 잔, 커리어 상담 1시간처럼"));
});

test("AI 임원진에서 CXO는 빠졌다(10명)", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.ok(!html.includes('data-role="CXO"'));
  assert.ok(!html.includes("CXO"));
  assert.match(html, /AI 임원진 10명/);
});

test("메일 서명에 쓰는 로고 그림이 그 자리에 있다(보낸 메일이 이 주소를 불러온다)", () => {
  const fs = require("fs");
  const path = require("path");
  const png = fs.readFileSync(path.join(__dirname, "..", "public", "mail", "signature-logo.png"));
  assert.equal(png.toString("latin1", 1, 4), "PNG");
});

test("디자인 점검: 로드맵 칸 수가 단계 수와 같고, 위드타임 카드가 휴대폰에서 잘리지 않으며, AI 임원 수 표기가 맞는다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  const css = fs.readFileSync(path.join(__dirname, "..", "public", "style.css"), "utf8");
  const steps = html.split('<ol class="roadmap">')[1].split("</ol>")[0].match(/<li/g).length;
  assert.match(css, new RegExp(`\\.roadmap \\{[^}]*repeat\\(${steps}, 1fr\\)`));
  assert.match(css, /\.prod\.wide > \* \{ min-width: 0; \}/);
  assert.equal(html.match(/class="ai-btn"/g).length, 10);
  assert.ok(html.includes("열 명의 AI 임원"));
  assert.ok(!html.includes("열한 명"));
});
