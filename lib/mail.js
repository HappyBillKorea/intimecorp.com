// 문의 알림 메일 보내기. 받는 주소: support@intimecorp.com (CONTACT_MAIL_TO로 바꿀 수 있음)
//
// 기본: FormSubmit(formsubmit.co) — 가입·키·DNS 설정 없이 메일로 전달해 주는 무료 서비스.
//   FormSubmit은 서버에서 보낸 요청을 403으로 막기 때문에, 서버는 검사만 하고 방문자 브라우저가 보냅니다(relayRequest).
//   처음 한 번만 받는 메일함에 "Activate Form" 확인 메일이 오고, 그 버튼을 누르면 그 뒤부터 문의가 메일로 옵니다.
// 선택: RESEND_API_KEY를 넣으면 Resend로 보냅니다(도메인 인증 필요, MAIL_FROM으로 보내는 주소 변경).
// Railway는 일반 메일 서버(SMTP) 연결을 막는 요금제가 있어서, 둘 다 인터넷 주소(HTTPS)로 보냅니다.

const DEFAULT_TO = "support@intimecorp.com";
const DEFAULT_FROM = "인타임 홈페이지 <noreply@intimecorp.com>";
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || ""));
const mailTo = () => process.env.CONTACT_MAIL_TO || DEFAULT_TO;
const siteUrl = () => (process.env.SITE_URL || "https://intimecorp.com").replace(/\/$/, "");
const subjectOf = (text) => String(text).split("\n")[0].replace(/^📈 /, "");

// 가입 없이 바로 쓰는 FormSubmit이 기본이라 항상 보낼 수 있습니다.
function mailConfigured() {
  return true;
}

function buildMail(text, data = {}) {
  const mail = { from: process.env.MAIL_FROM || DEFAULT_FROM, to: [mailTo()], subject: subjectOf(text), text };
  if (isEmail(data.contact)) mail.reply_to = data.contact; // 메일에서 '답장'하면 문의한 사람에게 감
  return mail;
}

function buildFormSubmit(text, data = {}) {
  const body = {
    _subject: subjectOf(text),
    _template: "box",
    _captcha: "false",
    내용: text,
  };
  if (isEmail(data.contact)) body._replyto = data.contact;
  return body;
}

async function postJson(url, body, headers) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  return { res, json };
}

async function sendViaResend(text, data) {
  const { res, json } = await postJson("https://api.resend.com/emails", buildMail(text, data), {
    Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
  });
  if (!res.ok) {
    console.error("Mail error (Resend):", res.status, json.message || "");
    return false;
  }
  return true;
}

async function sendViaFormSubmit(text, data) {
  const { res, json } = await postJson(`https://formsubmit.co/ajax/${encodeURIComponent(mailTo())}`, buildFormSubmit(text, data), {
    Origin: siteUrl(),
    Referer: `${siteUrl()}/`,
  });
  const ok = res.ok && String(json.success) === "true";
  if (!ok) console.error("Mail error (FormSubmit):", res.status, json.message || "");
  return ok;
}

// RESEND_API_KEY가 없으면 브라우저가 FormSubmit으로 보내는 방식
function browserRelay() {
  return !process.env.RESEND_API_KEY;
}

function relayRequest(text, data) {
  return { url: `https://formsubmit.co/ajax/${encodeURIComponent(mailTo())}`, body: buildFormSubmit(text, data) };
}

async function sendMail(text, data) {
  try {
    return process.env.RESEND_API_KEY ? await sendViaResend(text, data) : await sendViaFormSubmit(text, data);
  } catch (e) {
    console.error("Mail error:", e.message);
    return false;
  }
}

module.exports = { sendMail, mailConfigured, buildMail, buildFormSubmit, browserRelay, relayRequest };
