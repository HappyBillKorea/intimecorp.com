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

test("RESEND_API_KEY가 없으면 메일을 보내지 않는다", async () => {
  delete process.env.RESEND_API_KEY;
  assert.equal(mailConfigured(), false);
  assert.equal(await sendMail("x", data), false);
});

test("Resend API로 보낸다 (키는 Authorization 머리글로)", async () => {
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

test("서버 기본 알림: 텔레그램이 실패해도 메일이 가면 접수 성공", async () => {
  process.env.RESEND_API_KEY = "re_test";
  process.env.TELEGRAM_BOT_TOKEN = "t";
  process.env.TELEGRAM_CHAT_ID = "c";
  const orig = global.fetch;
  const urls = [];
  global.fetch = async (url) => {
    urls.push(String(url));
    return String(url).includes("telegram") ? { ok: false, status: 500, json: async () => ({}) } : { ok: true, json: async () => ({}) };
  };
  const origErr = console.error;
  console.error = () => {};
  try {
    const { notifyAll } = require("../server");
    assert.equal(await notifyAll(formatContactAlert(data), data), true);
    assert.equal(urls.length, 2);
  } finally {
    global.fetch = orig;
    console.error = origErr;
    delete process.env.RESEND_API_KEY;
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_CHAT_ID;
  }
});

test("개인정보 처리방침에 메일 전달과 메일 발송 서비스가 적혀 있다", () => {
  const fs = require("fs");
  const path = require("path");
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "privacy.html"), "utf8");
  assert.match(html, /support@intimecorp\.com/);
  assert.match(html, /Resend/);
});
