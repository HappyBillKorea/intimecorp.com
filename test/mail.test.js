const test = require("node:test");
const assert = require("node:assert");
const { buildMail, mailConfigured, sendMail } = require("../lib/mail");
const { formatContactAlert } = require("../lib/contact");

const data = { topic: "interview", name: "홍길동", contact: "hong@example.com", org: "", message: "출연하고 싶습니다." };

test("문의 메일은 support@intimecorp.com으로 가고, 답장하면 문의한 사람에게 간다", () => {
  delete process.env.CONTACT_MAIL_TO;
  delete process.env.MAIL_FROM;
  const m = buildMail(formatContactAlert(data), data);
  assert.deepEqual(m.to, ["support@intimecorp.com"]);
  assert.equal(m.reply_to, "hong@example.com");
  assert.match(m.subject, /\[인타임 홈페이지\] 새 문의: 여강해 TV 출연 문의/);
  assert.match(m.text, /출연하고 싶습니다/);
  assert.match(m.from, /@intimecorp\.com>$/);
});

test("연락처가 전화번호면 reply_to를 넣지 않는다", () => {
  const m = buildMail(formatContactAlert({ ...data, contact: "010-1234-5678" }), { ...data, contact: "010-1234-5678" });
  assert.equal(m.reply_to, undefined);
});

test("설정 없이도 FormSubmit으로 support@intimecorp.com에 메일을 보낸다", async () => {
  delete process.env.RESEND_API_KEY;
  delete process.env.CONTACT_MAIL_TO;
  assert.equal(mailConfigured(), true);
  const orig = global.fetch;
  let call;
  global.fetch = async (url, opts) => { call = { url, opts }; return { ok: true, json: async () => ({ success: "true" }) }; };
  try {
    assert.equal(await sendMail(formatContactAlert(data), data), true);
    assert.equal(call.url, "https://formsubmit.co/ajax/support%40intimecorp.com");
    const body = JSON.parse(call.opts.body);
    assert.match(body._subject, /새 문의: 여강해 TV 출연 문의/);
    assert.equal(body._replyto, "hong@example.com");
    assert.equal(body._captcha, "false");
    assert.match(body["내용"], /출연하고 싶습니다/);
    assert.equal(call.opts.headers.Referer, "https://intimecorp.com/");
  } finally {
    global.fetch = orig;
  }
});

test("FormSubmit이 실패(예: 첫 확인 전)하면 접수 실패로 알린다", async () => {
  const orig = global.fetch;
  const origErr = console.error;
  console.error = () => {};
  global.fetch = async () => ({ ok: true, json: async () => ({ success: "false", message: "This form needs Activation." }) });
  try {
    assert.equal(await sendMail("x", data), false);
  } finally {
    global.fetch = orig;
    console.error = origErr;
  }
});

test("RESEND_API_KEY가 있으면 Resend API로 보낸다 (키는 Authorization 머리글로)", async () => {
  process.env.RESEND_API_KEY = "re_test";
  const orig = global.fetch;
  let call;
  global.fetch = async (url, opts) => { call = { url, opts }; return { ok: true, json: async () => ({ id: "1" }) }; };
  try {
    assert.equal(await sendMail(formatContactAlert(data), data), true);
    assert.equal(call.url, "https://api.resend.com/emails");
    assert.equal(call.opts.headers.Authorization, "Bearer re_test");
    assert.deepEqual(JSON.parse(call.opts.body).to, ["support@intimecorp.com"]);
  } finally {
    global.fetch = orig;
    delete process.env.RESEND_API_KEY;
  }
});

test("텔레그램 연동은 없고, 서버 기본 알림은 메일 한 통만 보낸다", async () => {
  const fs = require("fs");
  const path = require("path");
  const root = path.join(__dirname, "..");
  assert.equal(fs.existsSync(path.join(root, "lib", "telegram.js")), false);
  assert.doesNotMatch(fs.readFileSync(path.join(root, "server.js"), "utf8"), /telegram/i);
  const orig = global.fetch;
  const urls = [];
  global.fetch = async (url) => { urls.push(String(url)); return { ok: true, json: async () => ({ success: "true" }) }; };
  try {
    const { notifyAll } = require("../server");
    assert.equal(await notifyAll(formatContactAlert(data), data), true);
    assert.deepEqual(urls, ["https://formsubmit.co/ajax/support%40intimecorp.com"]);
  } finally {
    global.fetch = orig;
  }
});

test("개인정보 처리방침에 메일 전달과 메일 전달 서비스가 적혀 있고, 텔레그램은 없다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "privacy.html"), "utf8");
  assert.match(html, /support@intimecorp\.com/);
  assert.match(html, /FormSubmit/);
  assert.doesNotMatch(html, /텔레그램/);
});

test("FormSubmit은 서버 요청을 막으므로(403), 서버는 검사 후 브라우저가 보낼 내용(relay)을 돌려준다", async () => {
  delete process.env.RESEND_API_KEY;
  process.env.DATA_DIR = require("fs").mkdtempSync(require("path").join(require("os").tmpdir(), "inq-"));
  const { createServer } = require("../server");
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const orig = global.fetch;
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const r = await orig(`${base}/api/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, agree: true }),
    });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.equal(j.saved, true);
    assert.equal(j.relay.url, "https://formsubmit.co/ajax/support%40intimecorp.com");
    assert.match(j.relay.body["내용"], /출연하고 싶습니다/);
    assert.equal(j.relay.body._replyto, "hong@example.com");

    const bad = await orig(`${base}/api/contact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, agree: false }),
    });
    assert.equal(bad.status, 400);
  } finally {
    server.close();
  }
});

test("홈페이지 문의 양식은 relay를 받으면 브라우저에서 FormSubmit으로 보내고 성공 여부를 확인한다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  assert.match(html, /res\.j\.relay\.url/);
  assert.match(html, /String\(j\.success\) === "true"/);
});

test("브라우저가 보낸 메일 전달 결과를 서버 기록에 남긴다 (/api/contact/mail-log)", async () => {
  const { createServer } = require("../server");
  const server = createServer({ notify: async () => true });
  await new Promise((r) => server.listen(0, r));
  const logs = [];
  const origLog = console.log;
  console.log = (m) => logs.push(String(m));
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/contact/mail-log`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: 200, success: "false", message: "This form needs Activation.\nline" }),
    });
    assert.equal(r.status, 200);
  } finally {
    console.log = origLog;
    server.close();
  }
  assert.ok(logs.some((l) => /status=200 success=false message=This form needs Activation\. line/.test(l)));
});
